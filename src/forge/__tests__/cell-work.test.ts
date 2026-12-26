import { describe, expect, it } from "vitest";
import { ENTREGA_KEYS, makeEvent, type ArcanumEvent, type Json } from "@/core/event";
import type { ForgeBankItem } from "@/forge/bank/registry";
import { buildForgeWork, MAX_WORK, NO_APLICA, ontologyDraftKey, readOntologyDraft } from "@/forge/model/cell-work";

// The one collector of the learner's work in a cell: the tutor and the judge are fed from it.
const CELL = "cf000000-0000-4000-8000-000000000001";
const OTRA = "cf000000-0000-4000-8000-000000000002";
let t = 1_000;
const ev = (type: ArcanumEvent["type"], payload: Record<string, unknown>, moduleId = CELL) => makeEvent(type, payload as Json, { ts: ++t, deviceId: "d", goalId: null, moduleId });
const entrega = (enfoque: string) => Object.fromEntries(ENTREGA_KEYS.map((k) => [k, k === "enfoque" ? enfoque : NO_APLICA]));

describe("buildForgeWork", () => {
  const events = [
    ev("evidence.recorded", { itemId: "pred-1", type: "prediccion", phase: "respuesta", outcome: "incorrecto", source: "local", data: { elegida: 0, confianza: 70 } }),
    ev("note.created", { note_id: "n1", title: "Cuaderno", markdown: "MI-NOTA" }),
    ev("note.created", { note_id: "n2", title: "Ajena", markdown: "NOTA-AJENA" }, OTRA),
    ev("error.logged", { description: "MI-MURO" }),
    ev("error.resolved", { insight: "MI-INSIGHT" }),
    ev("error.resolved", { insight: "INSIGHT-AJENO" }, OTRA),
    ev("checkpoint.passed", { score: 1, kind: "checkpoint" }),
    ev("mission.submitted", { notes: "x", entrega: entrega("MI-ENTREGA"), apoyo: "independiente" }),
    ev("evidence.recorded", { itemId: "giro-1", type: "giro", phase: "respuesta", outcome: "registrado", source: "local", data: { respuesta: "MI-GIRO" } }),
    ev("gate.evaluated", { passed: false, summary: "MI-VEREDICTO", feedback: "retro", source: "ai" }),
  ];

  it("collects every source of this cell and nothing of another", () => {
    const w = buildForgeWork(events, CELL, [], { entrega: { defensa: "MI-BORRADOR" } });
    const json = JSON.stringify(w);
    for (const s of ["MI-NOTA", "MI-MURO", "MI-INSIGHT", "MI-ENTREGA", "MI-GIRO", "MI-VEREDICTO", "MI-BORRADOR", "checkpoint"]) expect(json, s).toContain(s);
    expect(w.prediccion).toMatchObject({ confianza: 70, acierto: false });
    expect(w.entrega).toEqual({ enfoque: "MI-ENTREGA" });
    expect(json).not.toContain("AJEN");
    expect(json).not.toContain("No aplica");
  });

  const modelo = (nombre: string) => ({ objetos: [{ id: "o1", nombre, llave: "id", justifica: [], propiedades: [] }], links: [], acciones: [], interfaces: [] });
  const items = [{ type: "ontologia", itemId: "onto" }] as unknown as ForgeBankItem[];

  it("carries the delivered ontology model, the unsent one and what was answered in other exercises", () => {
    localStorage.setItem(ontologyDraftKey(CELL, "onto"), JSON.stringify(modelo("MODELO-BORRADOR")));
    const all = [
      ev("evidence.recorded", { itemId: "sql-1", type: "sql", phase: "respuesta", outcome: "incorrecto", source: "local", data: { consulta: "SELECT MI-CONSULTA" } }),
      ev("evidence.recorded", { itemId: "onto", type: "ontologia", phase: "modelo", outcome: "correcto", source: "local", data: { modelo: modelo("MODELO-ENTREGADO"), hallazgos: [] } }),
    ];
    const w = buildForgeWork(all, CELL, items, {}, readOntologyDraft(CELL, items));
    expect(w.modelo, "no llega el modelo entregado").toContain("MODELO-ENTREGADO");
    expect(w.borradorSinEnviar?.modelo, "no llega el borrador del editor").toContain("MODELO-BORRADOR");
    expect(w.practica[0]?.respuesta, "no llega la respuesta del ejercicio").toContain("MI-CONSULTA");
    // a draft equal to what was delivered is not "unsent", even with its keys in another order
    const { links, ...resto } = modelo("MODELO-ENTREGADO");
    expect(buildForgeWork(all, CELL, items, {}, JSON.stringify({ links, ...resto })).borradorSinEnviar).toBeUndefined();
    localStorage.clear();
  });

  it("clips two huge ontology models to stay under the total", () => {
    // as a real model: many short quoted fields, so its JSON grows when it travels inside another JSON
    const grande = (c: string) => ({ ...modelo(c), objetos: Array.from({ length: 40 }, (_, i) => ({ ...modelo(c).objetos[0]!, id: "o" + i, propiedades: Array.from({ length: 6 }, (_, k) => ({ id: "p" + k, nombre: c.repeat(4), tipo: "texto", requerido: true })) })) });
    const w = buildForgeWork(
      [ev("evidence.recorded", { itemId: "onto", type: "ontologia", phase: "modelo", outcome: "correcto", source: "local", data: { modelo: grande("a") } }), ev("mission.submitted", { notes: "x", entrega: Object.fromEntries(ENTREGA_KEYS.map((k) => [k, "e".repeat(9_000)])), apoyo: "independiente" })],
      CELL,
      items,
      {},
      JSON.stringify(grande("b")),
    );
    expect(JSON.stringify(w).length).toBeLessThanOrEqual(MAX_WORK);
    expect(w.modelo).toContain("aaaa");
    expect(w.entrega?.enfoque).toContain("eeee");
    expect(w.borradorSinEnviar?.modelo).toContain("bbbb");
  });

  it("a new delivery drops the giro answer and the verdict of the previous one", () => {
    const w = buildForgeWork([...events, ev("mission.submitted", { notes: "x", entrega: entrega("SEGUNDA"), apoyo: "independiente" })], CELL);
    expect(w.entrega?.enfoque).toBe("SEGUNDA");
    expect(w.giro).toBeUndefined();
    expect(w.veredicto).toBeUndefined();
  });

  it("keeps the newest ten notes and walls, clips each text and stays under the total", () => {
    const many: ArcanumEvent[] = [];
    for (let i = 0; i < 14; i++) many.push(ev("note.created", { note_id: "m" + i, title: "N" + i, markdown: "n".repeat(4_000) }), ev("error.logged", { description: "muro " + i + " " + "m".repeat(4_000) }));
    many.push(ev("mission.submitted", { notes: "x", entrega: Object.fromEntries(ENTREGA_KEYS.map((k) => [k, "e".repeat(9_000)])), apoyo: "independiente" }));
    const w = buildForgeWork(many, CELL);
    expect(JSON.stringify(w).length).toBeLessThanOrEqual(MAX_WORK);
    expect(w.notas.length).toBeLessThanOrEqual(10);
    expect(w.notas.every((n) => n.texto.length <= 1_520)).toBe(true);
    expect(w.muros.at(-1)).toContain("muro 13 ");
    expect(Object.values(w.entrega!).every((v) => v.length <= 6_020)).toBe(true);
  });
});
