import { describe, it, expect } from "vitest";
import { ENTREGA_KEYS, makeEvent, type ArcanumEvent, type Json } from "@/core/event";
import { buildForgeJudgeContext, mintTargetFor } from "@/forge/ai";
import { bankParts } from "@/forge/rigor/check";
import { composeRubric } from "@/forge/rigor/rubric";
import { fixtureRoute } from "@/forge/__tests__/helpers/flow-envelope";
import { readdirSync, readFileSync } from "node:fs";
import { parseExercisesMd } from "@/lib/exercises-md";
import { isForgeType, type ForgeBankItem } from "@/forge/bank/registry";
import { NO_APLICA } from "@/forge/model/cell-work";
import f0 from "@/forge/data/routes/f0.json";
import type { ForgeRouteData } from "@/forge/route-data";

// §9.5 / §22.4: the context builder (pure). A gate needs a mission.submitted with the 9 keys and a declared
// apoyo; with a giro in the bank it also needs the answer recorded AFTER that submission; an evidence submission
// needs apoyo. The apoyo of a gate comes from the mission event, never from the caller.

const route = fixtureRoute({ code: "P2-06", compuerta: "mision", flujo: "mision" });
const cell = route.cells[0]!;
let t = 1_000;
const ev = (type: ArcanumEvent["type"], payload: Record<string, unknown>): ArcanumEvent =>
  makeEvent(type, payload as Json, { ts: ++t, deviceId: "d", goalId: null, moduleId: cell.id });
const entrega = Object.fromEntries(ENTREGA_KEYS.map((k) => [k, `texto de ${k}`]));

describe("buildForgeJudgeContext", () => {
  it("entrega-pendiente without a mission.submitted, with fewer than 9 keys, or without apoyo", () => {
    expect(buildForgeJudgeContext({ route, cell, kind: "mision", scope: "local", events: [], giro: null })).toEqual({ error: "entrega-pendiente" });
    const partial = ev("mission.submitted", { notes: "x", entrega: { problema: "p" }, apoyo: "independiente" });
    expect(buildForgeJudgeContext({ route, cell, kind: "mision", scope: "local", events: [partial], giro: null, missionEventId: partial.id })).toEqual({ error: "entrega-pendiente" });
    const noApoyo = ev("mission.submitted", { notes: "x", entrega });
    expect(buildForgeJudgeContext({ route, cell, kind: "mision", scope: "local", events: [noApoyo], giro: null, missionEventId: noApoyo.id }), "se pidió la compuerta sin una entrega con apoyo").toEqual({ error: "entrega-pendiente" });
  });

  it("the apoyo of a gate comes from the mission even if the caller sends another", () => {
    const m = ev("mission.submitted", { notes: "x", entrega, apoyo: "con_apoyo" });
    const r = buildForgeJudgeContext({ route, cell, kind: "mision", scope: "local", apoyo: "independiente", events: [m], giro: null, missionEventId: m.id });
    expect("context" in r && r.context.apoyo).toBe("con_apoyo");
    expect("context" in r && Object.keys(r.context.evidence.entrega as object).length).toBe(9);
  });

  it("giro-pendiente when the bank has a giro and no answer was recorded after the submission", () => {
    const before = ev("evidence.recorded", { itemId: "giro-1", type: "giro", phase: "respuesta", outcome: "registrado", source: "local", data: { respuesta: "vieja" } });
    const m = ev("mission.submitted", { notes: "x", entrega, apoyo: "independiente" });
    const giro = { texto: "se elimina una fuente" };
    expect(buildForgeJudgeContext({ route, cell, kind: "mision", scope: "local", events: [before, m], giro, missionEventId: m.id })).toEqual({ error: "giro-pendiente" });
    const after = ev("evidence.recorded", { itemId: "giro-1", type: "giro", phase: "respuesta", outcome: "registrado", source: "local", data: { respuesta: "nueva" } });
    const r = buildForgeJudgeContext({ route, cell, kind: "mision", scope: "local", events: [before, m, after], giro, missionEventId: m.id });
    expect("context" in r && r.context.evidence.giro).toEqual({ texto: "se elimina una fuente", respuesta: "nueva" });
  });

  it("apoyo-pendiente for an evidence submission without apoyo", () => {
    expect(mintTargetFor(cell, "retencion")).toBe("evidence");
    expect(buildForgeJudgeContext({ route, cell, kind: "retencion", scope: "local", events: [], giro: null })).toEqual({ error: "apoyo-pendiente" });
    const r = buildForgeJudgeContext({ route, cell, kind: "retencion", scope: "local", apoyo: "independiente", events: [], giro: null, retencionItemId: "r1", retencion: { enunciado: "v", rubrica: ["r"] }, respuesta: "x" });
    expect("context" in r && r.context.apoyo).toBe("independiente");
    expect("context" in r && r.context.evidence.retencion).toEqual({ itemId: "r1", enunciado: "v", rubrica: ["r"], respuesta: "x" });
  });

  it("retencion-desconocida when a retention submission arrives without the variant and rubric", () => {
    const r = buildForgeJudgeContext({ route, cell, kind: "retencion", scope: "local", apoyo: "independiente", events: [], giro: null, retencionItemId: "r1", respuesta: "x" });
    expect(r, "una retención sin su variante llegó al juez").toEqual({ error: "retencion-desconocida" });
  });

  it("clips a context above 90,000 characters, marking «[recortado]»", () => {
    const big = { ...entrega, implementacion: "a".repeat(95_000) };
    const m = ev("mission.submitted", { notes: "x", entrega: big, apoyo: "independiente" });
    const r = buildForgeJudgeContext({ route, cell, kind: "mision", scope: "local", events: [m], giro: null, missionEventId: m.id });
    expect("context" in r).toBe(true);
    if ("context" in r) {
      expect(JSON.stringify(r.context).length).toBeLessThanOrEqual(90_000);
      expect((r.context.evidence.entrega as Record<string, string>).implementacion).toContain("[recortado]");
    }
  });
});

