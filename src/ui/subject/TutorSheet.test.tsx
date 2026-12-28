import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { askTutor } from "@/sync/ai";

vi.mock("@/app/providers", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).providersMock);
vi.mock("@/sync/ai", () => ({ askTutor: vi.fn(async () => ({ provider: "falso", answer: "respuesta del tutor" })) }));
const forgeTutorExtra = vi.hoisted(() => vi.fn());
vi.mock("@/forge/tutor-work", () => ({ forgeTutorExtra }));

import { createEnvelope } from "@/forge/__tests__/helpers/flow-envelope";
import { TutorSheet } from "@/ui/subject/TutorSheet";
import { forgeCellId } from "@/forge/ids";

const AVISO = /No se pudo leer tu trabajo de esta celda/;

describe("TutorSheet · the work of a Forge cell", () => {
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  async function pedirRetro() {
    await createEnvelope();
    render(<TutorSheet moduleId={forgeCellId("F0-01")} accent="#888888" onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Dame retro de mi trabajo" }));
    await screen.findByText("respuesta del tutor");
  }

  it("says so when the work could not be read", async () => {
    forgeTutorExtra.mockRejectedValue(new Error("sin chunk"));
    await pedirRetro();
    expect(screen.queryByText(AVISO), "el tutor respondió sin el trabajo y no lo avisó").not.toBeNull();
  });

  it("says nothing when the work travelled", async () => {
    forgeTutorExtra.mockResolvedValue({ trabajo: { notas: [], muros: [], insights: [], practica: [], mision: "m", defensa: "d", criterios: [] }, dominada: false, falta: "" });
    await pedirRetro();
    expect(screen.queryByText(AVISO)).toBeNull();
  });

  it("continúa la charla, permite detener una respuesta y empezar de cero", async () => {
    await pedirRetro();
    const input = screen.getByLabelText("Tu pregunta al tutor");
    const ask = vi.mocked(askTutor);
    ask.mockImplementationOnce(async (_, signal) => new Promise(resolve => {
      signal?.addEventListener("abort", () => resolve({ answer: "respuesta tardía", provider: "falso" }));
    }));
    fireEvent.change(input, { target: { value: "¿Y por qué?" } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(ask).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    expect(ask.mock.calls[1]?.[0]).toMatchObject({ question: "¿Y por qué?", historial: [{ respuesta: "respuesta del tutor" }] });
    fireEvent.click(screen.getByRole("button", { name: "Detener respuesta" }));
    expect(ask.mock.calls[1]?.[1]?.aborted).toBe(true);
    expect(input).toHaveValue("¿Y por qué?");
    fireEvent.click(screen.getByRole("button", { name: "Nuevo chat" }));
    expect(screen.queryByText("respuesta del tutor")).toBeNull();
    expect(screen.queryByText("respuesta tardía")).toBeNull();
  });
});
