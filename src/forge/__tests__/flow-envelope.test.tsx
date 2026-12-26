import { describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
vi.mock("@/app/providers", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).providersMock);
vi.mock("@/forge/ai-port", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).aiPortMock);
const bankState: { giro: boolean; onDevice: boolean; codigo: boolean } = { giro: true, onDevice: true, codigo: true };
vi.mock("@/forge/loaders", () => ({
  loadForgeBankItems: async () =>
    bankState.onDevice
      ? { items: bankState.giro ? [{ id: "x:p206-giro", kind: "forge", moduleId: null, itemId: "p206-giro", rol: "transferencia", title: "Giro", statement: "Se elimina una fuente de datos.", source: "seed", type: "giro", data: { rubrica: ["r"] } }] : [], pendientes: [] }
      : null,
  loadForgeBankRubrics: async () => ({ mision: [], defensa: [], codigo: bankState.codigo }),
  ensureForgeBank: async () => ({ ok: false, reason: "no-descargado" }),
}));
import { ENTREGA_KEYS, makeEvent, type Json } from "@/core/event";
import { NO_APLICA } from "@/forge/model/cell-work";
import { createEnvelope, fixtureProps, hadSubmissionBefore } from "@/forge/__tests__/helpers/flow-envelope";
import ForgeMission, { ARTEFACTO_TEXT, ENTREGA_LABELS } from "@/forge/ui/flows/mision";

// §9.5 / §22.4: ForgeMission never asks for a gate verdict before the log has a mission.submitted with `apoyo` and,
// when the bank brings a giro, the giro answer after it; «Entregar» stays disabled without apoyo or scope; artifact
// mode writes the 9 keys; the giro is not painted before the entrega (D12); without the bank no verdict is offered (M2).

beforeEach(() => {
  cleanup();
  localStorage.clear();
  bankState.giro = true;
  bankState.onDevice = true;
  bankState.codigo = true;
});

function fill(labels: string[]) {
  for (const l of labels) fireEvent.change(screen.getByLabelText(l), { target: { value: `texto de ${l}` } });
}

