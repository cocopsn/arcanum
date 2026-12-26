import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";

vi.mock("@/app/providers", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).providersMock);
vi.mock("@/forge/ai-port", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).aiPortMock);
// the real banks of content/forge/exercises, without the device store
vi.mock("@/forge/loaders", async () => {
  const { readFileSync } = await import("node:fs");
  const { parseExercisesMd } = await import("@/lib/exercises-md");
  const { bankParts } = await import("@/forge/rigor/check");
  const ejercicios = (code: string) => parseExercisesMd(readFileSync(`content/forge/exercises/${code.toLowerCase()}.md`, "utf8"))!.exercises;
  return {
    loadForgeBankItems: async (code: string) => ({ items: ejercicios(code).filter((e) => e.kind === "forge"), pendientes: [] }),
    loadForgeBankRubrics: async (code: string) => {
      const p = bankParts({ flujo: "mision" }, ejercicios(code));
      return { mision: p.mision, defensa: p.defensa, enunciado: p.enunciado, codigo: false };
    },
    ensureForgeBank: async () => ({ ok: true, refreshed: false, pendientes: [] }),
    loadForgeRoute: async () => null,
  };
});

import type { ComponentType } from "react";
import { ENTREGA_KEYS, makeEvent, type ArcanumEvent, type EventType, type Json } from "@/core/event";
import { FORGE_GOAL_ID } from "@/core/forge-verdict";
import { buildForgeJudgeContext, FORGE_CONTEXT_CLIP, MAX_INTENTOS_LISTADOS } from "@/forge/ai";
import { drainForgeItem, MOTIVO_RUBRICA } from "@/forge/ai-drain";
import type { ForgeBankItem, ForgeItemOf } from "@/forge/bank/registry";
import { buildForgeWork } from "@/forge/model/cell-work";
import { bankParts } from "@/forge/rigor/check";
import { CRITERIO_TANTEO } from "@/forge/rigor/rubric";
import type { ForgeRouteData } from "@/forge/route-data";
import { createEnvelope, type Envelope } from "@/forge/__tests__/helpers/flow-envelope";
import type { FlowProps } from "@/forge/ui/flow-contract";
import Gameday, { AVISO_COMUNICACION, AVISO_INTENTOS } from "@/forge/ui/flows/gameday";
import ForgeMission, { ENTREGA_LABELS } from "@/forge/ui/flows/mision";
import { parseExercisesMd } from "@/lib/exercises-md";

// The findings of the review of forge-path-2026-12-26 (R2-R6), each against the real banks.
const route = (slug: string) => JSON.parse(readFileSync(`src/forge/data/routes/${slug}.json`, "utf8")) as ForgeRouteData;
const bankOf = (code: string) => parseExercisesMd(readFileSync(`content/forge/exercises/${code.toLowerCase()}.md`, "utf8"))!.exercises;
const itemsOf = (code: string) => bankOf(code).filter((e) => e.kind === "forge") as ForgeBankItem[];
const gameday = (code: string) => itemsOf(code).find((i): i is ForgeItemOf<"gameday"> => i.type === "gameday")!;

