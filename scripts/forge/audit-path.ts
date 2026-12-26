// Audit of ALL Engineering Forge cells. Run with `node scripts/forge/audit-path.mjs [--out <dir>]`.
// Mechanical facts come from the route data, the banks (app parser), the seed edges and the flow sources.
// Three answers need reading the text and are EDITORIAL tables below (reviewed cell by cell on 2026-12-26):
// which missions ask for code, which deliverables are ambiguous, and which giros assume another task.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { explainExercisesMd } from "@/lib/exercises-md";
import { FORGE_CELL_CODES, FORGE_PATHS, forgeCellId, forgeCodeForCellId } from "@/forge/ids";
import { FORGE_SEED_EVENTS } from "@/forge/seed";
import type { ForgeCellData, ForgeRouteData } from "@/forge/route-data";

const ROOT = process.cwd();
const argv: string[] = JSON.parse(process.env.FORGE_AUDIT_ARGS ?? "[]");
const outArg = argv.indexOf("--out");
const OUT = path.resolve(ROOT, outArg >= 0 ? argv[outArg + 1]! : ".forge-audit");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

// ---------- editorial tables ----------
const range = (p: string, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `${p}${String(a + i).padStart(2, "0")}`);
/** The mission asks to write or run code. Everything not listed asks for text, a design or a live activity. */
const PIDE_CODIGO = new Set<string>([
  ...range("A1-", 1, 8), ...range("A2-", 1, 8),
  "F0-02", "F0-03", "F0-04", "F0-05", "F0-06", "F0-08", ...range("F2-", 1, 6),
  "S1-02", "S1-03", "S1-04", "S1-05", "S1-07", "S2-02", "S2-05", "S2-06",
  ...range("SW1-", 1, 7), ...range("SW2-", 1, 7), ...range("SW3-", 1, 7), ...range("SW4-", 1, 7),
  "P1-01", "P1-02", "P1-03", "P1-04", "P1-05", "P1-07", "P1-08", "P2-05", "P2-06",
  "P3-02", "P3-03", "P3-04", "P3-05", "P3-06", "P4-02", "P4-03", "P4-04", "P4-05", "P4-06", "P4-07", "P5-04",
  ...range("X", 1, 20), "X23", "X24", "D1", "D3", "D4",
]);
/** The learner cannot tell what to hand in from what the delivery screen shows. */
const AMBIGUO: Record<string, string> = {
  "F0-02": "La misión remite al bug «de este banco»; la pantalla de entrega no lo muestra.",
  "A2-01": "Pide un «set mixto inédito» que no entrega.",
  "A2-02": "Pide «dos problemas independientes» sin enunciarlos.",
  "A2-03": "Pide problemas de grafos sin enunciado.",
  "A2-05": "La DSL «que se te entrega al iniciar» no está en la misión.",
  "A2-06": "Los tres bugs sembrados no están en la pantalla de entrega.",
  "A2-07": "Requiere un observador en vivo y no da el problema.",
  "A2-08": "Pide una sesión completa sin enunciados; la defensa exige tres sets.",
  "F1-02": "Pide simular 20 minutos con un operador; no hay guion ni operador.",
  "F1-05": "La «documentación nueva» no se entrega.",
  "F1-06": "Pide grabar video (5 y 15 minutos); la app sólo recibe texto.",
  "F1-07": "Pide comunicar un incidente que la misión no describe.",
  "F2-05": "El caso ajeno a salud e industria no se entrega; la entrega es de dos días.",
  "F2-06": "Depende de que otra persona rompa tu proyecto.",
  "F2-07": "Sesión de varias estaciones sin material ni forma de entrega.",
  "F2-08": "Proyecto desconocido y repetición semanas después.",
  "P3-05": "Pide comprobar contra una instancia; no dice qué entregar si no la hay.",
  "P3-08": "Pide una demo a un usuario real.",
  "P5-02": "«Explora un flujo»: no nombra un entregable.",
  ...Object.fromEntries(["SW3-01", "SW3-02", "SW3-03"].map((c) => [c, "Laboratorio externo (CS144); no dice qué pegar como evidencia."])),
  ...Object.fromEntries(range("SW4-", 1, 7).map((c) => [c, "Laboratorio externo (CMU o MIT); no dice qué pegar como evidencia."])),
};
/** The giro asks about a concrete case or artefact that the mission never asked for. */
const GIRO_OTRA_TAREA: Record<string, string> = {
  "A2-01": "Habla del enunciado de «paquetes y camiones».",
  "A2-02": "Habla de una ventana deslizante concreta que la misión no pide.",
  "A2-04": "Habla de «el reporte de estado vigente».",
  "A2-07": "Habla de unir intervalos, problema que la misión no da.",
  "A2-08": "Habla de un problema de código concreto (los k más frecuentes).",
  "F1-02": "Pide rehacer una «propuesta de vertical»; la misión pide una entrevista.",
  "F1-04": "Habla de un jefe de almacén y sus candidatas, que la misión no presenta.",
  "F1-07": "Habla de cargos dobles y reintentos, incidente que la misión no presenta.",
};
const CASOS: [string, RegExp][] = [
  ["clínica", /cl[ií]nica|hospital|consultorio|paciente|recepci[oó]n|m[eé]dic[oa]|coordinadora/i],
  ["planta o mantenimiento", /\bplanta\b|autoclave|mantenimiento/i],
  ["almacén, taller o flota", /almac[eé]n|taller|autob[uú]s|cami[oó]n/i],
];

