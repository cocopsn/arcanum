// The standard every Forge cell must meet (plan.md §1). Pure: it receives the route data and the bank's text and
// returns short reasons. src/forge/__tests__/rigor.test.ts runs it over the 168 cells.
import type { ForgeCellData } from "@/forge/route-data";
import { parseExercisesMd } from "@/lib/exercises-md";
import type { Exercise } from "@/lib/exercise";
import { composeRubric, type RubricParts } from "./rubric";

export type RigorProblem =
  | "sin-banco"
  | "banco-invalido"
  | "mision<5"
  | "defensa<3"
  | "entregable<200"
  | "remite-fuera"
  | "fuente-fuera-del-entregable"
  | "criterio-no-observable"
  | "sin-critica"
  | "sin-capacidad"
  | "sin-fuente"
  | "giro<3"
  | "rubrica-no-cabe"
  | "flujo-stub"
  | "codigo-cargador";

/** Flows whose screen is still a stub. rigor.test.ts checks this against src/forge/ui/flows/*.tsx. */
export const FLUJOS_STUB: ReadonlySet<ForgeCellData["flujo"]> = new Set();
/** The codes loaders.ts can load (its `CODE`, which rigor.test.ts compares): X01 and D1 have no hyphen. */
export const CODIGO_CARGABLE = /^([A-Z][A-Z0-9]{0,3}-\d{2}|X\d{2}|D[1-8])$/;

/** The statement sends the learner to something it does not present. */
const REMITE_FUERA = /\b(del|el|este) libro\b|\beste banco\b/i;
/** A criterion about what happens inside the learner's head cannot be judged on a text. */
const NO_OBSERVABLE = /^(entiende|comprende|sabe|conoce|domina|aprende|reflexiona)(?![a-záéíóúñ])/i;

const FLUJOS_CON_ITEM = new Set<string>(["expediente", "entrevista", "gameday"]);

export interface BankParts extends Required<RubricParts> {
  /** the longest `mision*` statement: the statement IS the deliverable */
  enunciado: string;
  entregable: number;
}

/** What the bank of a cell contributes to the judge. A production whose id says `defensa` is a defence. */
export function bankParts(cell: Pick<ForgeCellData, "flujo">, exercises: readonly Exercise[]): BankParts {
  const out = { mision: [] as string[], defensa: [] as string[], flujo: [] as string[], giro: [] as string[], enunciado: "", entregable: 0 };
  for (const e of exercises) {
    if (e.kind === "production") {
      const id = e.itemId ?? "";
      if (id.includes("defensa")) out.defensa.push(...e.rubric);
      else if (id.startsWith("mision")) {
        out.mision.push(...e.rubric);
        if (e.statement.length > out.entregable) {
          out.enunciado = e.statement;
          out.entregable = e.statement.length;
        }
      }
    } else if (e.kind === "forge") {
      if (e.type === "giro") out.giro.push(...e.data.rubrica);
      else if (e.type === cell.flujo && FLUJOS_CON_ITEM.has(e.type)) out.flujo.push(...(e.data as { rubrica: string[] }).rubrica);
    }
  }
  return out;
}

/** Why the cell is below the standard; empty when it meets it. `bankMd` is null when the cell has no bank file. */
export function rigorProblems(cell: ForgeCellData, bankMd: string | null): RigorProblem[] {
  const bank = bankMd === null ? null : parseExercisesMd(bankMd);
  const parts = bankParts(cell, bank?.exercises ?? []);
  const ruta = cell.cls === "ruta";
  const out: RigorProblem[] = [];
  if (bankMd === null) out.push("sin-banco");
  else if (!bank) out.push("banco-invalido");
  if (parts.mision.length < 5) out.push("mision<5");
  if (parts.defensa.length < 3) out.push("defensa<3");
  if (parts.entregable < 200) out.push("entregable<200");
  if (REMITE_FUERA.test(parts.enunciado)) out.push("remite-fuera");
  if (ruta && parts.enunciado && cell.ficha.fuentes.some((f) => !parts.enunciado.includes(f.url))) out.push("fuente-fuera-del-entregable");
  if ([...parts.mision, ...parts.defensa].some((r) => NO_OBSERVABLE.test(r.trim()))) out.push("criterio-no-observable");
  if (cell.criticas.length === 0) out.push("sin-critica");
  if (cell.capacidades.length === 0 || cell.capacidades.some((c) => !cell.rastroCapacidades[c])) out.push("sin-capacidad");
  if (ruta && cell.ficha.fuentes.length === 0) out.push("sin-fuente");
  if (ruta && parts.giro.length < 3) out.push("giro<3");
  if (composeRubric(cell, parts).descartados.length) out.push("rubrica-no-cabe");
  if (FLUJOS_STUB.has(cell.flujo)) out.push("flujo-stub");
  if (!CODIGO_CARGABLE.test(cell.code)) out.push("codigo-cargador");
  return out;
}