describe("ForgeMission — the gate envelope", () => {
  it("full mode: Entregar disabled without apoyo; giro only after the entrega; verdict after the giro answer", async () => {
    const env = await createEnvelope();
    env.mount(ForgeMission, fixtureProps(env, { code: "P2-06", compuerta: "mision", flujo: "mision" }, { kind: "mision" }));
    await screen.findByLabelText(ENTREGA_LABELS.problema);
    fill(ENTREGA_KEYS.map((k) => ENTREGA_LABELS[k]));
    const entregar = () => screen.getByRole("button", { name: "Entregar" }) as HTMLButtonElement;
    await waitFor(() => expect(entregar().disabled).toBe(true));
    expect(document.body.textContent, "el giro se pintó antes de la entrega").not.toContain("Se elimina una fuente de datos.");
    expect(entregar().disabled, "el apoyo tenía un valor por omisión").toBe(true);
    fireEvent.click(screen.getByLabelText(/Independiente/));
    expect(entregar().disabled).toBe(false);
    fireEvent.click(entregar());
    await screen.findByText("Se elimina una fuente de datos.");
    expect(env.verdictCalls).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Respuesta al giro"), { target: { value: "sin esa fuente, reconcilio con la otra" } });
    fireEvent.click(screen.getByRole("button", { name: "Responder al giro" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pedir veredicto" }));
    await waitFor(() => expect(env.verdictCalls).toHaveLength(1));
    expect(hadSubmissionBefore(env.verdictCalls[0]!, { giro: true }), "se pidió veredicto sin entrega ni giro").toBe(true);
    const m = (await env.events()).find((e) => e.type === "mission.submitted")!;
    expect(Object.keys((m.payload as { entrega: object }).entrega)).toHaveLength(9);
    expect((m.payload as { apoyo: string }).apoyo).toBe("independiente");
    await screen.findByText(/En cola: el evaluador desplegado todavía no tiene la acción Forge/);
  });

  for (const kind of ["entrevista", "expediente", "gameday"] as const) {
    it(`artifact mode (${kind}): only «Herramientas» and «Defensa», the 9 keys in the log, attachments travel`, async () => {
      bankState.giro = false;
      const env = await createEnvelope();
      env.mount(ForgeMission, fixtureProps(env, { code: "F1-03", compuerta: kind, flujo: kind }, { kind, attachments: { eventIds: ["0190a000-0000-7000-8000-0000000000a1"] } }));
      await screen.findByLabelText(ENTREGA_LABELS.defensa);
      expect(screen.queryByLabelText("Problema")).toBeNull();
      fill([ENTREGA_LABELS.herramientas, ENTREGA_LABELS.defensa]);
      fireEvent.click(screen.getByLabelText(/Con apoyo/));
      fireEvent.click(screen.getByRole("button", { name: "Entregar" }));
      fireEvent.click(await screen.findByRole("button", { name: "Pedir veredicto" }));
      await waitFor(() => expect(env.verdictCalls).toHaveLength(1));
      expect(hadSubmissionBefore(env.verdictCalls[0]!)).toBe(true);
      expect(env.verdictCalls[0]!.req).toMatchObject({ kind, scope: "local", artefactoEventIds: ["0190a000-0000-7000-8000-0000000000a1"] });
      expect(env.verdictCalls[0]!.req.apoyo).toBeUndefined();
      const entrega = ((await env.events()).find((e) => e.type === "mission.submitted")!.payload as { entrega: Record<string, string> }).entrega;
      expect(Object.keys(entrega)).toHaveLength(9);
      expect(entrega.problema).toBe(ARTEFACTO_TEXT);
    });
  }

  // P2-04 is a design cell (cellTipo): three fields. P2-06 above is a code cell: the 9 sections.
  const PROPS = { code: "P2-04", compuerta: "mision", flujo: "mision" } as const;
  const TRES = ["Tu respuesta a la misión", "Tu defensa", "Ayuda que usaste"];

  it("a cell without code asks for three fields and no code section", async () => {
    bankState.codigo = false;
    const env = await createEnvelope();
    env.mount(ForgeMission, fixtureProps(env, PROPS, { kind: "mision" }));
    await screen.findByLabelText("Tu respuesta a la misión");
    expect(document.querySelectorAll("form textarea:not([aria-label='Dónde me detengo']):not([aria-label='Cómo lo superé'])")).toHaveLength(3);
    expect(screen.queryByLabelText("Complejidad")).toBeNull();
    fill(TRES);
    fireEvent.click(screen.getByLabelText(/Independiente/));
    fireEvent.click(screen.getByRole("button", { name: "Entregar" }));
    await screen.findByLabelText("Respuesta al giro");
    const entrega = ((await env.events()).find((e) => e.type === "mission.submitted")!.payload as { entrega: Record<string, string> }).entrega;
    expect(Object.keys(entrega)).toHaveLength(9);
    expect(entrega.complejidad).toBe(NO_APLICA);
    expect(document.body.textContent).not.toContain(NO_APLICA);
  });

  it("after reloading, the delivery and the giro answer come back from the log and «Pedir veredicto» is offered", async () => {
    bankState.codigo = false;
    const env = await createEnvelope();
    const v = env.mount(ForgeMission, fixtureProps(env, PROPS, { kind: "mision" }));
    await screen.findByLabelText("Tu respuesta a la misión");
    fill(TRES);
    fireEvent.click(screen.getByLabelText(/Independiente/));
    fireEvent.click(screen.getByRole("button", { name: "Entregar" }));
    fireEvent.change(await screen.findByLabelText("Respuesta al giro"), { target: { value: "respuesta del reto guardada" } });
    fireEvent.click(screen.getByRole("button", { name: "Responder al giro" }));
    await screen.findByRole("button", { name: "Pedir veredicto" });
    v.unmount();
    env.mount(ForgeMission, fixtureProps(env, PROPS, { kind: "mision" }));
    expect(await screen.findByRole("button", { name: "Pedir veredicto" }), "al reabrir se perdió el paso de la entrega guardada").toBeTruthy();
    expect(document.body.textContent).toContain("texto de Tu respuesta a la misión");
    expect(document.body.textContent).toContain("respuesta del reto guardada");
    expect(screen.queryByRole("button", { name: "Entregar" })).toBeNull();
  });

  it("an unsent draft survives a reload", async () => {
    bankState.codigo = false;
    const env = await createEnvelope();
    const v = env.mount(ForgeMission, fixtureProps(env, PROPS, { kind: "mision" }));
    fireEvent.change(await screen.findByLabelText("Tu respuesta a la misión"), { target: { value: "borrador a medias" } });
    v.unmount();
    env.mount(ForgeMission, fixtureProps(env, PROPS, { kind: "mision" }));
    await waitFor(async () => expect(((await screen.findByLabelText("Tu respuesta a la misión")) as HTMLTextAreaElement).value).toBe("borrador a medias"));
    expect((await env.events()).some((e) => e.type === "mission.submitted")).toBe(false);
  });

  it("an earlier delivery written in the 9 sections is shown whole in a cell without code", async () => {
    bankState.codigo = false;
    const env = await createEnvelope();
    const entrega = Object.fromEntries(ENTREGA_KEYS.map((k) => [k, "antiguo " + k]));
    await env.store.getState().dispatch(
      makeEvent("mission.submitted", { notes: "x", entrega, apoyo: "independiente" } as Json, { ts: Date.now(), deviceId: "d", goalId: null, moduleId: fixtureProps(env, PROPS).cellId }),
      Date.now(),
    );
    env.mount(ForgeMission, fixtureProps(env, PROPS, { kind: "mision" }));
    await screen.findByLabelText("Respuesta al giro");
    for (const k of ENTREGA_KEYS) expect(document.body.textContent, k).toContain("antiguo " + k);
  });

  it("misconfigured (kind is not the cell's compuerta, or artifact mode without eventIds) → no Entregar", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const env = await createEnvelope();
    const v = env.mount(ForgeMission, fixtureProps(env, { code: "P2-06", compuerta: "mision", flujo: "mision" }, { kind: "expediente" }));
    expect(screen.getByRole("alert").textContent).toBe("Este flujo no está bien configurado");
    expect(screen.queryByRole("button", { name: "Entregar" })).toBeNull();
    v.unmount();
    env.mount(ForgeMission, fixtureProps(env, { code: "F1-03", compuerta: "entrevista", flujo: "entrevista" }, { kind: "entrevista" }));
    expect(screen.queryByRole("button", { name: "Entregar" })).toBeNull();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("M2: without the route's bank on the device, no verdict is offered and the reason is visible", async () => {
    bankState.onDevice = false;
    const env = await createEnvelope();
    env.mount(ForgeMission, fixtureProps(env, { code: "P2-06", compuerta: "mision", flujo: "mision" }, { kind: "mision" }));
    await screen.findByLabelText(ENTREGA_LABELS.problema);
    fill(ENTREGA_KEYS.map((k) => ENTREGA_LABELS[k]));
    fireEvent.click(screen.getByLabelText(/Independiente/));
    await waitFor(() => expect((screen.getByRole("button", { name: "Entregar" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Entregar" }));
    await screen.findByText(/falta el banco de la ruta en este dispositivo: descárgalo/);
    expect(screen.queryByRole("button", { name: "Pedir veredicto" })).toBeNull();
    expect(env.verdictCalls).toHaveLength(0);
  });
});