// ---------- facts from the repo ----------
const routes = FORGE_PATHS.map((p) => JSON.parse(read(`src/forge/data/routes/${p.slug}.json`)) as ForgeRouteData);
const prereqs = new Map<string, string[]>();
const children = new Map<string, string[]>();
for (const e of FORGE_SEED_EVENTS) {
  if (e.type !== "roadmap.edge.upserted") continue;
  const { from, to } = e.payload as { from: string; to: string };
  const f = forgeCodeForCellId(from)!;
  const t = forgeCodeForCellId(to)!;
  prereqs.set(t, [...(prereqs.get(t) ?? []), f]);
  children.set(f, [...(children.get(f) ?? []), t]);
}
const walk = (start: string, map: Map<string, string[]>) => {
  const seen: string[] = [];
  const stack = [...(map.get(start) ?? [])];
  while (stack.length) {
    const c = stack.shift()!;
    if (seen.includes(c)) continue;
    seen.push(c);
    stack.push(...(map.get(c) ?? []));
  }
  return seen;
};
const FLUJOS = ["mision", "ontologia", "proyecto", "entrevista", "expediente", "gameday", "diagnostico"] as const;
const stubFlows = new Set<string>(FLUJOS.filter((f) => read(`src/forge/ui/flows/${f}.tsx`).includes("data-forge-stub")));

interface Item { id: string; kind: string; itemId: string; rubric: string[]; text: string }
function bankOf(code: string): Item[] | null {
  const rel = `content/forge/exercises/${code.toLowerCase()}.md`;
  if (!existsSync(path.join(ROOT, rel))) return null;
  const r = explainExercisesMd(read(rel));
  if (!r.ok) throw new Error(`${rel}: ${r.error}`);
  return r.bank.exercises.map((e: any) => ({
    id: e.id,
    kind: e.kind === "forge" ? e.type : e.kind,
    itemId: e.itemId ?? "",
    rubric: e.rubric ?? e.data?.rubrica ?? [],
    text: e.statement ?? "",
  }));
}

