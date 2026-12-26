import { ENTREGA_KEYS, type ArcanumEvent, type EntregaKey, type Json } from "@/core/event";
import { project } from "@/core/projector";
import type { ForgeBankItem } from "@/forge/bank/registry";
import { ONTOLOGY_LIMITS, parseOntologyModel } from "@/forge/bank/types/ontologia";

// THE LEARNER'S WORK OF ONE FORGE CELL, collected from the log (pure). The tutor and the evaluator receive it, and the
// cell flow restores its steps from it. `data` is read from the log, not from the read model (which truncates it).

/** Stored in the entrega keys that a cell without code does not ask for (the fold needs the 9 keys). */
export const NO_APLICA = "No aplica: esta celda no pide este apartado.";

const MAX_ENTRY = 6_000;
const MAX_NOTE = 1_500;
const MAX_MODEL = 12_000;
const MAX_LIST = 10;
const ARTEFACTOS = new Set(["expediente", "entrevista", "gameday", "diagnostico"]);
export const MAX_WORK = 30_000;

/** Shown with a giro that speaks of a clinic: the learner's own project need not be one (the judge gets it too). */
export const NOTA_CLINICA = "Si tu proyecto no es de una clínica, aplica el mismo cambio (quién decide y cuándo) al tuyo.";
export const mencionaClinica = (s: string) => /cl[ií]nica/i.test(s);

export interface ForgeDraft {
  entrega?: Partial<Record<EntregaKey, string>>;
  giro?: string;
  /** unsent fields of an artifact flow (expediente, entrevista, gameday, diagnostico) */
  artefacto?: Record<string, string>;
}

const draftKey = (cellId: string) => `arcanum.forge.borrador.${cellId}`;

/** The unsent draft kept on this device (never an event, never synced). */
export function readDraft(cellId: string): ForgeDraft {
  try {
    const raw = globalThis.localStorage?.getItem(draftKey(cellId));
    const d = raw ? (JSON.parse(raw) as ForgeDraft) : {};
    return d && typeof d === "object" ? d : {};
  } catch {
    return {};
  }
}

export function writeDraft(cellId: string, draft: ForgeDraft): void {
  try {
    // the mission form and the artifact flow share the key: whoever does not send `artefacto` keeps it
    const artefacto = draft.artefacto ?? readDraft(cellId).artefacto;
    const hay = (o?: object) => Object.values(o ?? {}).some((v) => typeof v === "string" && v.trim());
    if (!hay(draft.entrega) && !draft.giro?.trim() && !hay(artefacto)) globalThis.localStorage?.removeItem(draftKey(cellId));
    else globalThis.localStorage?.setItem(draftKey(cellId), JSON.stringify({ ...draft, ...(hay(artefacto) ? { artefacto } : { artefacto: undefined }) }));
  } catch {
    /* storage full or blocked: the draft simply is not kept */
  }
}

/** Where the ontology editor keeps its unsent model on this device. */
export const ontologyDraftKey = (cellId: string, itemId: string) => `arcanum_forge_ontologia:${cellId}:${itemId}`;

/** The unsent ontology model of the cell as JSON, or undefined when there is none or it is still empty. */
export function readOntologyDraft(cellId: string, bankItems: ForgeBankItem[]): string | undefined {
  for (const item of bankItems.filter((i) => i.type === "ontologia")) {
    try {
      const raw = globalThis.localStorage?.getItem(ontologyDraftKey(cellId, item.itemId));
      if (!raw || raw.length > ONTOLOGY_LIMITS.bytes) continue;
      const m = parseOntologyModel(JSON.parse(raw));
      if (typeof m !== "string" && (m.objetos.length || m.links.length || m.acciones.length || m.interfaces?.length)) return JSON.stringify(m);
    } catch {
      /* unreadable draft: there is nothing to show */
    }
  }
  return undefined;
}

