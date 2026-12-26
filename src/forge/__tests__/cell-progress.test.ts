import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { ENTREGA_KEYS, makeEvent, type ArcanumEvent, type Json } from "@/core/event";
import { FORGE_GOAL_ID } from "@/core/forge-verdict";
import { project } from "@/core/projector";
import { nodeStatus } from "@/core/roadmap";
import { SEED_EVENTS } from "@/lib/seed";
import { forgeCellState, forgeConsoleStats } from "@/forge/model/console-stats";
import { forgeCellProgress, FALTA_SIN_FLUJO, FALTA_VEREDICTO } from "@/forge/model/cell-progress";
import f0 from "@/forge/data/routes/f0.json";
import type { ForgeRouteData } from "@/forge/route-data";

// One state per cell: what is shown, the dominance rule and the unlock must agree. The events have the shape of the
// ones a learner leaves in F0-01 (prediction, delivery, giro, «Iniciar tópico»).
const route = f0 as unknown as ForgeRouteData;
const [c1, c2] = [route.cells[0]!, route.cells[1]!];
let t = Date.UTC(2026, 11, 26, 8);
const ev = (type: ArcanumEvent["type"], payload: Record<string, unknown>) => makeEvent(type, payload as Json, { ts: ++t, deviceId: "d", goalId: FORGE_GOAL_ID, moduleId: c1.id });
const old = ev("gate.evaluated", { passed: false, summary: "viejo", feedback: "", source: "ai", score: 0 });
const work = [
  old,
  ev("evidence.recorded", { itemId: "prediccion-primera-pregunta", type: "prediccion", phase: "respuesta", outcome: "correcto", source: "local", data: { elegida: 1, confianza: 90 } }),
  ev("mission.submitted", { notes: "x", entrega: Object.fromEntries(ENTREGA_KEYS.map((k) => [k, "texto " + k])), apoyo: "independiente" }),
  ev("evidence.recorded", { itemId: "giro-decision-cambia-de-manos", type: "giro", phase: "respuesta", outcome: "registrado", source: "local", data: { respuesta: "giro" } }),
  ev("module.started", {}),
];
const verdict = (passed: boolean, over: Record<string, unknown> = {}) =>
  ev("gate.evaluated", {
    passed,
    summary: "s",
    feedback: "f",
    source: "ai",
    score: passed ? 0.75 : 0.25,
    forge: { v: 1, kind: "mision", essential: ["producto", "comunicacion"], capabilities: { producto: passed ? 3 : 1, comunicacion: 3 }, critical: [{ id: "correctitud", passed }], failureMode: null, scope: "local", apoyo: "independiente", ...over },
  });

function state(extra: ArcanumEvent[] = []) {
  const events = [...SEED_EVENTS, ...work, ...extra];
  const rm = project(events);
  const byId = new Map(rm.modules.map((m) => [m.id, m]));
  return {
    p1: forgeCellProgress(rm, events, c1, { tieneGiro: true }),
    s1: forgeCellState(byId.get(c1.id), rm, byId),
    s2: forgeCellState(byId.get(c2.id), rm, byId),
    n2: nodeStatus(byId.get(c2.id)!, rm.edges, byId),
    dominadas: forgeConsoleStats(rm).porRuta.f0!.dominadas,
  };
}

describe("forgeCellProgress", () => {
  it("delivered and answered: the next step is to ask for the verdict, and it says so", () => {
    const s = state();
    expect(s.p1.paso).toBe("veredicto");
    expect(s.p1.falta).toEqual([FALTA_VEREDICTO]);
    expect(s.p1.siguientes).toContain(c2.title);
    expect(s.p1.giroRespuesta).toBe("giro");
    expect(s.s2).toBe("sellado");
  });

  it("a failed verdict says which capability and which condition are missing, and F0-02 stays sealed", () => {
    const s = state([verdict(false)]);
    expect(s.p1.paso).toBe("reprobado");
    expect(s.p1.falta[0]).toBe("Producto 1 de 4, se pide 3");
    expect(s.p1.falta[1]).toContain("Condición crítica sin cumplir: Correctitud");
    expect(s.s2).toBe("sellado");
    expect(s.dominadas).toBe(0);
  });

  it("an approved verdict dominates F0-01 even when started, and opens F0-02", () => {
    const s = state([verdict(true)]);
    expect(s.p1.paso).toBe("dominada");
    expect(s.p1.falta).toEqual([]);
    expect(s.s1, "una celda aprobada no se muestra dominada").toBe("dominado");
    expect(s.s2).toBe("disponible");
    expect(s.n2).toBe("available");
    expect(s.dominadas).toBe(1);
  });

  it("a native verdict does not dominate", () => {
    const s = state([verdict(false, { scope: "nativa", nativePassed: true })]);
    expect(s.p1.paso).toBe("veredicto");
    expect(s.s2).toBe("sellado");
  });

  it("every one of the 168 cells answers, and a cell not dominated always says what is missing", async () => {
    const dir = "src/forge/data/routes";
    const files = readdirSync(dir).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as ForgeRouteData);
    const events = [...SEED_EVENTS];
    const rm = project(events);
    let n = 0;
    for (const f of files) {
      for (const cell of f.cells) {
        n++;
        const p = forgeCellProgress(rm, events, cell, { tieneGiro: true });
        expect(p.falta.length, cell.code).toBeGreaterThan(0);
        // every flow has a screen: no cell answers «no se puede dominar»
        expect(p.falta, cell.code).not.toContain(FALTA_SIN_FLUJO);
      }
    }
    expect(n).toBe(168);
  });
});