function mount(env: Envelope, Flow: ComponentType<FlowProps>, slug: string, code: string, extra: Partial<FlowProps> = {}) {
  const r = route(slug);
  const cell = r.cells.find((c) => c.code === code)!;
  return env.mount(Flow, { cellCode: code, cellId: cell.id, route: r, readModel: env.store.getState().readModel, onClose: () => {}, embebido: true, ...extra });
}
const entregable = () => document.querySelector("[data-forge-entregable]")!;
const criterios = () => entregable().querySelector("ul")!.textContent ?? "";
const texto = () => document.body.textContent ?? "";

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe("R2 · una rúbrica que no cabe entera no se juzga", () => {
  const r = route("f0");
  const cell = r.cells[0]!;
  const enorme = Array.from({ length: 20 }, (_, i) => `${i} ${"z".repeat(380)}`);
  let t = 1_000;
  const ev = (type: EventType, payload: unknown) => makeEvent(type, payload as Json, { ts: ++t, deviceId: "d", goalId: FORGE_GOAL_ID, moduleId: cell.id });

  it("se rechaza antes de llamar a la Edge y no hay compuerta", async () => {
    const mission = ev("mission.submitted", { notes: "x", entrega: Object.fromEntries(ENTREGA_KEYS.map((k) => [k, "texto " + k])), apoyo: "independiente" });
    const events: ArcanumEvent[] = [mission];
    const rubricas = { mision: enorme, defensa: [] };
    const built = buildForgeJudgeContext({ route: r, cell, kind: "mision", scope: "local", events, giro: null, missionEventId: mission.id, rubricas });
    expect(built, "se armó una petición con la rúbrica recortada").toEqual({ error: "rubrica-no-cabe" });

    const invoke = vi.fn();
    const fired: { type: EventType; payload: Record<string, unknown> }[] = [];
    const result = await drainForgeItem(
      { queueId: "q-r2", kind: "forge", moduleId: cell.id, goalId: FORGE_GOAL_ID, ts: t, input: { action: "forge_judge", kind: "mision", cellCode: cell.code, scope: "local", missionEventId: mission.id, dataVersion: "maestro" } as unknown as Json },
      {
        events: async () => events,
        fire: async (type: EventType, payload: Json) => {
          fired.push({ type, payload: payload as Record<string, unknown> });
          return "e";
        },
        loadRoute: async () => r,
        loadBankItems: async () => ({ items: [], pendientes: [] }),
        loadRubrics: async () => rubricas,
        ensureBank: async () => ({ ok: true, refreshed: false, pendientes: [] }),
        invoke,
      } as unknown as Parameters<typeof drainForgeItem>[1],
    );
    expect(invoke, "se llamó a la Edge con una rúbrica que no cabe").not.toHaveBeenCalled();
    expect(fired.filter((f) => f.type === "gate.evaluated"), "una rúbrica incompleta acuñó compuerta").toEqual([]);
    expect(result).toMatchObject({ outcome: "resolved", kind: "invalida", motivo: MOTIVO_RUBRICA });
  });
});

describe("R3 y R4 · lo que se ve antes de decidir", () => {
  it("P5-08: la misión es del mismo incidente que el game day", () => {
    const mision = bankParts({ flujo: "gameday" }, bankOf("P5-08")).enunciado;
    expect(mision, "la misión de P5-08 pide otro caso que su game day").toMatch(/despacho/);
    expect(mision, "la misión de P5-08 pide otro caso que su game day").not.toMatch(/citas|inicio_utc|recordatorios/);
  });

  const casos: [string, string, RegExp, boolean][] = [
    // the narration of the F1-07 case restates its timeline, so only the criteria are searched
    ["f1", "F1-07", /disparador|idempotencia|compensar|revertir|reembols|2\.7/i, false],
    ["p5", "P5-08", /asignar_unidad|papel|sólo el (binario|servicio)|reversa/i, true],
  ];
  it.each(casos)("%s %s no delata la clave", async (slug, code, delata, conEnunciado) => {
    const env = await createEnvelope();
    mount(env, Gameday, slug, code);
    await screen.findByRole("button", { name: "Registrar la decisión" });
    const visto = conEnunciado ? (entregable().textContent ?? "") : criterios();
    expect(visto, "lo visible antes de decidir delata la clave").not.toMatch(delata);
    const d = gameday(code).data;
    for (const x of [d.causas.find((c) => c.id === d.clave.causa)!, ...d.acciones.filter((a) => d.clave.acciones_validas.includes(a.id))])
      expect(entregable().textContent, "el texto de la clave está en el entregable").not.toContain(x.texto);
  });
});