export interface ForgeWork {
  prediccion?: { enunciado: string; eleccion: string; confianza: number | null; acierto: boolean };
  /** the last delivered entrega, without the sections the cell did not ask for */
  entrega?: Partial<Record<EntregaKey, string>>;
  giro?: { reto?: string; respuesta: string };
  notas: { titulo: string; texto: string }[];
  muros: string[];
  insights: string[];
  /** the last delivered ontology model, as JSON */
  modelo?: string;
  practica: { item: string; tipo: string; resultado: string; respuesta?: string }[];
  veredicto?: { aprobado: boolean; resumen: string; retro: string };
  borradorSinEnviar?: ForgeDraft & { modelo?: string };
}

const rec = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + " [recortado]" : s);
const lastN = <T,>(a: T[]) => a.slice(-MAX_LIST);
// the same model reads the same whatever order the store returns its keys in
const canon = (json: string) => JSON.stringify(JSON.parse(json), (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));

/** The sections of a stored entrega that carry real text (drops the «No aplica» filler). */
export function realEntrega(x: unknown): Partial<Record<EntregaKey, string>> {
  const o = rec(x);
  const out: Partial<Record<EntregaKey, string>> = {};
  for (const k of ENTREGA_KEYS) {
    const v = str(o[k]);
    if (v.trim() && v !== NO_APLICA) out[k] = v;
  }
  return out;
}

