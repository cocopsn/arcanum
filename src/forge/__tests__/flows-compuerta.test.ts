import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const invoke = vi.fn(async () => ({ data: { reply: "una respuesta", revealed: [] }, error: null }));
vi.mock("@/sync/client", () => ({ getSupabase: () => ({ auth: { getSession: async () => ({ data: { session: {} } }) }, functions: { invoke } }) }));
vi.mock("@/forge/loaders", async () => {
  const { readFileSync } = await import("node:fs");
  const { parseExercisesMd } = await import("@/lib/exercises-md");
  const ejercicios = (code: string) => parseExercisesMd(readFileSync(`content/forge/exercises/${code.toLowerCase()}.md`, "utf8"))!.exercises;
  const no = async () => null;
  return { loadForgeRoute: no, ensureForgeBank: no, loadForgeBankRubrics: no, loadForgeBankItems: async (code: string) => ({ items: ejercicios(code).filter((e) => e.kind === "forge"), pendientes: [] }) };
});

import { makeEvent, ENTREGA_KEYS, type ArcanumEvent, type EventType, type Json } from "@/core/event";
import { FORGE_GOAL_ID } from "@/core/forge-verdict";
import { project } from "@/core/projector";
import { SEED_EVENTS } from "@/lib/seed";
import { parseExercisesMd } from "@/lib/exercises-md";
import { drainForgeItem } from "@/forge/ai-drain";
import type { ForgeJudgeContext } from "@/forge/ai";
import { askSimulatedUser, bindForgeRuntime, type ForgeVerdictKind } from "@/forge/ai-port";
import type { ForgeBankItem } from "@/forge/bank/registry";
import { forgeCellState } from "@/forge/model/console-stats";
import { bankParts } from "@/forge/rigor/check";
import type { ForgeRouteData } from "@/forge/route-data";
import { buildForgeWork, readDraft, writeDraft } from "@/forge/model/cell-work";

// §9.5: what every artifact flow leaves in the log, judged through the real queue drain. Only an approved verdict
// dominates the cell; without one, or with a failed one, the next cell stays sealed. A diagnostic never dominates.

const route = (slug: string) => JSON.parse(readFileSync(`src/forge/data/routes/${slug}.json`, "utf8")) as ForgeRouteData;
const bankOf = (code: string) => parseExercisesMd(readFileSync(`content/forge/exercises/${code.toLowerCase()}.md`, "utf8"))!.exercises;
let t = Date.UTC(2026, 11, 26, 8);

async function judge(slug: string, code: string, kind: ForgeVerdictKind, aprueba: boolean | null) {
  const r = route(slug);
  const cell = r.cells.find((c) => c.code === code)!;
  const events: ArcanumEvent[] = [...SEED_EVENTS];
  const push = (type: EventType, payload: unknown) => {
    const e = makeEvent(type, payload as Json, { ts: ++t, deviceId: "d", goalId: FORGE_GOAL_ID, moduleId: cell.id });
    events.push(e);
    return e;
  };
  const artefacto = push("evidence.recorded", { itemId: "artefacto-x", type: kind === "mision" ? "proyecto" : kind, phase: "memo", outcome: "registrado", source: "local", data: { texto: "MARCA-ARTEFACTO" } });
  const mission = push("mission.submitted", { notes: "x", entrega: Object.fromEntries(ENTREGA_KEYS.map((k) => [k, "texto " + k])), apoyo: "independiente" });
  push("evidence.recorded", { itemId: "giro-x", type: "giro", phase: "respuesta", outcome: "registrado", source: "local", data: { respuesta: "cambio" } });
  let ctx: ForgeJudgeContext | null = null;
  if (aprueba !== null) {
    const exercises = bankOf(code);
    const p = bankParts({ flujo: "mision" }, exercises);
    await drainForgeItem(
      {
        queueId: `q-${code}-${t}`,
        kind: "forge",
        moduleId: cell.id,
        goalId: FORGE_GOAL_ID,
        ts: t,
        input: { action: "forge_judge", kind, cellCode: code, scope: "local", apoyo: "independiente", missionEventId: mission.id, artefactoEventIds: [artefacto.id], dataVersion: "maestro" } as unknown as Json,
      },
      {
        events: async () => events,
        fire: async (type, payload) => push(type, payload).id,
        loadRoute: async () => r,
        loadBankItems: async () => ({ items: exercises.filter((e): e is ForgeBankItem => e.kind === "forge"), pendientes: [] }),
        ensureBank: async () => ({ ok: true, refreshed: false, pendientes: [] }),
        loadRubrics: async () => ({ mision: [...p.mision], defensa: [...p.defensa], enunciado: p.enunciado, codigo: false }),
        invoke: async (c) => {
          ctx = c;
          return {
            ok: true,
            data: { provider: "x", kind, capabilities: Object.fromEntries(c.essential.map((e) => [e, aprueba ? 3 : 1])), critical: c.critical.map((k) => ({ id: k.id, passed: aprueba })), failureMode: null, scope: "local", questions: [], passed: aprueba, summary: "s", feedback: "f" },
          };
        },
      },
    );
  }
  const rm = project(events);
  const byId = new Map(rm.modules.map((m) => [m.id, m]));
  const siguientes = rm.edges.filter((e) => e.from === cell.id).map((e) => forgeCellState(byId.get(e.to), rm, byId));
  return { cell, ctx: ctx as ForgeJudgeContext | null, dominada: !!byId.get(cell.id)?.gatePassed, siguientes };
}