function audit(route: ForgeRouteData, cell: ForgeCellData) {
  const code = cell.code;
  const bank = bankOf(code);
  const items = bank ?? [];
  const prods = items.filter((i) => i.kind === "production");
  // same prefix rule as the evaluator branch (loadForgeBankRubrics): only mision* and defensa* reach the judge
  const mision = prods.filter((i) => i.itemId.startsWith("mision")).flatMap((i) => i.rubric);
  const defensa = prods.filter((i) => i.itemId.startsWith("defensa")).flatMap((i) => i.rubric);
  const otras = prods.filter((i) => !/^(mision|defensa)/.test(i.itemId));
  const defensaSinPrefijo = otras.filter((i) => /defensa/i.test(i.itemId)).map((i) => i.itemId);
  const giro = items.find((i) => i.kind === "giro");
  const pred = items.find((i) => i.kind === "prediccion");
  const ejercicios: Record<string, number> = {};
  for (const i of items) ejercicios[i.kind] = (ejercicios[i.kind] ?? 0) + 1;
  // code items come one per language: count distinct exercises
  if (ejercicios.code) ejercicios.code = new Set(items.filter((i) => i.kind === "code").map((i) => i.id.replace(/:(js|python)$/, ""))).size;

  const nivel = mision.length >= 5 && defensa.length ? "completo" : mision.length || defensa.length ? "parcial" : prods.length ? "solo-otra-tarea" : giro ? "solo-giro" : "ninguno";

  const mine = `${cell.ficha.mision} ${cell.ficha.defensa}`;
  const casoAjeno = (t?: string) => (t ? CASOS.filter(([, re]) => re.test(t) && !re.test(mine)).map(([n]) => n) : []);
  const giroCaso = casoAjeno(giro?.text);
  const predCaso = casoAjeno(pred?.text);
  const coherencia = !giro ? "sin-giro" : GIRO_OTRA_TAREA[code] ? "otra-tarea" : giroCaso.length || predCaso.length ? "caso-no-presentado" : "coherente";

  const entregable = AMBIGUO[code] ? "ambiguo" : mision.length || cell.d ? "detallado-en-banco" : "solo-una-linea";

  const pideCodigo = PIDE_CODIGO.has(code);
  const hayCodigo = !!ejercicios.code;
  const encaje = !bank ? "sin-banco" : pideCodigo === hayCodigo ? "encaja" : hayCodigo ? "codigo-en-celda-sin-codigo" : "pide-codigo-sin-ejercicio";

  const motivosNoDominable: string[] = [];
  if (cell.compuerta === null) motivosNoDominable.push("diagnostico");
  if (stubFlows.has(cell.flujo)) motivosNoDominable.push("flujo-sin-construir");
  if (!bank) motivosNoDominable.push("sin-banco");
  if (cell.flujo === "ontologia" && !ejercicios.ontologia) motivosNoDominable.push("sin-item-de-ontologia");

  return {
    code,
    title: cell.title,
    ruta: route.slug,
    familia: route.family,
    flujo: cell.flujo,
    compuerta: cell.compuerta,
    mision: cell.ficha.mision,
    defensa: cell.ficha.defensa,
    capacidades: cell.capacidades,
    condicionesCriticas: cell.criticas.map((c) => c.texto),
    rubricaCompuerta: cell.gate?.rubrica ?? [],
    banco: bank
      ? {
          producciones: prods.map((p) => ({ id: p.itemId, criterios: p.rubric })),
          criteriosMision: mision,
          criteriosDefensa: defensa,
          defensaSinPrefijo,
          giro: giro ? { texto: giro.text, criterios: giro.rubric } : null,
          prediccion: pred ? pred.text : null,
          ejercicios,
        }
      : null,
    libro: existsSync(path.join(ROOT, `content/forge/books/${code.toLowerCase()}.md`)),
    fuentes: cell.ficha.fuentes.map((f) => ({ etiqueta: f.etiqueta, url: f.url, acceso: f.acceso })),
    prerrequisitos: prereqs.get(code) ?? [],
    respuestas: {
      entregable,
      entregableNota: AMBIGUO[code] ?? null,
      criterios: nivel,
      criteriosPropios: mision.length + defensa.length,
      coherencia,
      coherenciaNota: GIRO_OTRA_TAREA[code] ?? ([...new Set([...predCaso, ...giroCaso])].join(", ") || null),
      pideCodigo,
      encajeEjercicios: encaje,
      dominable: motivosNoDominable.length === 0,
      motivosNoDominable,
      descendientes: walk(code, children),
      bloqueadaPor: [] as string[],
    },
  };
}

const cells = routes.flatMap((r) => r.cells.map((c) => audit(r, c)));
if (cells.length !== FORGE_CELL_CODES.length || cells.some((c, i) => forgeCellId(c.code) !== forgeCellId(FORGE_CELL_CODES[i]!))) {
  throw new Error(`se auditaron ${cells.length} celdas; el catálogo tiene ${FORGE_CELL_CODES.length}`);
}
const byCode = new Map(cells.map((c) => [c.code, c]));
for (const c of cells) c.respuestas.bloqueadaPor = walk(c.code, prereqs).filter((a) => !byCode.get(a)!.respuestas.dominable);

