import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FORGE_CELL_CODES, FORGE_PATHS } from "@/forge/ids";
import type { ForgeCellData, ForgeFlujo, ForgeRouteData } from "@/forge/route-data";
import { CODIGO_CARGABLE, FLUJOS_STUB, rigorProblems, type RigorProblem } from "@/forge/rigor/check";
import { composeRubric, CRITERIOS_POR_TIPO, RUBRICA_MAX_LINEA, RUBRICA_MAX_LINEAS } from "@/forge/rigor/rubric";
import { cellTipo } from "@/forge/rigor/tipo";
import pendientes from "@/forge/rigor/pendientes.json";

// The same bar for the 168 cells (plan.md §1). pendientes.json is what is still below it: it can only shrink. A reason
// that is not listed fails, and so does a listed one that no longer happens (remove it from the list).
const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const cells = FORGE_PATHS.flatMap((p) => (JSON.parse(read(`src/forge/data/routes/${p.slug}.json`)) as ForgeRouteData).cells);
const bankOf = (code: string) => {
  const rel = `content/forge/exercises/${code.toLowerCase()}.md`;
  return existsSync(join(ROOT, rel)) ? read(rel) : null;
};

describe("rigor · las 168 celdas", () => {
  it("pendientes.json está vacío: ninguna celda queda bajo el estándar", () => {
    expect(pendientes).toEqual({});
  });

  it("recorre las 168 celdas del catálogo", () => {
    expect(cells.map((c) => c.code)).toEqual(FORGE_CELL_CODES);
  });

  it("los motivos por celda son exactamente los de pendientes.json", () => {
    const listed = pendientes as Record<string, string[]>;
    const nuevos: string[] = [];
    const resueltos: string[] = [];
    for (const cell of cells) {
      const now: string[] = rigorProblems(cell, bankOf(cell.code));
      const before = listed[cell.code] ?? [];
      for (const m of now) if (!before.includes(m)) nuevos.push(`${cell.code}: ${m}`);
      for (const m of before) if (!now.includes(m)) resueltos.push(`${cell.code}: ${m}`);
    }
    for (const code of Object.keys(listed)) if (!FORGE_CELL_CODES.includes(code)) resueltos.push(`${code}: no es una celda`);
    expect(nuevos, `celdas que bajaron del estándar:\n${nuevos.join("\n")}`).toEqual([]);
    expect(resueltos, `ya no ocurre; quítalo de src/forge/rigor/pendientes.json:\n${resueltos.join("\n")}`).toEqual([]);
  });

  it("FLUJOS_STUB es la lista de pantallas que todavía son un stub", () => {
    const flujos: ForgeFlujo[] = ["mision", "ontologia", "proyecto", "entrevista", "expediente", "gameday", "diagnostico"];
    const stubs = flujos.filter((f) => read(`src/forge/ui/flows/${f}.tsx`).includes("data-forge-stub"));
    expect([...FLUJOS_STUB].sort()).toEqual(stubs.sort());
  });

  it("CODIGO_CARGABLE es el patrón de loaders.ts", () => {
    expect(read("src/forge/loaders.ts")).toContain(`const CODE = /${CODIGO_CARGABLE.source}/;`);
  });
});

// ---------- fixtures ----------
const lista = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p} criterio ${i + 1}.`);
const bullets = (xs: string[]) => xs.map((x) => `- ${x}`).join("\n");
const FUENTE = "https://example.com/";
/** a statement of exactly `largo` characters that lists the source of the fixture cell */
const enunciado = (largo: number) => `${FUENTE} `.padEnd(largo, "a");
const prod = (id: string, statement: string, n: number) =>
  `## ${id}\ntype: production\nid: ${id}\n${statement}\n### Modelo\nModelo.\n### Regla\nRegla.\n### Rúbrica\n${bullets(lista(id, n))}\n`;
const giro = (n: number) => `## Giro\ntype: giro\nid: giro-x\nrol: transferencia\nCambia la restricción.\n### Rúbrica\n${bullets(lista("giro", n))}\n`;
const bank = (o: { mision?: number; defensa?: number; largo?: number; giro?: number; extra?: string; texto?: string } = {}) =>
  `---\nmodule_id: m\ntitle: "t"\nkind: exercises\n---\n${prod("mision-x", o.texto ?? enunciado(o.largo ?? 200), o.mision ?? 5)}${prod("entrega-defensa", "Defiende.", o.defensa ?? 3)}${giro(o.giro ?? 3)}${o.extra ?? ""}`;

const CELL: ForgeCellData = {
  code: "P2-04",
  id: "m",
  title: "t",
  cls: "ruta",
  flujo: "mision",
  compuerta: "mision",
  ficha: { fuentes: [{ clave: "", etiqueta: "f", url: "https://example.com/", tipo: "docs", acceso: "publico" }], mision: "m", defensa: "d" },
  gate: { pregunta: "p", rubrica: ["Para aprobar una misión…", "Escala de rúbrica…", "Producto ≥ 3: algo."] },
  capacidades: ["producto"],
  rastroCapacidades: { producto: "algo" },
  criticas: [{ id: "correctitud", texto: "Correctitud", rastro: "algo" }],
  naturaleza: { valor: "a_mano" },
  alcance: "local",
  etiquetas: [],
};