describe("buildForgeJudgeContext · the learner's notebook (F0-01, real bank)", () => {
  const data = f0 as unknown as ForgeRouteData;
  const c = data.cells[0]!;
  const exercises = parseExercisesMd(readFileSync("content/forge/exercises/f0-01.md", "utf8"))!.exercises;
  const bankItems = exercises.filter((e): e is ForgeBankItem => isForgeType(String((e as { type?: unknown }).type ?? "")));
  const rubricas = {
    mision: exercises.flatMap((e) => (e.kind === "production" && e.itemId?.startsWith("mision") ? e.rubric : [])),
    defensa: exercises.flatMap((e) => (e.kind === "production" && e.itemId?.startsWith("defensa") ? e.rubric : [])),
  };
  const at = (type: ArcanumEvent["type"], payload: Record<string, unknown>) => makeEvent(type, payload as Json, { ts: ++t, deviceId: "d", goalId: null, moduleId: c.id });
  const e9 = Object.fromEntries(ENTREGA_KEYS.map((k) => [k, k === "enfoque" ? "MARCA-ENTREGA" : NO_APLICA]));
  const m = at("mission.submitted", { notes: "x", entrega: e9, apoyo: "independiente" });
  const events = [
    at("evidence.recorded", { itemId: "prediccion-primera-pregunta", type: "prediccion", phase: "respuesta", outcome: "correcto", source: "local", data: { elegida: 1, confianza: 90 } }),
    at("note.created", { note_id: "n1", title: "Nota", markdown: "MARCA-NOTA" }),
    at("error.logged", { description: "MARCA-MURO" }),
    at("error.resolved", { insight: "MARCA-INSIGHT" }),
    m,
    at("evidence.recorded", { itemId: "giro-decision-cambia-de-manos", type: "giro", phase: "respuesta", outcome: "registrado", source: "local", data: { respuesta: "MARCA-GIRO" } }),
  ];
  const build = () => {
    const r = buildForgeJudgeContext({ route: data, cell: c, kind: "mision", scope: "local", events, giro: { texto: "La clínica avisa." }, missionEventId: m.id, bankItems, rubricas });
    if (!("context" in r)) throw new Error(r.error);
    return r.context;
  };

  it("carries prediction, note, wall, insight, delivery and giro", () => {
    const json = JSON.stringify(build());
    for (const marca of ["MARCA-ENTREGA", "MARCA-NOTA", "MARCA-MURO", "MARCA-INSIGHT", "MARCA-GIRO", "¿Quién mira hoy las citas"]) expect(json, "el evaluador no recibió " + marca).toContain(marca);
    expect(json).not.toContain(NO_APLICA);
    expect(json).toContain("aplica el mismo cambio");
  });

  it("is judged against the bank's seven mission criteria, within the Edge limits", () => {
    const { rubric } = build();
    expect(rubricas.mision).toHaveLength(7);
    for (const r of rubricas.mision) expect(rubric.join("\n"), "falta un criterio de la misión").toContain(r);
    expect(rubric.some((r) => r.startsWith("Defensa: "))).toBe(true);
    expect(rubric.some((r) => r.startsWith("Giro: "))).toBe(true);
    expect(rubric.length).toBeLessThanOrEqual(12);
    expect(rubric.every((r) => r.length <= 400)).toBe(true);
    expect(rubric.some((r) => /^(Para aprobar|Escala)/.test(r))).toBe(false);
  });
});

