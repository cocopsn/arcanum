// The TYPE of a Forge cell decides which fixed criteria the judge gets (plan.md §1). Deterministic and pure: the
// flow rules; for `mision` and `ontologia` the reviewed code list, then the track.
import type { ForgeCellData } from "@/forge/route-data";

export type CellTipo = "codigo" | "datos" | "diseno" | "comunicacion" | "incidente" | "laboratorio" | "proyecto" | "diagnostico";

const range = (p: string, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `${p}${String(a + i).padStart(2, "0")}`);

/** External labs (CS144, CMU, MIT). They win over PIDE_CODIGO, which also lists them. */
const LABORATORIO = new Set<string>([...range("SW3-", 1, 3), ...range("SW4-", 1, 7)]);

/** The mission asks to write or run code (copy of the reviewed table in scripts/forge/audit-path.ts). */
export const PIDE_CODIGO: ReadonlySet<string> = new Set<string>([
  ...range("A1-", 1, 8), ...range("A2-", 1, 8),
  "F0-02", "F0-03", "F0-04", "F0-05", "F0-06", "F0-08", ...range("F2-", 1, 6),
  "S1-02", "S1-03", "S1-04", "S1-05", "S1-07", "S2-02", "S2-05", "S2-06",
  ...range("SW1-", 1, 7), ...range("SW2-", 1, 7), ...range("SW3-", 1, 7), ...range("SW4-", 1, 7),
  "P1-01", "P1-02", "P1-03", "P1-04", "P1-05", "P1-07", "P1-08", "P2-05", "P2-06",
  "P3-02", "P3-03", "P3-04", "P3-05", "P3-06", "P4-02", "P4-03", "P4-04", "P4-05", "P4-06", "P4-07", "P5-04",
  ...range("X", 1, 20), "X23", "X24", "D1", "D3", "D4",
]);

const POR_FLUJO: Partial<Record<ForgeCellData["flujo"], CellTipo>> = {
  expediente: "diseno",
  gameday: "incidente",
  proyecto: "proyecto",
  entrevista: "comunicacion",
  diagnostico: "diagnostico",
};

const POR_PISTA: Record<string, CellTipo> = {
  S1: "datos", P1: "datos",
  S2: "diseno", P2: "diseno", P3: "diseno", P4: "diseno", SD: "diseno",
  P5: "incidente",
  F0: "comunicacion", F1: "comunicacion", F2: "comunicacion",
};

export function cellTipo(cell: Pick<ForgeCellData, "code" | "flujo">): CellTipo {
  const porFlujo = POR_FLUJO[cell.flujo];
  if (porFlujo) return porFlujo;
  if (LABORATORIO.has(cell.code)) return "laboratorio";
  if (PIDE_CODIGO.has(cell.code)) return "codigo";
  // only the X cells are left outside the track table
  return POR_PISTA[cell.code.split("-")[0]!] ?? "codigo";
}
