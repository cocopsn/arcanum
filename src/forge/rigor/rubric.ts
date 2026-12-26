// The rubric the judge receives, composed WITHOUT cutting anything (plan.md §1, decision 3). The Edge admits 12
// lines of 400 characters: whole criteria are grouped into labelled lines and what does not fit is returned in
// `descartados`, never sliced.
import type { ForgeCellData } from "@/forge/route-data";
import { cellTipo, type CellTipo } from "./tipo";

export const RUBRICA_MAX_LINEAS = 12;
export const RUBRICA_MAX_LINEA = 400;

export const CRITERIOS_POR_TIPO: Readonly<Record<CellTipo, readonly string[]>> = {
  codigo: [
    "El código está pegado completo y resuelve el enunciado",
    "Las pruebas incluyen casos frontera y su salida pegada",
    "El costo se justifica, no sólo se enuncia",
  ],
  datos: [
    "La consulta o el esquema está escrito completo",
    "Los resultados se verifican con conteos o casos concretos",
    "Dice qué pasa con duplicados, nulos o concurrencia",
  ],
  diseno: [
    "Nombra una alternativa más simple y por qué se descarta",
    "Describe al menos un fallo y su recuperación",
    "Dice dónde se garantiza cada invariante",
  ],
  comunicacion: ["Nombra al destinatario y la decisión que toma", "Separa hechos de supuestos", "Declara qué falta por saber"],
  incidente: [
    "La línea de tiempo cita evidencia",
    "La causa se sustenta y se distingue de factores contribuyentes",
    "Cada acción tiene cómo verificarse",
  ],
  laboratorio: [
    "Pega el comando y su salida real",
    "Explica un fallo que tuvo y cómo lo diagnosticó",
    "La evidencia corresponde al código descrito",
  ],
  proyecto: [
    "Entrega decisión de usuario, antes y después sobre los mismos datos",
    "Muestra pruebas, incluidas las negativas",
    "Lo que afirma tiene un artefacto pegado o enlazado",
  ],
  diagnostico: ["Resultado, ayuda usada, dudas y confianza declarados antes de comprobar", "Las lagunas se nombran"],
};

/** Every `gameday` adds it: the judge receives ALL the decisions of the learner (owner's decision, R5). */
export const CRITERIO_TANTEO =
  "Las decisiones registradas no salen de probar combinaciones hasta acertar: cada cambio de causa, evidencia o acciones se explica con evidencia en la comunicación";

export interface RubricParts {
  mision: readonly string[];
  defensa: readonly string[];
  /** rubric of the expediente / entrevista / gameday item of the cell's own flow */
  flujo?: readonly string[];
  giro?: readonly string[];
}

export interface ComposedRubric {
  lineas: string[];
  /** whole criteria that did not fit; a complete cell has none */
  descartados: string[];
}

/** Join whole pieces into lines of at most RUBRICA_MAX_LINEA characters, label included. */
function group(label: string, sep: string, pieces: readonly string[], descartados: string[]): { texto: string; piezas: string[] }[] {
  const out: { texto: string; piezas: string[] }[] = [];
  for (const raw of pieces) {
    const piece = raw.trim();
    if (!piece) continue;
    const last = out[out.length - 1];
    if (last && last.texto.length + sep.length + piece.length <= RUBRICA_MAX_LINEA) {
      last.texto += sep + piece;
      last.piezas.push(piece);
    } else if (label.length + piece.length <= RUBRICA_MAX_LINEA) out.push({ texto: label + piece, piezas: [piece] });
    else descartados.push(piece);
  }
  return out;
}

export function composeRubric(cell: Pick<ForgeCellData, "code" | "flujo" | "gate">, parts: RubricParts): ComposedRubric {
  const descartados: string[] = [];
  // the two generic lines of §05 say how to grade, not what this cell asks
  const gate = (cell.gate?.rubrica ?? [])
    .filter((r) => !/^(Para aprobar|Escala)/.test(r))
    .flatMap((r) => (r.length <= RUBRICA_MAX_LINEA ? [{ texto: r, piezas: [r] }] : group("", " ", r.split(/(?<=[.;!?])\s+/), descartados)));
  const todas = [
    ...gate,
    ...group("Exigencia: ", " · ", [...CRITERIOS_POR_TIPO[cellTipo(cell)], ...(cell.flujo === "gameday" ? [CRITERIO_TANTEO] : [])], descartados),
    ...group("Misión: ", " · ", parts.mision, descartados),
    ...group("Defensa: ", " · ", parts.defensa, descartados),
    ...group("Entrega: ", " · ", parts.flujo ?? [], descartados),
    ...group("Giro: ", " · ", parts.giro ?? [], descartados),
  ];
  for (const sobra of todas.slice(RUBRICA_MAX_LINEAS)) descartados.push(...sobra.piezas);
  return { lineas: todas.slice(0, RUBRICA_MAX_LINEAS).map((l) => l.texto), descartados };
}