describe("rigor · cada motivo (fixtures)", () => {
  it("una celda completa no tiene motivos; la producción con «defensa» en el id cuenta como defensa", () => {
    expect(rigorProblems(CELL, bank())).toEqual([]);
  });

  const casos: [RigorProblem, ForgeCellData, string][] = [
    ["mision<5", CELL, bank({ mision: 4 })],
    ["defensa<3", CELL, bank({ defensa: 2 })],
    ["entregable<200", CELL, bank({ largo: 199 })],
    ["remite-fuera", CELL, bank({ texto: `${enunciado(200)} Responde las preguntas del libro.` })],
    ["fuente-fuera-del-entregable", CELL, bank({ texto: "a".repeat(200) })],
    ["criterio-no-observable", CELL, bank({ extra: prod("mision-y", "x", 0).replace("### Rúbrica\n", "### Rúbrica\n- Entiende el problema.") })],
    ["sin-critica", { ...CELL, criticas: [] }, bank()],
    ["sin-capacidad", { ...CELL, capacidades: [] }, bank()],
    ["sin-capacidad", { ...CELL, rastroCapacidades: {} }, bank()],
    ["sin-fuente", { ...CELL, ficha: { ...CELL.ficha, fuentes: [] } }, bank()],
    ["giro<3", CELL, bank({ giro: 2 })],
    ["codigo-cargador", { ...CELL, code: "X1", cls: "reto" }, bank()],
  ];
  it.each(casos)("%s", (motivo, cell, md) => {
    expect(rigorProblems(cell, md)).toEqual([motivo]);
  });

  it("sin-banco y banco-invalido", () => {
    expect(rigorProblems(CELL, null)).toContain("sin-banco");
    expect(rigorProblems(CELL, "no es un banco")).toContain("banco-invalido");
  });

  it("ningún flujo se reporta como stub, y X01 y D1 se cargan", () => {
    expect(rigorProblems({ ...CELL, flujo: "proyecto" }, bank())).toEqual([]);
    for (const code of ["X01", "D1"]) expect(rigorProblems({ ...CELL, code, cls: "reto" }, bank())).toEqual([]);
  });

  it("rubrica-no-cabe: un criterio que no cabe en una línea no se recorta, se reporta", () => {
    const largo = `## Extra\ntype: production\nid: mision-larga\nx\n### Modelo\nm\n### Regla\nr\n### Rúbrica\n- ${"z".repeat(401)}\n`;
    expect(rigorProblems(CELL, bank({ extra: largo }))).toEqual(["rubrica-no-cabe"]);
  });
});

describe("rigor · composeRubric", () => {
  const parts = { mision: lista("mision", 40), defensa: lista("defensa", 10), giro: lista("giro", 5) };

  it("agrupa criterios enteros en líneas etiquetadas de ≤400, sin las líneas genéricas", () => {
    const r = composeRubric(CELL, parts);
    expect(r.descartados).toEqual([]);
    expect(r.lineas.length).toBeLessThanOrEqual(RUBRICA_MAX_LINEAS);
    expect(r.lineas.every((l) => l.length <= RUBRICA_MAX_LINEA)).toBe(true);
    expect(r.lineas[0]).toBe("Producto ≥ 3: algo.");
    expect(r.lineas.join("\n")).not.toMatch(/Para aprobar|Escala/);
    const piezas = r.lineas.slice(1).flatMap((l) => l.replace(/^[^:]+: /, "").split(" · "));
    expect(piezas, "composeRubric partió o perdió un criterio").toEqual([...CRITERIOS_POR_TIPO.diseno, ...parts.mision, ...parts.defensa, ...parts.giro]);
  });

  it("lo que pasa de 12 líneas sale entero en descartados", () => {
    const mision = Array.from({ length: 14 }, (_, i) => `${i} ${"y".repeat(380)}`);
    const r = composeRubric(CELL, { mision, defensa: [] });
    expect(r.lineas).toHaveLength(RUBRICA_MAX_LINEAS);
    // gate + exigencia + 10 of the mission fit
    expect(r.descartados).toEqual(mision.slice(10));
  });

  it("una línea de compuerta de más de 400 se parte en frases", () => {
    const frases = [`${"a".repeat(250)}.`, `${"b".repeat(250)}.`];
    const r = composeRubric({ ...CELL, gate: { pregunta: "p", rubrica: [frases.join(" ")] } }, { mision: [], defensa: [] });
    expect(r.lineas.slice(0, 2)).toEqual(frases);
    expect(r.descartados).toEqual([]);
  });

  it("el tipo sale del flujo, la lista de código y la pista", () => {
    const tipo = (code: string, flujo: ForgeFlujo = "mision") => cellTipo({ code, flujo });
    expect([tipo("SD-02", "expediente"), tipo("F1-07", "gameday"), tipo("F2-01", "proyecto"), tipo("F1-02", "entrevista"), tipo("D1", "diagnostico")]).toEqual(["diseno", "incidente", "proyecto", "comunicacion", "diagnostico"]);
    expect([tipo("SW3-01"), tipo("SW3-04"), tipo("SW4-07"), tipo("A1-01"), tipo("X05")]).toEqual(["laboratorio", "codigo", "laboratorio", "codigo", "codigo"]);
    expect([tipo("S1-01"), tipo("P1-06", "ontologia"), tipo("P2-04"), tipo("P5-01"), tipo("F1-01")]).toEqual(["datos", "datos", "diseno", "incidente", "comunicacion"]);
  });
});