describe("R5 · game day: todos los intentos al juez, sin conteos", () => {
  it("avisa antes de decidir, no dice aciertos y manda las tres decisiones", async () => {
    const env = await createEnvelope();
    const { data, itemId } = gameday("F1-07");
    mount(env, Gameday, "f1", "F1-07");
    await screen.findByRole("button", { name: "Registrar la decisión" });
    expect(texto(), "no se avisa antes de decidir que todos los intentos van al juez").toContain(AVISO_INTENTOS);
    expect(criterios(), "falta el criterio contra el tanteo").toContain(CRITERIO_TANTEO);
    const marcar = (l: string) => fireEvent.click(screen.getByLabelText(l));
    marcar(data.causas.find((c) => c.id === data.clave.causa)!.texto);
    marcar(`Evento ${data.clave.evidencia[0]! + 1}`);
    marcar(data.acciones.find((a) => a.id === data.clave.acciones_validas[0])!.texto);
    for (let i = 1; i <= 3; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Registrar la decisión" }));
      await screen.findByText(new RegExp(`Intentos: ${i}\\.`));
      expect(document.querySelector("[data-forge-gameday-resultado]")!.textContent, "la pantalla dice cuánto se acertó").toBe(`Decisión registrada. Intentos: ${i}. El evaluador los recibe todos.Volver a decidir`);
      expect(texto(), "la pantalla dice cuánto se acertó").not.toMatch(/Causa (in)?correcta|acciones peligrosas|acciones válidas/i);
      if (i < 3) fireEvent.click(screen.getByRole("button", { name: "Volver a decidir" }));
    }
    fireEvent.change(screen.getByLabelText("Comunicación del incidente"), { target: { value: "aviso" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar la comunicación" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Entregar" })).not.toBeNull());
    fireEvent.change(screen.getByLabelText(ENTREGA_LABELS.herramientas), { target: { value: "ninguna" } });
    fireEvent.change(screen.getByLabelText(ENTREGA_LABELS.defensa), { target: { value: "defensa" } });
    fireEvent.click(screen.getByLabelText(/Independiente/));
    fireEvent.click(screen.getByRole("button", { name: "Entregar" }));
    const giro = await screen.findByLabelText("Respuesta al giro");
    fireEvent.change(giro, { target: { value: "cambio" } });
    fireEvent.click(screen.getByRole("button", { name: "Responder al giro" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pedir veredicto" }));
    await waitFor(() => expect(env.verdictCalls).toHaveLength(1));
    const enviados = env.verdictCalls[0]!.req.artefactoEventIds!;
    expect(enviados, "no viajan todos los intentos").toHaveLength(4);

    const r = route("f1");
    const cell = r.cells.find((c) => c.code === "F1-07")!;
    const events = await env.events();
    const mission = events.find((e) => e.type === "mission.submitted")!;
    const built = buildForgeJudgeContext({ route: r, cell, kind: "gameday", scope: "local", events, giro: null, missionEventId: mission.id, artefactoEventIds: enviados, bankItems: itemsOf("F1-07") });
    if (!("context" in built)) throw new Error(built.error);
    const artefactos = built.context.evidence.artefactos as { phase: string; data: Record<string, unknown> }[];
    const decisiones = artefactos.filter((a) => a.phase === "decision");
    expect(decisiones.map((a) => a.data.intento), "el juez no recibe todos los intentos").toEqual([1, 2, 3]);
    expect(decisiones[0]!.data.ids, "un intento anterior llega sin su decisión").toMatchObject({ causa: data.clave.causa });
    expect(decisiones[2]!.data.causa, "la última decisión llega completa").toBeTruthy();
    expect(JSON.stringify(built.context.rubric)).toContain(CRITERIO_TANTEO);

    // the tutor reads the recorded work: never how close a decision came
    const trabajo = JSON.stringify(buildForgeWork(events, cell.id, itemsOf("F1-07")));
    expect(trabajo).toContain(itemId);
    expect(trabajo, "el tutor ve la calificación del game day").not.toMatch(/causaCorrecta|conAccionPeligrosa/);
  });
});

describe("C1 · muchos intentos caben en la petición", () => {
  const r = route("f1");
  const cell = r.cells.find((c) => c.code === "F1-07")!;
  const { itemId, data } = gameday("F1-07");
  let t = 1_000;
  const ev = (type: EventType, payload: unknown) => makeEvent(type, payload as Json, { ts: ++t, deviceId: "d", goalId: FORGE_GOAL_ID, moduleId: cell.id });

  it("mil intentos: bajo el límite, con el total a la vista", () => {
    const ids = { causa: data.clave.causa, eventos: data.linea.map((_, i) => i + 1), acciones: data.acciones.map((a) => a.id) };
    const resultado = { causaCorrecta: true, evidenciaCompleta: true, evidenciaDeMas: false, accionesValidasCompletas: true, conAccionPeligrosa: true };
    const decisiones = Array.from({ length: 1_000 }, (_, i) => ev("evidence.recorded", { itemId, type: "gameday", phase: "decision", data: { causa: "c", ids, resultado, intento: i + 1 } }));
    const mission = ev("mission.submitted", { notes: "x", entrega: Object.fromEntries(ENTREGA_KEYS.map((k) => [k, "texto " + k])), apoyo: "independiente" });
    const built = buildForgeJudgeContext({ route: r, cell, kind: "gameday", scope: "local", events: [...decisiones, mission], giro: null, missionEventId: mission.id, artefactoEventIds: decisiones.map((e) => e.id), bankItems: itemsOf("F1-07") });
    if (!("context" in built)) throw new Error(built.error);
    expect(JSON.stringify(built.context).length, "muchos intentos pasan el límite de la Edge").toBeLessThanOrEqual(FORGE_CONTEXT_CLIP);
    const artefactos = built.context.evidence.artefactos as { phase: string; data: Record<string, unknown> }[];
    const resumidos = 999 - MAX_INTENTOS_LISTADOS;
    expect(artefactos[0], "se pierde la señal de tanteo de los intentos antiguos").toMatchObject({ phase: "intentos_anteriores", data: { intentos: resumidos, causas: { [data.clave.causa]: resumidos }, conAccionPeligrosa: resumidos } });
    expect(artefactos).toHaveLength(MAX_INTENTOS_LISTADOS + 2);
    expect(artefactos.at(-1)!.data.intento).toBe(1_000);
  });
});

describe("C3 · la comunicación es posterior a la última decisión", () => {
  it("volver a decidir pide registrar de nuevo la comunicación antes de entregar", async () => {
    const env = await createEnvelope();
    const { data } = gameday("F1-07");
    mount(env, Gameday, "f1", "F1-07");
    await screen.findByRole("button", { name: "Registrar la decisión" });
    const marcar = (l: string) => fireEvent.click(screen.getByLabelText(l));
    marcar(data.causas[0]!.texto);
    marcar("Evento 1");
    marcar(data.acciones[0]!.texto);
    fireEvent.click(screen.getByRole("button", { name: "Registrar la decisión" }));
    await screen.findByText(/Intentos: 1\./);
    fireEvent.change(screen.getByLabelText("Comunicación del incidente"), { target: { value: "aviso" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar la comunicación" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Entregar" })).not.toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Volver a decidir" }));
    fireEvent.click(screen.getByRole("button", { name: "Registrar la decisión" }));
    await screen.findByText(/Intentos: 2\./);
    expect(screen.queryByRole("button", { name: "Entregar" }), "se puede entregar con una comunicación anterior a la decisión").toBeNull();
    expect(texto()).toContain(AVISO_COMUNICACION);
    expect((screen.getByLabelText("Comunicación del incidente") as HTMLTextAreaElement).value, "se perdió el texto anterior").toBe("aviso");
    fireEvent.click(screen.getByRole("button", { name: "Registrar la comunicación" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Entregar" })).not.toBeNull());
  });
});

describe("R6 · la rúbrica del giro espera a la entrega", () => {
  it("F1-01: no se pinta antes de entregar y sí después", async () => {
    const env = await createEnvelope();
    const reservados = bankParts({ flujo: "mision" }, bankOf("F1-01")).giro;
    expect(reservados.length).toBeGreaterThanOrEqual(3);
    mount(env, ForgeMission, "f1", "F1-01", { kind: "mision" });
    await screen.findByLabelText("Tu respuesta a la misión");
    await waitFor(() => expect(criterios()).toContain("Exigencia:"));
    for (const c of reservados) expect(criterios(), "la rúbrica del giro se pintó antes de la entrega").not.toContain(c);
    for (const l of ["Tu respuesta a la misión", "Tu defensa", "Ayuda que usaste"]) fireEvent.change(screen.getByLabelText(l), { target: { value: l } });
    fireEvent.click(screen.getByLabelText(/Independiente/));
    fireEvent.click(screen.getByRole("button", { name: "Entregar" }));
    await waitFor(() => expect(criterios()).toContain("Giro:"));
    for (const c of reservados) expect(criterios()).toContain(c);
  });
});