// ---------- counts ----------
type C = (typeof cells)[number];
const count = (f: (c: C) => boolean) => cells.filter(f).length;
const tally = (f: (c: C) => string) => cells.reduce<Record<string, number>>((m, c) => ((m[f(c)] = (m[f(c)] ?? 0) + 1), m), {});
const codes = (f: (c: C) => boolean) => cells.filter(f).map((c) => c.code);
const sinCriterio = (c: C) => c.respuestas.criteriosPropios === 0;
const sellada = (c: C) => c.respuestas.bloqueadaPor.length > 0;
const conStubArriba = (c: C) => c.respuestas.bloqueadaPor.some((a) => byCode.get(a)!.respuestas.motivosNoDominable.includes("flujo-sin-construir"));
const resumen = {
  celdas: cells.length,
  porFlujo: tally((c) => c.flujo),
  flujosSinConstruir: [...stubFlows],
  criterios: tally((c) => c.respuestas.criterios),
  sinCriterioPropio: count(sinCriterio),
  sinBanco: count((c) => !c.banco),
  entregable: tally((c) => c.respuestas.entregable),
  coherencia: tally((c) => c.respuestas.coherencia),
  encajeEjercicios: tally((c) => c.respuestas.encajeEjercicios),
  noDominables: count((c) => !c.respuestas.dominable),
  noDominablesPorMotivo: {
    diagnostico: count((c) => c.respuestas.motivosNoDominable.includes("diagnostico")),
    flujoSinConstruir: count((c) => c.respuestas.motivosNoDominable.includes("flujo-sin-construir")),
    sinBanco: count((c) => c.respuestas.motivosNoDominable.includes("sin-banco")),
  },
  selladasParaSiempre: count(sellada),
  selladasPorStub: count(conStubArriba),
  dominablesYAlcanzables: count((c) => c.respuestas.dominable && !sellada(c)),
  sinFuentes: count((c) => c.fuentes.length === 0),
  sinLibro: count((c) => !c.libro),
};
const sha = execFileSync("git", ["rev-parse", "--short", "HEAD~0"], { cwd: ROOT, encoding: "utf8" }).trim();
mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "audit.json"), JSON.stringify({ v: 1, commit: sha, resumen, celdas: cells }, null, 1) + "\n");