export function buildForgeWork(events: ArcanumEvent[], cellId: string, bankItems: ForgeBankItem[] = [], borrador?: ForgeDraft, borradorModelo?: string): ForgeWork {
  const own = events.filter((e) => e.module_id === cellId);
  const work: ForgeWork = { notas: [], muros: [], insights: [], practica: [] };
  let submittedTs: number | null = null;
  let modelo: string | undefined;
  for (const e of own) {
    const p = rec(e.payload as Json);
    if (e.type === "mission.submitted") {
      work.entrega = realEntrega(p.entrega);
      for (const k of Object.keys(work.entrega) as EntregaKey[]) work.entrega[k] = cut(work.entrega[k]!, MAX_ENTRY);
      submittedTs = e.ts;
      // a new delivery makes the earlier giro answer and verdict belong to the previous one
      delete work.giro;
      delete work.veredicto;
    } else if (e.type === "error.logged") work.muros.push(cut(str(p.description), MAX_NOTE));
    else if (e.type === "error.resolved") work.insights.push(cut(str(p.insight), MAX_NOTE));
    else if (e.type === "checkpoint.passed") work.practica.push({ item: str(p.kind) || "checkpoint", tipo: "checkpoint", resultado: `puntaje ${String(p.score ?? "")}` });
    else if (e.type === "gate.evaluated") {
      if (submittedTs !== null && e.ts >= submittedTs) work.veredicto = { aprobado: p.passed === true, resumen: cut(str(p.summary), MAX_NOTE), retro: cut(str(p.feedback), MAX_ENTRY) };
    } else if (e.type === "evidence.recorded") {
      const d = rec(p.data);
      if (p.type === "prediccion" && p.phase === "respuesta") {
        if (work.prediccion) continue; // the first prediction is the one that counts
        const item = bankItems.find((i) => i.type === "prediccion" && i.itemId === p.itemId);
        const opciones = (item?.data as { opciones?: string[] } | undefined)?.opciones ?? [];
        const elegida = typeof d.elegida === "number" ? d.elegida : -1;
        work.prediccion = {
          enunciado: cut(item?.statement ?? "", MAX_NOTE),
          eleccion: opciones[elegida] ?? `opción ${elegida + 1}`,
          confianza: typeof d.confianza === "number" ? d.confianza : null,
          acierto: p.outcome === "correcto",
        };
      } else if (p.type === "giro") {
        const respuesta = str(d.respuesta);
        const item = bankItems.find((i) => i.type === "giro" && i.itemId === p.itemId);
        if (respuesta.trim()) work.giro = { ...(item ? { reto: cut(item.statement, MAX_NOTE) } : {}), respuesta: cut(respuesta, MAX_ENTRY) };
      } else if (p.phase !== "veredicto" && p.phase !== "invalida") {
        // what the learner answered; the ontology model travels once, in `modelo`
        const { modelo: entregado, modeloSha10: _sha, ...respuesta } = d;
        if (p.type === "ontologia" && p.phase === "modelo" && entregado) modelo = JSON.stringify(entregado);
        // the artifact of a flow is the learner's main work in the cell: it travels as long as a delivery section
        const max = ARTEFACTOS.has(str(p.type)) && p.phase !== "turno" ? MAX_ENTRY : MAX_NOTE;
        // the grade of a game day decision is for the judge only: the tutor reads this work (CA-40)
        if (p.type === "gameday") delete respuesta.resultado;
        work.practica.push({ item: str(p.itemId), tipo: str(p.type), resultado: str(p.outcome), ...(Object.keys(respuesta).length ? { respuesta: cut(JSON.stringify(respuesta), max) } : {}) });
      }
    }
  }
  work.notas = lastN(project(events).notes.filter((n) => n.moduleId === cellId).sort((a, b) => a.updatedTs - b.updatedTs)).map((n) => ({
    titulo: cut(n.title || "(sin título)", 200),
    texto: cut(n.markdown, MAX_NOTE),
  }));
  work.muros = lastN(work.muros);
  work.insights = lastN(work.insights);
  work.practica = lastN(work.practica);
  if (modelo) work.modelo = cut(modelo, MAX_MODEL);
  const sinEnviar = borradorModelo && !(modelo && canon(modelo) === canon(borradorModelo)) ? cut(borradorModelo, MAX_MODEL) : undefined;
  if (borrador || sinEnviar) {
    const entrega = realEntrega(borrador?.entrega);
    for (const k of Object.keys(entrega) as EntregaKey[]) {
      if (entrega[k] === work.entrega?.[k]) delete entrega[k];
      else entrega[k] = cut(entrega[k]!, MAX_ENTRY);
    }
    const giro = borrador?.giro?.trim() && borrador.giro !== work.giro?.respuesta ? cut(borrador.giro, MAX_ENTRY) : undefined;
    const artefacto = Object.fromEntries(Object.entries(borrador?.artefacto ?? {}).filter(([, v]) => v?.trim()).map(([k, v]) => [k, cut(v, MAX_ENTRY)]));
    const hayArtefacto = Object.keys(artefacto).length > 0;
    if (Object.keys(entrega).length || giro || sinEnviar || hayArtefacto)
      work.borradorSinEnviar = { ...(Object.keys(entrega).length ? { entrega } : {}), ...(giro ? { giro } : {}), ...(sinEnviar ? { modelo: sinEnviar } : {}), ...(hayArtefacto ? { artefacto } : {}) };
  }
  return fit(work);
}

/** Keep the whole thing under MAX_WORK: drop the oldest list entries first, then shorten the longest texts. */
function fit(w: ForgeWork): ForgeWork {
  const size = () => JSON.stringify(w).length;
  for (const list of [w.practica, w.insights, w.muros, w.notas] as unknown[][]) {
    while (size() > MAX_WORK && list.length > 1) list.shift();
  }
  const groups = [w.borradorSinEnviar?.entrega, w.borradorSinEnviar?.artefacto, w.entrega, w.borradorSinEnviar, w].filter(Boolean) as Record<string, unknown>[];
  for (const g of groups) {
    while (size() > MAX_WORK) {
      const longest = Object.entries(g).filter((e): e is [string, string] => typeof e[1] === "string").sort((a, b) => b[1].length - a[1].length)[0];
      if (!longest || longest[1].length <= 200) break;
      g[longest[0]] = cut(longest[1], Math.floor(longest[1].length / 2));
    }
  }
  return w;
}
