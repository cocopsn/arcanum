import type { ArcanumEvent } from "@/core/event";
import type { ReadModel } from "@/core/read-model";
import { FORGE_SPINE } from "@/lib/spines-forge";
import { forgeCodeForCellId } from "@/forge/ids";
import { loadForgeBankItems, loadForgeBankRubrics, loadForgeRoute } from "@/forge/loaders";
import { criterioCritico, CAPACIDAD, forgeCellProgress } from "@/forge/model/cell-progress";
import { buildForgeWork, readDraft, readOntologyDraft } from "@/forge/model/cell-work";
import type { TutorWork } from "@/lib/tutor";

// What the tutor of a Forge cell receives besides the generic context: the mission, how it is judged and every piece
// of the learner's work in the cell, the unsent draft included. Loaded lazily by TutorSheet.
export async function forgeTutorExtra(
  moduleId: string,
  readModel: ReadModel,
  events: ArcanumEvent[],
): Promise<{ trabajo: TutorWork; dominada: boolean; falta: string } | null> {
  const code = forgeCodeForCellId(moduleId);
  const slug = FORGE_SPINE.cells.find((c) => c.id === moduleId)?.pathSlug ?? FORGE_SPINE.paths[0]!.slug;
  const cell = (await loadForgeRoute(slug))?.cells.find((c) => c.code === code);
  if (!code || !cell) return null;
  const bank = await loadForgeBankItems(code);
  const rubrics = await loadForgeBankRubrics(code);
  const items = (bank?.items ?? []).filter((i) => !bank!.pendientes.includes(i.itemId));
  const progress = forgeCellProgress(readModel, events, cell, { tieneGiro: items.some((i) => i.type === "giro") });
  const work = buildForgeWork(events, moduleId, items, readDraft(moduleId), readOntologyDraft(moduleId, items));
  return {
    trabajo: {
      ...work,
      mision: [cell.ficha.mision, rubrics?.enunciado ? `Entregable:\n${rubrics.enunciado}` : ""].filter(Boolean).join("\n\n"),
      defensa: cell.ficha.defensa,
      criterios: [
        ...cell.capacidades.map((c) => `${CAPACIDAD[c] ?? c} (al menos 3 de 4): ${cell.rastroCapacidades[c] ?? ""}`),
        ...cell.criticas.map((k) => `Condición obligatoria · ${criterioCritico(cell, k.id)}`),
        ...(rubrics?.mision ?? []),
        ...(rubrics?.defensa ?? []),
      ],
    },
    dominada: progress.paso === "dominada",
    falta: progress.falta.join(" · "),
  };
}
