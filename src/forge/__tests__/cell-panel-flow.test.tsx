import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
vi.mock("@/app/providers", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).providersMock);
import { createEnvelope } from "@/forge/__tests__/helpers/flow-envelope";
import { ENTREGA_KEYS, makeEvent, type Json } from "@/core/event";
import { ForgeCellPanel } from "@/forge/ui/ForgeCellPanel";
import { forgeCellId } from "@/forge/ids";

// Fog-of-war stays fail-closed in Forge: a sealed cell shows its fiche but NEVER offers its flow; an open cell does.
// In the seeded log F0-01 is open and F0-02 is sealed behind it.
describe("ForgeCellPanel · the cell flow", () => {
  it("an open cell says what is delivered, how it is judged and what is missing", async () => {
    await createEnvelope();
    render(<ForgeCellPanel moduleId={forgeCellId("F0-01")} />);
    await screen.findByText("Cómo se juzga", undefined, { timeout: 15_000 });
    const text = document.body.textContent ?? "";
    expect(text).toContain("Tu entregable:");
    expect(text).toContain("Al aprobar se abre:");
    expect(text).toContain("Te falta entregar tu respuesta a la misión");
    expect(text).toContain("Calentamiento (opcional, no es tu entrega)");
    cleanup();
  }, 30_000);

  // N1: the mision flow opened from the cell must receive kind = cell.compuerta, or ForgeMission refuses to configure.
  it("F0-01 mounts the delivery form right in the cell, not the misconfiguration notice", async () => {
    await createEnvelope();
    render(<ForgeCellPanel moduleId={forgeCellId("F0-01")} />);
    expect(await screen.findByLabelText("Tu respuesta a la misión", undefined, { timeout: 15_000 })).toBeTruthy();
    expect(screen.queryByText("Este flujo no está bien configurado")).toBeNull();
    expect(screen.queryByLabelText("Problema")).toBeNull();
    expect(screen.getByRole("button", { name: "Entregar" })).toBeTruthy();
    cleanup();
  }, 30_000);

  it("a sealed cell never offers its flow and says what opens it", async () => {
    await createEnvelope();
    render(<ForgeCellPanel moduleId={forgeCellId("F0-02")} />);
    await screen.findByText("Misión", undefined, { timeout: 15_000 });
    await screen.findByText(/tenga un veredicto aprobado/);
    expect(screen.queryByRole("button", { name: "Entregar" }), "una celda sellada ofreció su misión").toBeNull();
    cleanup();
  });

  it("a sealed cell asks for the challenge when the previous one was delivered and the challenge is not answered", async () => {
    const env = await createEnvelope();
    const entrega = Object.fromEntries(ENTREGA_KEYS.map((k) => [k, "texto " + k]));
    await env.store.getState().dispatch(makeEvent("mission.submitted", { notes: "x", entrega, apoyo: "independiente" } as Json, { ts: Date.now(), deviceId: "d", goalId: null, moduleId: forgeCellId("F0-01") }), Date.now());
    render(<ForgeCellPanel moduleId={forgeCellId("F0-02")} />);
    await screen.findByText("Te falta responder al reto", undefined, { timeout: 15_000 });
    cleanup();
  }, 30_000);
});