const CASOS: [string, string, ForgeVerdictKind][] = [
  ["expedientes", "SD-02", "expediente"],
  ["f1", "F1-03", "entrevista"],
  ["f1", "F1-07", "gameday"],
  ["f2", "F2-01", "mision"],
];

describe("cierre de los flujos por artefacto", () => {
  it.each(CASOS)("%s %s: sólo un veredicto aprobado domina", async (slug, code, kind) => {
    const sin = await judge(slug, code, kind, null);
    expect(sin.dominada).toBe(false);
    const mal = await judge(slug, code, kind, false);
    expect(mal.dominada).toBe(false);
    for (const r of [sin, mal]) expect(r.siguientes.every((s) => s === "sellado"), `${code}: se abrió la siguiente`).toBe(true);
    expect(JSON.stringify(mal.ctx!.evidence.artefactos)).toContain("MARCA-ARTEFACTO");
    for (const linea of bankParts(mal.cell, bankOf(code)).flujo) expect(mal.ctx!.rubric.join("\n")).toContain(linea);
    const bien = await judge(slug, code, kind, true);
    expect(bien.dominada).toBe(true);
  });
  it("un diagnóstico aprobado por el juez queda como observación: no domina", async () => {
    const r = await judge("diagnostico", "D1", "diagnostico", true);
    expect(r.ctx).not.toBeNull();
    expect(r.dominada).toBe(false);
  });
});

describe("borrador de un flujo por artefacto", () => {
  it("el formulario de la misión no lo borra y el tutor lo recibe", () => {
    writeDraft("celda-b", { artefacto: { memo: "MARCA-BORRADOR" } });
    writeDraft("celda-b", { entrega: {}, giro: "" });
    expect(readDraft("celda-b").artefacto, "guardar la entrega borró el borrador del flujo").toEqual({ memo: "MARCA-BORRADOR" });
    expect(buildForgeWork([], "celda-b", [], readDraft("celda-b")).borradorSinEnviar?.artefacto).toEqual({ memo: "MARCA-BORRADOR" });
  });
});

describe("askSimulatedUser (forge_interview)", () => {
  it("manda la hoja y la pregunta a la Edge y no escribe nada en el log", async () => {
    const fire = vi.fn(async () => "x");
    bindForgeRuntime({ events: async () => [], fire });
    const itemId = bankOf("F1-03").find((e) => e.kind === "forge" && e.type === "entrevista")! as ForgeBankItem;
    const r = await askSimulatedUser({ cellCode: "F1-03", itemId: itemId.itemId, fase: "preguntas", persona: "jefe", question: "¿quién decide?" });
    expect(r).toEqual({ estado: "respuesta", reply: "una respuesta", revealed: [] });
    expect(invoke).toHaveBeenCalledWith("ai-router", { body: { action: "forge_interview", context: expect.objectContaining({ question: "¿quién decide?", persona: "jefe", transcript: [] }) } });
    expect(fire).not.toHaveBeenCalled();
    bindForgeRuntime(null);
  });
});