// ---------- report ----------
const table = (head: string[], rows: (string | number)[][]) =>
  [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
const list = (xs: string[]) => (xs.length ? xs.join(", ") : "ninguna");
const perTrack = routes.map((r) => {
  const cs = cells.filter((c) => c.ruta === r.slug);
  const n = (f: (c: C) => boolean) => cs.filter(f).length;
  return [r.code, r.family, cs.length, n(sinCriterio), n((c) => c.respuestas.entregable === "ambiguo"), n((c) => ["otra-tarea", "caso-no-presentado"].includes(c.respuestas.coherencia)), n((c) => !c.respuestas.dominable), n(sellada), n((c) => c.respuestas.dominable && !sellada(c))];
});
const blockers = cells.filter((c) => !c.respuestas.dominable && c.respuestas.descendientes.length);
const MOTIVO: Record<string, string> = { diagnostico: "diagnóstico", "flujo-sin-construir": "flujo sin construir", "sin-banco": "sin banco" };
const NIVEL: Record<string, string> = { completo: "completo", parcial: "parcial", "solo-otra-tarea": "otra tarea", "solo-giro": "sólo giro", ninguno: "ninguno" };
const ENT: Record<string, string> = { "detallado-en-banco": "detallado", "solo-una-linea": "una línea", ambiguo: "ambiguo" };
const COH: Record<string, string> = { coherente: "sí", "caso-no-presentado": "caso no presentado", "otra-tarea": "otra tarea", "sin-giro": "sin giro" };
const ENC: Record<string, string> = { encaja: "sí", "codigo-en-celda-sin-codigo": "código de más", "pide-codigo-sin-ejercicio": "falta código", "sin-banco": "sin banco" };
const matrix = routes
  .map((r) => {
    const rows = cells
      .filter((c) => c.ruta === r.slug)
      .map((c) => {
        const x = c.respuestas;
        return [c.code, c.flujo, ENT[x.entregable]!, `${NIVEL[x.criterios]} (${x.criteriosPropios})`, COH[x.coherencia]!, ENC[x.encajeEjercicios]!,
          x.dominable ? "sí" : `no: ${x.motivosNoDominable.map((m) => MOTIVO[m] ?? m).join(", ")}`, x.bloqueadaPor.length ? x.bloqueadaPor.join(" ") : "-", x.descendientes.length];
      });
    return `### ${r.name}\n\n${table(["celda", "flujo", "entregable", "criterios propios", "giro coherente", "ejercicios", "se puede dominar", "sellada para siempre por", "celdas detrás"], rows)}`;
  })
  .join("\n\n");

const f002 = byCode.get("F0-02")!;
const best = byCode.get("F0-01")!;
const s = resumen;
const md = `# Engineering Forge: auditoría de las ${s.celdas} celdas (ANTES), borrador

Engineering Forge es un mundo de estudio de Arcanum. No afiliado a Palantir Technologies Inc.

Código auditado: commit \`${sha}\`, sin los cambios de la rama \`forge-eval-2026-12-26\`. Se regenera con \`node scripts/forge/audit-path.mjs --out <carpeta>\`. La matriz completa, con textos y criterios, está en \`audit.json\`.

## Cifras

- ${s.noDominables} celdas no se pueden dominar: ${s.noDominablesPorMotivo.flujoSinConstruir} con flujo sin construir (incluye ${s.noDominablesPorMotivo.diagnostico} diagnósticos, que además no tienen compuerta) y ${s.noDominablesPorMotivo.sinBanco} sin banco. ${s.noDominablesPorMotivo.flujoSinConstruir + s.noDominablesPorMotivo.sinBanco - s.noDominables} tienen los dos motivos.
- ${s.selladasParaSiempre} celdas quedan selladas para siempre porque tienen detrás una que no se puede dominar; ${s.selladasPorStub} de ellas por un flujo sin construir.
- ${s.dominablesYAlcanzables} celdas se pueden dominar y se pueden alcanzar.
- ${s.sinCriterioPropio} celdas no tienen ningún criterio propio de su misión o defensa. Sólo ${s.criterios.completo ?? 0} tienen el nivel de F0-01 (${best.respuestas.criteriosPropios} criterios entre misión y defensa).
- En el código auditado, ningún criterio del banco llega al evaluador: recibe la rúbrica de la ficha, que repite el título y la misión.
- Entregable: ${s.entregable["detallado-en-banco"] ?? 0} detallados en el banco, ${s.entregable["solo-una-linea"] ?? 0} con una sola línea, ${s.entregable.ambiguo ?? 0} ambiguos.
- Giro: ${s.coherencia.coherente ?? 0} coherentes, ${s.coherencia["caso-no-presentado"] ?? 0} con un caso que la misión no presenta, ${s.coherencia["otra-tarea"] ?? 0} sobre otra tarea, ${s.coherencia["sin-giro"] ?? 0} sin giro.
- Ejercicios: ${s.encajeEjercicios.encaja ?? 0} encajan, ${s.encajeEjercicios["codigo-en-celda-sin-codigo"] ?? 0} ponen código en celdas que no lo piden, ${s.encajeEjercicios["pide-codigo-sin-ejercicio"] ?? 0} piden código y no traen ejercicio, ${s.encajeEjercicios["sin-banco"] ?? 0} no tienen banco. Aparte, el panel genérico ofrece «práctica infinita» de JS y Python en todas las celdas.

### Por tipo de flujo

${table(["flujo", "celdas", "construido"], Object.entries(s.porFlujo).map(([f, n]) => [f, n, stubFlows.has(f) ? "no" : "sí"]))}

### Por pista

${table(["pista", "familia", "celdas", "sin criterio propio", "entregable ambiguo", "giro incoherente", "no dominables", "selladas para siempre", "dominables y alcanzables"], perTrack)}

## F0-02 «Diagnóstico sin asistentes»

F0-02 usa el flujo \`${f002.flujo}\`, no el flujo \`diagnostico\`. Se puede dominar. Está sellada porque F0-01 no tiene un veredicto aprobado. Detrás de F0-02 están ${list(f002.respuestas.descendientes)}. Su problema propio: ${f002.respuestas.entregableNota}

Los flujos \`diagnostico\` son D1 a D8, que no tienen aristas y no bloquean a ninguna celda.

## Qué bloquea qué

${table(["celda que no se puede dominar", "motivo", "celdas que sella"], blockers.map((c) => [c.code, c.respuestas.motivosNoDominable.map((m) => MOTIVO[m]).join(", "), list(c.respuestas.descendientes)]))}

## Huecos, por prioridad

1. **Celdas con flujo de misión y sin banco** (${list(codes((c) => !c.banco && c.flujo === "mision"))}). Sin archivo en \`content/forge/exercises\` la app no encuentra el banco y no ofrece «Pedir veredicto». P5-01 sella P5-02 a P5-08. La rama del evaluador conserva esta condición. Se corrige escribiendo los bancos.
2. **Flujos sin construir** (${list([...stubFlows])}): ${list(codes((c) => stubFlows.has(c.flujo)))}. F1-02 sella de F1-03 a F1-08 y F2-01 sella de F2-02 a F2-08.
3. **Sin criterios propios**: ${s.sinCriterioPropio} celdas. Cada una necesita una producción \`mision-*\` y otra \`defensa-*\` con criterios observables, al nivel de F0-01.
4. **Criterios que ya existen y se perderían**: la rama del evaluador sólo toma producciones cuyo id empieza con \`mision\` o \`defensa\`. Hay ${count((c) => !!c.banco?.defensaSinPrefijo.length)} celdas con una producción de defensa con otro prefijo: ${list(codes((c) => !!c.banco?.defensaSinPrefijo.length))}.
5. **Práctica que quedaría oculta** con la rama del evaluador: en celdas sin ejercicios de código, las preguntas de opción, las trazas y las producciones dejan de tener entrada en la ficha, incluido el enunciado detallado de la misión (${count((c) => !!c.banco && !c.banco.ejercicios.code && !!(c.banco.ejercicios.choice || c.banco.ejercicios.production))} celdas). Conviene verificarlo contra la versión final de esa rama.
6. **Entregable ambiguo** (${s.entregable.ambiguo ?? 0}):
${cells.filter((c) => c.respuestas.entregable === "ambiguo").map((c) => `   - ${c.code}: ${c.respuestas.entregableNota}`).join("\n")}
7. **Giro sobre otra tarea**:
${cells.filter((c) => c.respuestas.coherencia === "otra-tarea").map((c) => `   - ${c.code}: ${c.respuestas.coherenciaNota}`).join("\n")}
8. **Giro o predicción con un caso que la misión no presenta** (${s.coherencia["caso-no-presentado"] ?? 0}): ${list(codes((c) => c.respuestas.coherencia === "caso-no-presentado"))}.
9. **Código en celdas que no lo piden**: ${list(codes((c) => c.respuestas.encajeEjercicios === "codigo-en-celda-sin-codigo"))}. **Piden código y no traen ejercicio**: ${list(codes((c) => c.respuestas.encajeEjercicios === "pide-codigo-sin-ejercicio"))}.

Además, ${s.sinLibro} celdas no tienen libro y ${s.sinFuentes} no listan ninguna fuente en su ficha.

## Cómo se midió y qué no cubre

- Automático sobre las ${s.celdas} celdas: flujo, compuerta, banco (con el lector de la app), criterios, aristas de la semilla, flujos sin construir (por su código) y el caso del giro (palabras de clínica, planta o almacén que no están en la misión ni en la defensa).
- A criterio, leyendo el texto: qué misiones piden código, qué entregables son ambiguos y qué giros tratan otra tarea. Las tres listas están al inicio de \`scripts/forge/audit-path.ts\` para corregirlas.
- La búsqueda de palabras puede marcar de más: varias rutas usan la clínica como caso continuo en sus libros.
- No se evaluó la calidad de los libros, de las fuentes ni de las respuestas modelo, y no se llamó a ningún modelo de IA.
- «Sin banco» se comprobó además en ejecución: \`ensureForgeBank\` responde «desconocido» para P5-01 y X01.

## Matriz por pista

«Criterios propios» cuenta los de las producciones de misión y defensa del banco. «Sellada para siempre por» lista las celdas anteriores que no se pueden dominar.

${matrix}
`;
writeFileSync(path.join(OUT, "auditoria-path.md"), md);
console.log(JSON.stringify(resumen, null, 1));
console.log(`escrito en ${OUT}`);
