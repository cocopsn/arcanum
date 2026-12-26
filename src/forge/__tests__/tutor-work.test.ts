import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeEvent, type Json } from "@/core/event";
import { project } from "@/core/projector";
import type { ForgeBankItem } from "@/forge/bank/registry";
import route from "@/forge/data/routes/p2.json";
import { ontologyDraftKey } from "@/forge/model/cell-work";
import { parseExercisesMd } from "@/lib/exercises-md";

const cell = route.cells[0]!;
const items = (parseExercisesMd(readFileSync("content/forge/exercises/p2-01.md", "utf8"))?.exercises ?? []).filter((e): e is ForgeBankItem => e.kind === "forge");
vi.mock("@/forge/loaders", () => ({
  loadForgeRoute: async () => route,
  loadForgeBankItems: async () => ({ items, pendientes: [] }),
  loadForgeBankRubrics: async () => null,
}));

import { forgeTutorExtra } from "@/forge/tutor-work";

describe("forgeTutorExtra · ontology cell (P2-01)", () => {
  afterEach(() => localStorage.clear());

  it("hands the tutor the unsent model of the editor", async () => {
    const item = items.find((i) => i.type === "ontologia")!;
    const borrador = { objetos: [{ id: "o1", nombre: "MARCA-MODELO", llave: "id", justifica: [], propiedades: [] }], links: [], acciones: [], interfaces: [] };
    localStorage.setItem(ontologyDraftKey(cell.id, item.itemId), JSON.stringify(borrador));
    const events = [makeEvent("module.upserted", { title: cell.code, prereqs: [], kind: "mission" } as Json, { ts: 1, deviceId: "d", goalId: "g", moduleId: cell.id })];
    const extra = await forgeTutorExtra(cell.id, project(events), events);
    expect(extra?.trabajo.borradorSinEnviar?.modelo, "el tutor no recibe el modelo sin entregar").toContain("MARCA-MODELO");
  });
});
