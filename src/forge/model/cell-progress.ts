import type { ArcanumEvent } from "@/core/event";
import { FORGE_PASS_SCORE, type ForgeCapability, type ForgeVerdictFields } from "@/core/forge-verdict";
import type { ReadModel } from "@/core/read-model";
import type { ForgeCellData } from "@/forge/route-data";

// THE ONE STATE of a Forge cell (pure): which step the learner is on and exactly what is missing to dominate it. The
// unlock rule is not here: a cell is dominated only by `gatePassed` (core/roadmap.ts, isMastered).

export type ForgePaso = "prediccion" | "entrega" | "giro" | "veredicto" | "en-cola" | "reprobado" | "dominada" | "sin-flujo" | "observacion";

export const CAPACIDAD: Record<ForgeCapability, string> = {
  algoritmos: "Algoritmos",
  abstraccion: "Abstracción",
  sistemas: "Sistemas",
  datos: "Datos",
  ia: "IA",
  producto: "Producto",
  comunicacion: "Comunicación",
  responsabilidad: "Responsabilidad",
};

export const FALTA_ENTREGA = "Te falta entregar tu respuesta a la misión";
export const FALTA_RETO = "Te falta responder al reto";
export const FALTA_VEREDICTO = "Te falta pedir el veredicto. Entregar no domina la celda";
export const FALTA_SIN_FLUJO = "Hoy no se puede dominar: el flujo de esta celda todavía no está disponible en la app";
export const FALTA_OBSERVACION = "Esta celda no se domina: registra una observación";

export interface ForgeProgress {
  paso: ForgePaso;
  falta: string[];
  /** titles of the cells that open when this one is approved */
  siguientes: string[];
  /** the last mission.submitted of the cell, or null */
  entrega: ArcanumEvent | null;
  /** the answer to the giro recorded after that delivery, or null */
  giroRespuesta: string | null;
}

/** Flows with a working screen. */
const CON_PANTALLA: ReadonlySet<ForgeCellData["flujo"]> = new Set(["mision", "ontologia", "proyecto", "entrevista", "expediente", "gameday", "diagnostico"]);
export function hasForgeFlow(flujo: ForgeCellData["flujo"]): boolean {
  return CON_PANTALLA.has(flujo);
}

export function criterioCritico(cell: ForgeCellData, id: string): string {
  const k = cell.criticas.find((c) => c.id === id);
  if (!k) return id === "ingles" ? "Defensa en inglés" : id;
  return k.rastro && k.rastro !== k.texto ? `${k.texto}: ${k.rastro}` : k.texto;
}

export function forgeSiguientes(readModel: ReadModel, cellId: string): string[] {
  return readModel.edges
    .filter((e) => e.from === cellId)
    .map((e) => readModel.modules.find((m) => m.id === e.to && !m.archived)?.title)
    .filter((t): t is string => !!t);
}

export function forgeCellProgress(
  readModel: ReadModel,
  events: ArcanumEvent[],
  cell: ForgeCellData,
  opts: { tieneGiro?: boolean; motivos?: ReadonlyMap<string, string> } = {},
): ForgeProgress {
  const siguientes = forgeSiguientes(readModel, cell.id);
  let entrega: ArcanumEvent | null = null;
  let idx = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.type === "mission.submitted" && e.module_id === cell.id) {
      entrega = e;
      idx = i;
      break;
    }
  }
  let giroRespuesta: string | null = null;
  for (let i = idx + 1; entrega && i < events.length; i++) {
    const e = events[i]!;
    const p = e.payload as { type?: unknown; data?: { respuesta?: unknown } | null };
    if (e.type === "evidence.recorded" && e.module_id === cell.id && p.type === "giro" && typeof p.data?.respuesta === "string" && p.data.respuesta.trim()) giroRespuesta = p.data.respuesta;
  }
  const out = (paso: ForgePaso, falta: string[]): ForgeProgress => ({ paso, falta, siguientes, entrega, giroRespuesta });

  if (readModel.modules.find((m) => m.id === cell.id)?.gatePassed) return out("dominada", []);
  if (cell.flujo === "diagnostico") {
    const latest = readModel.evidence.filter((e) => e.moduleId === cell.id && e.type === "diagnostico").at(-1);
    if (readModel.pendingAi.some((p) => p.moduleId === cell.id && p.kind === "forge")) return out("observacion", ["Tu observación está en cola"]);
    if (latest?.phase === "veredicto" && latest.source === "ai") return out("observacion", []);
    if (latest?.phase === "respuesta" || latest?.phase === "invalida") return out("observacion", ["Pide la observación de tu respuesta registrada"]);
    return out("observacion", [FALTA_OBSERVACION]);
  }
  if (cell.compuerta === null) return out("observacion", [FALTA_OBSERVACION]);
  if (!entrega && !hasForgeFlow(cell.flujo)) return out("sin-flujo", [FALTA_SIN_FLUJO]);

  const tieneGiro = opts.tieneGiro ?? false;
  if (!entrega) {
    const predijo = events.some((e) => e.module_id === cell.id && e.type === "evidence.recorded" && (e.payload as { type?: unknown }).type === "prediccion");
    return out(predijo ? "entrega" : "prediccion", [FALTA_ENTREGA, ...(tieneGiro ? [FALTA_RETO] : []), FALTA_VEREDICTO]);
  }
  if (tieneGiro && !giroRespuesta) return out("giro", [FALTA_RETO, FALTA_VEREDICTO]);

  const pending = readModel.pendingAi.filter((p) => p.kind === "forge" && p.moduleId === cell.id && p.ts >= entrega!.ts);
  const queued = pending[pending.length - 1];
  if (queued) return out("en-cola", [`El veredicto está en cola: ${opts.motivos?.get(queued.queueId) ?? "todavía no se ha evaluado"}`]);

  let verdict: { forge?: ForgeVerdictFields } | null = null;
  for (let i = idx + 1; i < events.length; i++) {
    const e = events[i]!;
    if (e.type === "gate.evaluated" && e.module_id === cell.id && e.ts >= entrega.ts) verdict = e.payload as { forge?: ForgeVerdictFields };
  }
  if (!verdict) return out("veredicto", [FALTA_VEREDICTO]);
  const f = verdict.forge;
  if (f?.scope === "nativa") return out("veredicto", ["El veredicto de la instancia real no desbloquea la celda: pide el veredicto local"]);
  const falta: string[] = [];
  for (const c of f?.essential ?? []) {
    const n = f?.capabilities?.[c] ?? 0;
    if (n < FORGE_PASS_SCORE) falta.push(`${CAPACIDAD[c] ?? c} ${n} de 4, se pide ${FORGE_PASS_SCORE}`);
  }
  for (const k of f?.critical ?? []) if (!k.passed) falta.push(`Condición crítica sin cumplir: ${criterioCritico(cell, k.id)}`);
  return out("reprobado", falta.length ? falta : ["El veredicto fue «No aprobado»: lee la retro, corrige y vuelve a entregar"]);
}
