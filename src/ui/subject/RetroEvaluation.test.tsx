import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RetroEvaluation } from "@/ui/subject/RetroEvaluation";
import { EvaluationPanel } from "@/ui/subject/EvaluationPanel";
import { createEnvelope } from "@/forge/__tests__/helpers/flow-envelope";
import { SPINES } from "@/lib/spines";
import { requestModuleEvaluation } from "@/sync/ai";

vi.mock("@/app/providers", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).providersMock);
vi.mock("@/sync/ai", () => ({ requestModuleEvaluation: vi.fn() }));

vi.mock("@/lib/audio", () => ({
  audio: {
    unlock: vi.fn(),
    sfx: vi.fn(),
    getConfig: () => ({ ttsVoiceURI: "", ttsRate: 1 }),
  },
}));
vi.mock("@/lib/speech", () => ({
  speakOnce: vi.fn(() => true),
  stopSpeaking: vi.fn(),
}));

afterEach(cleanup);

describe("RetroEvaluation · sala retro de evaluación", () => {
  it("envía el reto y la defensa y permite corregirla si solo hay historial local", async () => {
    const env = await createEnvelope();
    const moduleId = SPINES[0]!.cells[0]!.id;
    vi.mocked(requestModuleEvaluation).mockResolvedValueOnce(null);
    render(<EvaluationPanel moduleId={moduleId} accent="#3f74e8" />);
    fireEvent.click(screen.getByRole("button", { name: /Evaluar en sala retro/i }));
    const question = screen.getByText(/¿Cómo funciona esta celda/).textContent;
    fireEvent.click(screen.getByRole("button", { name: /Entrar al combate/i }));
    const answer = "La invariante se cumple al inicio y cada paso la conserva.";
    fireEvent.change(screen.getByLabelText("Tu defensa"), { target: { value: answer } });
    fireEvent.click(screen.getByRole("button", { name: /Someter a Asuka/i }));
    await screen.findByText(/La IA no revisó tu defensa/, {}, { timeout: 5000 });
    expect(requestModuleEvaluation).toHaveBeenCalledWith(expect.objectContaining({ moduleId, defense: { question, answer } }));
    expect(screen.queryByText(/Veredicto en cola|Compuerta abierta|Compuerta cerrada/)).toBeNull();
    const events = (await env.events()).filter((e) => e.module_id === moduleId);
    expect(events.some((e) => e.type === "module.evaluated")).toBe(true);
    expect(events.some((e) => e.type === "gate.evaluated" || e.type === "ai.queued")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Volver a intentar/i }));
    expect(screen.getByLabelText("Tu defensa")).toHaveValue(answer);
    expect(screen.getByText(question!)).toBeInTheDocument();
  }, 10_000);

  it("recorre briefing -> combate -> veredicto y revela preguntas de Asuka", async () => {
    const onSubmit = vi.fn(async () => ({
      passed: true,
      score: 0.9,
      summary: "Defendiste el mecanismo.",
      feedback: "Nombra el limite.",
      questions: ["¿Que pasa si falla la entrada?"],
      source: "ai" as const,
      provider: "test",
    }));
    const onAskMore = vi.fn();
    render(
      <RetroEvaluation
        moduleId="m1"
        title="Compuerta de prueba"
        accent="#3f74e8"
        question="¿Por que funciona?"
        onSubmit={onSubmit}
        onClose={() => {}}
        onAskMore={onAskMore}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Entrar al combate/i }));
    const area = screen.getByLabelText("Tu defensa");
    fireEvent.change(area, { target: { value: "Funciona porque la invariante se mantiene en cada paso." } });
    fireEvent.click(screen.getByRole("button", { name: /Someter a Asuka/i }));
    await waitFor(() => expect(screen.getByText("Compuerta abierta")).toBeInTheDocument());
    expect(screen.getByText("Defendiste el mecanismo.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Preguntar m/i }));
    expect(screen.getByText(/Que pasa si falla la entrada/)).toBeInTheDocument();
    expect(onAskMore).toHaveBeenCalledOnce();
  });

  it("si el evaluador encola la respuesta no inventa un veredicto", async () => {
    const onSubmit = vi.fn(async () => null);
    render(
      <RetroEvaluation
        moduleId="m1"
        title="Compuerta de prueba"
        accent="#3f74e8"
        question="¿Por que funciona?"
        onSubmit={onSubmit}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Entrar al combate/i }));
    fireEvent.change(screen.getByLabelText("Tu defensa"), {
      target: { value: "Una defensa suficientemente larga para someter." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Someter a Asuka/i }));
    await waitFor(() => expect(screen.getByText(/Veredicto en cola/)).toBeInTheDocument());
    expect(screen.queryByText("Compuerta abierta")).not.toBeInTheDocument();
    expect(screen.queryByText("Compuerta cerrada")).not.toBeInTheDocument();
  }, 10_000);
});