describe("buildForgeJudgeContext · no criterion is cut off (every packaged bank)", () => {
  const routes = readdirSync("src/forge/data/routes").map((f) => JSON.parse(readFileSync(`src/forge/data/routes/${f}`, "utf8")) as ForgeRouteData);
  // entries without their section label, glued back together: a criterion split between entries reads whole again
  const flat = (entries: string[]) => entries.map((r) => r.replace(/^(Defensa|Giro): /, "")).join(" ").replace(/\s+/g, " ");

  it("the judge receives every criterion of the challenge, the defence, the mission and the cell, within the Edge limits", () => {
    let banks = 0;
    for (const file of readdirSync("content/forge/exercises")) {
      const code = file.replace(/\.md$/, "").toUpperCase();
      const route = routes.find((r) => r.cells.some((x) => x.code === code))!;
      const cell = route.cells.find((x) => x.code === code)!;
      const exercises = parseExercisesMd(readFileSync(`content/forge/exercises/${file}`, "utf8"))!.exercises;
      const bankItems = exercises.filter((e): e is ForgeBankItem => isForgeType(String((e as { type?: unknown }).type ?? "")));
      // the same split the app uses (loaders.ts): a production whose id says «defensa» is a defence
      const parts = bankParts(cell, exercises);
      const rubricas = { mision: [...parts.mision], defensa: [...parts.defensa], enunciado: parts.enunciado };
      const giro = parts.giro;
      const r = buildForgeJudgeContext({ route, cell, kind: "retencion", scope: "local", apoyo: "independiente", events: [], giro: null, bankItems, rubricas });
      if (!("context" in r)) throw new Error(`${code}: ${r.error}`);
      const { rubric } = r.context;
      const composed = composeRubric(cell, { mision: parts.mision, defensa: parts.defensa, flujo: parts.flujo, giro });
      expect(composed.descartados, `${code}: criterios que no caben`).toEqual([]);
      expect(rubric, `${code}: el juez no recibe la rúbrica compuesta`).toEqual(composed.lineas);
      expect(r.context.mission.mision, `${code}: el juez no recibe el entregable`).toContain(parts.enunciado);
      expect(r.context.mission.mision.length, code).toBeLessThanOrEqual(4000);
      const all = [...(cell.gate?.rubrica ?? []).filter((x) => !/^(Para aprobar|Escala)/.test(x) && x.length <= 400), ...parts.mision, ...parts.defensa, ...parts.flujo, ...giro];
      const got = flat(rubric);
      for (const criterio of all) expect(got, `${code}: el evaluador no recibió entero «${criterio}»`).toContain(criterio.replace(/\s+/g, " ").trim());
      expect(rubric.length, code).toBeLessThanOrEqual(12);
      expect(rubric.every((x) => x.length <= 400), code).toBe(true);
      banks++;
    }
    expect(banks).toBe(168);
  });
});
