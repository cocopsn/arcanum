import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/app/providers", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).providersMock);

import { createEnvelope, type Envelope } from "@/forge/__tests__/helpers/flow-envelope";
import { ENTREGA_KEYS, makeEvent, type Json } from "@/core/event";
import { ForgeCellPanel } from "@/forge/ui/ForgeCellPanel";
import { forgeCellId } from "@/forge/ids";
import p2 from "@/forge/data/routes/p2.json";

// The five ontology cells have their own flow: they must still say the deliverable, and reopening a delivered one must
// show the delivery and its verdict step without asking for a click.

const CELLS = p2.cells.filter((c) => c.flujo === "ontologia");

async function record(env: Envelope, type: "mission.submitted" | "evidence.recorded", payload: unknown, code: string, ts: number) {
  await env.store.getState().dispatch(makeEvent(type, payload as Json, { ts, deviceId: "d", goalId: null, moduleId: forgeCellId(code) }), ts);
}

describe("ForgeCellPanel · ontology cells", () => {
  afterEach(() => cleanup());

  it.each(CELLS.map((c) => [c.code, c] as const))("%s says the deliverable, how it is judged, what opens and that the case is an example", async (code, cell) => {
    const env = await createEnvelope();
    // open the cell: approve every earlier cell of the route
    for (const prev of p2.cells) {
      if (prev.code === code) break;
      const forge = { v: 1, kind: prev.compuerta, essential: prev.capacidades, capabilities: Object.fromEntries(prev.capacidades.map((k) => [k, 3])), critical: prev.criticas.map((k) => ({ id: k.id, passed: true })), failureMode: null, scope: "local", apoyo: "independiente" };
      await env.store.getState().dispatch(makeEvent("gate.evaluated", { passed: true, score: 0.75, summary: "s", feedback: "f", questions: [], source: "ai", provider: "azure", forge } as unknown as Json, { ts: Date.now(), deviceId: "d", goalId: null, moduleId: prev.id }), Date.now());
    }
    render(<ForgeCellPanel moduleId={forgeCellId(code)} />);
    await screen.findByText("El caso a modelar", undefined, { timeout: 15_000 });
    const head = document.querySelector("[data-forge-entregable]")?.textContent ?? "";
    expect(head, `${code} no muestra su entregable`).toContain(cell.ficha.mision);
    expect(head).toContain(cell.ficha.defensa);
    expect(head).toContain("Cómo se juzga");
    expect(head).toContain("Al aprobar se abre:");
    expect(document.body.textContent).toContain("no tu proyecto");
  }, 30_000);

  it("reopening a delivered ontology cell shows the delivery and the verdict button right away", async () => {
    const env = await createEnvelope();
    const now = Date.now();
    await record(env, "evidence.recorded", { itemId: "reasignar-citas", type: "ontologia", phase: "modelo", outcome: "correcto", source: "local", data: { modelo: { objetos: [], links: [], acciones: [], interfaces: [] }, hallazgos: [] } }, "P2-01", now - 2000);
    const entrega = Object.fromEntries(ENTREGA_KEYS.map((k) => [k, "texto " + k]));
    await record(env, "mission.submitted", { notes: "x", entrega, apoyo: "independiente" }, "P2-01", now - 1000);
    await record(env, "evidence.recorded", { itemId: "giro-p2-01", type: "giro", phase: "respuesta", outcome: "registrado", source: "local", data: { respuesta: "cambia quien decide" } }, "P2-01", now - 500);
    render(<ForgeCellPanel moduleId={forgeCellId("P2-01")} />);
    expect(await screen.findByRole("button", { name: "Pedir veredicto" }, { timeout: 15_000 }), "al reabrir se escondió el paso del veredicto").toBeTruthy();
    expect(screen.queryByRole("button", { name: /Continuar a la entrega/ })).toBeNull();
    // the model can still be corrected
    expect(document.querySelector("[data-forge-modelo]")).not.toBeNull();
  }, 30_000);
});
