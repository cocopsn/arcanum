import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { GateRM } from "@/core/read-model";
import { VerdictPanel } from "@/forge/ui/VerdictPanel";
import f0 from "@/forge/data/routes/f0.json";
import type { ForgeRouteData } from "@/forge/route-data";

afterEach(cleanup);
const cell = (f0 as unknown as ForgeRouteData).cells[0]!;
const gate: GateRM = {
  moduleId: cell.id,
  passed: false,
  score: 0.25,
  summary: "RESUMEN",
  feedback: "RETRO-COMPLETA",
  source: "ai",
  provider: "azure",
  questions: ["PREGUNTA-1"],
  ts: 1,
  forge: { v: 1, kind: "mision", essential: ["producto", "comunicacion"], capabilities: { producto: 1, comunicacion: 3 }, critical: [{ id: "correctitud", passed: false }], failureMode: null, scope: "local", apoyo: "independiente" },
};

describe("VerdictPanel", () => {
  it("shows the result, each capability, each condition, the summary, the whole feedback and the questions", () => {
    render(<VerdictPanel cell={cell} gate={gate} />);
    const text = document.body.textContent ?? "";
    for (const s of ["No aprobado", "Producto: 1 de 4", "Comunicación: 3 de 4", "se pide 3", "Sin cumplir", "RESUMEN", "RETRO-COMPLETA", "PREGUNTA-1"]) expect(text, s).toContain(s);
  });

  it("says a native verdict opens nothing", () => {
    render(<VerdictPanel cell={cell} gate={{ ...gate, forge: { ...gate.forge!, scope: "nativa", nativePassed: true } }} nativa />);
    expect(document.body.textContent).toContain("No desbloquea la celda");
  });
});
