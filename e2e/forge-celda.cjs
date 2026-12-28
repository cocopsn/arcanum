// E2E of the Forge cell flow in a real browser, with a FAKE Supabase intercepted in the page: nothing touches
// production. `ai-router` is answered by the REAL Edge Function of this repo running in Node (fake Deno), so the
// prompts checked here are the ones the Edge builds. Only the model behind it is fake, except with --real.
//
//   node e2e/forge-celda.cjs            full flow of F0-01 + a sample of other cells (fake model)
//   node e2e/forge-celda.cjs dueno      opens F0-01 with a stored log (FORGE_E2E_LOG, local only)
//   node e2e/forge-celda.cjs --real     F0-01 once against Azure (hard cap: 6 calls; the key is read with az)
//
// FORGE_E2E_OUT: folder for screens/ and evidencia/ (default: e2e/.out). FORGE_E2E_PLAYWRIGHT: where to resolve
// playwright from.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawn, execSync } = require("node:child_process");

const WT = path.join(__dirname, "..");
const OUT = process.env.FORGE_E2E_OUT || path.join(__dirname, ".out");
const SCREENS = path.join(OUT, "screens");
const EVIDENCE = path.join(OUT, "evidencia");
const pw = require(require.resolve("playwright", { paths: [process.env.FORGE_E2E_PLAYWRIGHT || "d:/projects/auctorum-systems", WT] }));
const PORT = 3141;
const BASE = `http://localhost:${PORT}`;
const MODE = process.argv.includes("--real") ? "real" : process.argv.includes("dueno") ? "dueno" : "flujo";
const C1 = "cf000000-0000-4000-8000-0046302d3031";
const route = (slug) => require(path.join(WT, "src", "forge", "data", "routes", `${slug}.json`));
const log = (...a) => console.log(...a);

// synthetic learner work, each piece with a word nobody else writes
const WORK = {
  nota: "En mi cuaderno: la recepcionista tlacuache revisa las citas en papel cada mañana.",
  muro: "Me detengo en distinguir la señal previa de la contramétrica, caso ajolote.",
  insight: "La señal previa ya existía antes: el conteo quetzal de citas perdidas.",
  enfoque: "Proyecto jacaranda: la jefa de almacén decide cada tarde qué pedidos salen mañana, con el conteo por correo.",
  defensa: "Feature es código probado, plataforma es el servidor zempasuchil en marcha, resultado es menos segundas visitas.",
  herramientas: "Ninguna.",
  modelo: "Cita del caso nopal",
  giro: "Con el cambio decide recepción en el momento; el riesgo nuevo es decidir con prisa, caso colibri.",
};
const MARCAS = { nota: "tlacuache", muro: "ajolote", insight: "quetzal", enfoque: "jacaranda", modelo: "nopal", defensa: "zempasuchil", giro: "colibri" };
const PREDICCION = "¿Quién mira hoy las citas";

/** The rubric lines of the challenge in the bank of F0-01. */
function giroRubric() {
  const md = fs.readFileSync(path.join(WT, "content", "forge", "exercises", "f0-01.md"), "utf8").replace(/\r/g, "");
  const rubric = md.split(/^## /m).find((x) => x.includes("type: giro")).split("### Rúbrica")[1];
  const lines = rubric.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim());
  assert.ok(lines.length >= 3, "no se leyó la rúbrica del reto");
  return lines;
}

// ── the Edge Function of this repo, in Node ────────────────────────────────────────────────────────────────
const calls = []; // { action, prompt, reply }
let edge;
async function loadEdge() {
  const src = fs
    .readFileSync(path.join(WT, "supabase", "functions", "ai-router", "index.ts"), "utf8")
    .replace(/^import \{ createClient \}.*$/m, 'const createClient = () => ({ auth: { getUser: async () => ({ data: { user: { id: "local" } }, error: null }) } });');
  const file = path.join(os.tmpdir(), `forge-edge-${process.pid}.ts`);
  fs.writeFileSync(file, src);
  const az = (c) => execSync(c, { encoding: "utf8" }).trim();
  const real = MODE === "real";
  const env = {
    AZURE_FOUNDRY_ENDPOINT: real ? az("az cognitiveservices account show -n admin-8008-resource -g auctorum-prod-rg --query properties.endpoint -o tsv") : "https://fake.invalid",
    AZURE_FOUNDRY_API_KEY: real ? az("az cognitiveservices account keys list -n admin-8008-resource -g auctorum-prod-rg --query key1 -o tsv") : "fake",
    SUPABASE_URL: "x",
    SUPABASE_ANON_KEY: "x",
  };
  const realFetch = globalThis.fetch;
  let realCalls = 0;
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (!target.startsWith(env.AZURE_FOUNDRY_ENDPOINT.replace(/\/+$/, ""))) return realFetch(url, init);
    const body = JSON.parse(init.body);
    const prompt = body.messages.map((m) => m.content).join("\n");
    const last = calls[calls.length - 1];
    last.prompt = prompt;
    last.deployment = target.split("/deployments/")[1].split("/")[0];
    if (real) {
      assert.ok(++realCalls <= 6, "tope de 6 llamadas reales");
      return realFetch(url, init);
    }
    const found = Object.values(MARCAS).filter((m) => prompt.includes(m));
    if (last.action === "forge_interview") {
      const answer = JSON.stringify({ reply: "Hoy lo reviso a mano cada mañana; respuesta sintética.", revealed: [] });
      return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), { status: 200 });
    }
    const cita = `Citas de tu trabajo: ${found.map((m) => `«${m}»`).join(", ")}.`;
    let content = cita;
    if (prompt.includes("EVALUADOR de Engineering Forge")) {
      const ok = prompt.includes("SEGUNDA-ENTREGA");
      content = JSON.stringify({
        capabilities: { producto: ok ? 3 : 1, comunicacion: 3 },
        critical: [{ id: "correctitud", passed: ok }],
        failureMode: ok ? null : "concepto",
        questions: ["¿Qué señal existía antes del proyecto?"],
        passed: ok,
        summary: ok ? "Aprobado: la decisión está completa." : "Falta la contramétrica.",
        feedback: `${cita} ${ok ? "Cumple." : "Para Producto falta nombrar la contramétrica."}`,
      });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
  };
  let handler;
  globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => (handler = h) };
  await import(pathToFileURL(file).href);
  fs.unlinkSync(file);
  edge = async (postData) => {
    const body = JSON.parse(postData || "{}");
    calls.push({ action: body.action });
    const res = await handler(new Request("http://x", { method: "POST", headers: { Authorization: "Bearer x", "Content-Type": "application/json" }, body: postData }));
    const reply = await res.text();
    calls[calls.length - 1].reply = JSON.parse(reply);
    calls[calls.length - 1].status = res.status;
    return { status: res.status, body: reply };
  };
}
const judged = () => calls.filter((c) => c.action === "forge_judge");

// ── browser ────────────────────────────────────────────────────────────────────────────────────────────────
async function up() {
  try {
    return (await fetch(BASE, { signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
}

const errors = [];
async function openContext(browser, rows, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block" });
  const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: "local@example.test" };
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const jwt = ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({ sub: user.id, exp, role: "authenticated" })).toString("base64url"), "x"].join(".");
  await ctx.addInitScript(([s]) => {
    localStorage.setItem("arcanum_authed", "1");
    localStorage.setItem("sb-fake-auth-token", s);
  }, [JSON.stringify({ access_token: jwt, refresh_token: "r", expires_at: exp, expires_in: 86400, token_type: "bearer", user })]);
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  await ctx.route("https://fake.supabase.co/**", async (r) => {
    const req = r.request();
    const u = new URL(req.url());
    if (req.method() === "OPTIONS") return r.fulfill({ status: 200, headers: cors });
    const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
    if (u.pathname.startsWith("/auth/")) return json(u.pathname.endsWith("/user") ? user : {});
    if (u.pathname === "/rest/v1/events") {
      if (req.method() !== "GET") return r.fulfill({ status: 201, headers: cors });
      const gt = Number((u.searchParams.get("seq") || "gt.0").slice(3));
      return json(rows.filter((x) => x.seq > gt).slice(0, 1000));
    }
    if (u.pathname === "/functions/v1/ai-router") {
      const res = await edge(req.postData());
      return r.fulfill({ status: res.status, headers: cors, contentType: "application/json", body: res.body });
    }
    return json([]);
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  return page;
}

const sheet = (p) => p.locator("[role=dialog]").first();
const flow = (p) => p.locator("[data-forge-flow='mision'][data-mode]");
const text = async (l) => (await l.innerText()).replace(/\n{2,}/g, "\n");
const wait = (p, ms) => p.waitForTimeout(ms);

async function shot(p, name, locator) {
  if (locator) await locator.scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(SCREENS, `despues-${name}.png`) });
  log("  captura", name);
}
/** the whole cell sheet in one image */
async function shotSheet(p, name) {
  const size = p.viewportSize();
  const h = await sheet(p).evaluate((e) => e.scrollHeight);
  await p.setViewportSize({ width: size.width, height: Math.min(Math.max(h + 60, size.height), 9000) });
  await wait(p, 400);
  await shot(p, name);
  await p.setViewportSize(size);
}
async function noOverflow(p, where) {
  const over = await p.evaluate(() => {
    const d = document.querySelector("[role=dialog]");
    return Math.max(document.documentElement.scrollWidth - window.innerWidth, d ? d.scrollWidth - d.clientWidth : 0);
  });
  assert.ok(over <= 1, `desborde horizontal de ${over}px en ${where}`);
}

async function enterWorld(p) {
  await p.goto(BASE, { timeout: 180000 });
  await p.getByText("Los mundos · elige territorio").first().waitFor({ timeout: 180000 });
  await wait(p, 2500);
  await p.locator("button").filter({ hasText: /sala de operaciones/i }).first().click();
  await p.locator("[data-forge-map]").waitFor({ timeout: 120000 });
  await wait(p, 1500);
}
async function openCell(p, slug, code) {
  const r = route(slug);
  await p.getByRole("tab", { name: r.family, exact: true }).click();
  await wait(p, 500);
  await p.locator("button:visible").filter({ hasText: new RegExp(`^\\s*(${r.code}|${r.name})\\s*$`, "i") }).first().click();
  await wait(p, 500);
  await p.locator("[data-forge-map]").getByRole("button", { name: new RegExp(`^${code} · `) }).first().click();
  await p.locator(`[data-forge-cell-panel="${code}"]`).waitFor({ timeout: 60000 });
  await p.locator(`[data-forge-cell-panel="${code}"] [data-forge-estado], [data-forge-cell-panel="${code}"] [data-forge-sellada]`).first().waitFor({ timeout: 60000 });
  await wait(p, 2000);
}
const closeSheet = async (p) => {
  await sheet(p).getByRole("button", { name: "Cerrar", exact: true }).first().click();
  await wait(p, 600);
};
const dominadas = async (p) => Number(await p.locator("dl[aria-label='Conteos del mundo'] div").filter({ hasText: "Dominadas" }).locator("dd").innerText());

async function predict(p) {
  const run = flow(p).locator("[data-forge-runner='prediccion']");
  await run.waitFor({ timeout: 60000 });
  await shot(p, `${MODE}-01-prediccion`, run);
  await run.getByRole("radio").nth(1).check();
  await run.getByLabel("90 %").check();
  await run.getByRole("button", { name: "Registrar predicción" }).click();
  await wait(p, 1200);
}
async function note(p) {
  await p.getByRole("button", { name: /^Notas ·/ }).click();
  await p.getByRole("button", { name: "Nueva nota" }).click();
  await p.locator(".note-editor").click();
  await p.keyboard.type(WORK.nota);
  await wait(p, 1500);
  await shot(p, `${MODE}-08-notas`);
  await p.getByRole("button", { name: "Cerrar notas" }).click();
  await wait(p, 600);
}
async function stuck(p) {
  const f = flow(p);
  await f.locator("summary").filter({ hasText: "¿Te atoraste?" }).click();
  await f.getByLabel("Dónde me detengo").fill(WORK.muro);
  await f.getByRole("button", { name: "Registrar muro" }).click();
  await f.getByText("Muro registrado.").waitFor();
  await f.getByLabel("Cómo lo superé").fill(WORK.insight);
  await f.getByRole("button", { name: /Sellar insight/ }).click();
  await f.getByText("Insight sellado.").waitFor();
}
async function fill(p) {
  const f = flow(p);
  await f.getByLabel("Tu respuesta a la misión").fill(WORK.enfoque);
  await f.getByLabel("Tu defensa").fill(WORK.defensa);
  await f.getByLabel("Ayuda que usaste").fill(WORK.herramientas);
  await f.getByLabel("Independiente").check();
}
async function deliverAndAnswer(p, shots) {
  const f = flow(p);
  await f.getByRole("button", { name: "Entregar" }).click();
  await f.getByLabel("Respuesta al giro").waitFor();
  if (shots) await shot(p, `${MODE}-04-reto`, f.locator("[data-forge-giro]"));
  await f.getByLabel("Respuesta al giro").fill(WORK.giro);
  await f.getByRole("button", { name: "Responder al giro" }).click();
  await f.getByRole("button", { name: "Pedir veredicto" }).waitFor();
}
async function askTutor(p, name = `${MODE}-07-tutor`) {
  const before = calls.length;
  await p.getByRole("button", { name: "Preguntar al tutor" }).click();
  const t = p.getByRole("dialog", { name: "Tutor del tópico" });
  const replies = t.locator("[data-tutor-answer]");
  const index = await replies.count();
  await t.getByRole("button", { name: "Dame retro de mi trabajo" }).click();
  const answer = await replies.nth(index).innerText({ timeout: 120000 });
  await shot(p, name);
  await t.getByRole("button", { name: "Cerrar" }).click();
  await wait(p, 500);
  assert.equal(calls.length, before + 1, "una pregunta, una llamada al tutor");
  return { prompt: calls.at(-1).prompt, answer };
}
function assertIn(prompt, keys, who) {
  for (const k of keys) assert.ok(prompt.includes(k === "prediccion" ? PREDICCION : MARCAS[k]), `el prompt del ${who} no contiene: ${k}`);
}

// ── scenarios ──────────────────────────────────────────────────────────────────────────────────────────────
async function full(browser) {
  const p = await openContext(browser, []);
  await enterWorld(p);
  assert.equal(await dominadas(p), 0);
  await openCell(p, "f0", "F0-02");
  assert.match(await text(sheet(p)), /tenga un veredicto aprobado/);
  await shot(p, `${MODE}-f002-sellada`);
  await closeSheet(p);

  await openCell(p, "f0", "F0-01");
  await shot(p, `${MODE}-f001-arriba`);
  await shotSheet(p, `${MODE}-f001-completa`);
  const top = await text(sheet(p));
  for (const s of [/Evaluación adversarial/i, /Sin libro/, /maestría/i, /¿Cuánto tiempo tienes/, /Ejercicios · Fase/i, /Repaso ·/]) assert.doesNotMatch(top, s);
  assert.match(top, /Tu entregable:/);
  await predict(p);
  await note(p);
  await stuck(p);
  await fill(p);
  await shot(p, `${MODE}-03-entrega-formulario`, flow(p).getByLabel("Tu respuesta a la misión"));
  await shotSheet(p, `${MODE}-03-entrega-formulario-completo`);

  if (MODE !== "real") {
    // the tutor reads the unsent draft, the note, the wall, the insight and the prediction
    const t = await askTutor(p);
    assertIn(t.prompt, ["prediccion", "nota", "muro", "insight", "enfoque", "defensa"], "tutor");
    assert.ok(t.answer.includes(MARCAS.enfoque) && t.answer.includes(MARCAS.nota), "la respuesta del tutor no cita el trabajo");
  }

  // closing and reloading keeps the unsent draft
  await p.reload();
  await p.locator("[data-forge-cell-panel='F0-01']").or(p.getByText("Los mundos · elige territorio")).first().waitFor({ timeout: 120000 });
  await wait(p, 2500);
  if (!(await p.locator("[data-forge-cell-panel='F0-01']").count())) {
    await enterWorld(p);
    await openCell(p, "f0", "F0-01");
  }
  await flow(p).getByLabel("Tu respuesta a la misión").waitFor({ timeout: 60000 });
  assert.equal(await flow(p).getByLabel("Tu respuesta a la misión").inputValue(), WORK.enfoque, "se perdió el borrador");
  await flow(p).getByLabel("Independiente").check();
  await deliverAndAnswer(p, true);
  await shot(p, `${MODE}-05-pedir-veredicto`, flow(p).getByRole("button", { name: "Pedir veredicto" }));

  if (MODE === "real") return real(p);

  await flow(p).getByRole("button", { name: "Pedir veredicto" }).click();
  await flow(p).locator("[data-forge-verdict]").waitFor({ timeout: 60000 });
  await wait(p, 4000); // the automatic queue drain had its chance to judge it twice
  assert.equal(judged().length, 1, "un clic en «Pedir veredicto» debe llamar una vez al evaluador");
  assertIn(judged()[0].prompt, ["prediccion", "nota", "muro", "insight", "enfoque", "defensa", "giro"], "evaluador");
  // the challenge rubric arrives whole (it was once cut at 400 characters)
  for (const linea of giroRubric()) assert.ok(judged()[0].prompt.includes(JSON.stringify(linea).slice(1, -1)), `el evaluador no recibió entero el criterio del reto: ${linea}`);
  const verdict = await text(flow(p));
  for (const s of ["✕ No aprobado", "Producto: 1 de 4", "Producto 1 de 4, se pide 3", "Falta la contramétrica.", `«${MARCAS.enfoque}»`]) assert.ok(verdict.includes(s), `el veredicto no muestra: ${s}`);
  await shot(p, `${MODE}-10-reprobado`, flow(p).locator("[data-forge-verdict]"));
  await shotSheet(p, `${MODE}-10-reprobado-completo`);
  const t2 = await askTutor(p);
  assertIn(t2.prompt, ["prediccion", "nota", "enfoque", "giro"], "tutor");
  await closeSheet(p);
  assert.equal(await dominadas(p), 0);
  await openCell(p, "f0", "F0-02");
  assert.match(await text(sheet(p)), /Producto 1 de 4, se pide 3/);
  await closeSheet(p);

  await openCell(p, "f0", "F0-01");
  await sheet(p).getByRole("button", { name: "Ir a la corrección" }).click();
  const correct = flow(p).getByRole("button", { name: "Corregir y volver a entregar" });
  assert.ok(await correct.evaluate((e) => document.activeElement === e), "el acceso de arriba debe llevar a la corrección");
  await correct.click();
  const answer = flow(p).getByLabel("Tu respuesta a la misión");
  await answer.waitFor();
  assert.equal(await answer.inputValue(), WORK.enfoque, "se perdió la respuesta al corregir");
  assert.ok(await answer.evaluate((e) => document.activeElement === e), "la entrega debe recibir el foco para corregirla");
  await flow(p).getByLabel("Tu respuesta a la misión").fill(`SEGUNDA-ENTREGA. ${WORK.enfoque} Contramétrica: pedidos retenidos.`);
  await flow(p).getByLabel("Independiente").check();
  await deliverAndAnswer(p, false);
  await flow(p).getByRole("button", { name: "Pedir veredicto" }).click();
  await flow(p).locator("[data-forge-verdict='aprobado']").waitFor({ timeout: 60000 });
  await wait(p, 4000);
  assert.equal(judged().length, 2, "el segundo clic debe sumar una sola llamada");
  assert.match(await text(sheet(p)), /dominada/i);
  await shot(p, `${MODE}-11-dominada`);
  await shotSheet(p, `${MODE}-11-dominada-completa`);
  await noOverflow(p, "F0-01 dominada");
  await closeSheet(p);
  assert.equal(await dominadas(p), 1, "el contador de dominadas no subió");
  await shot(p, `${MODE}-mundo`);

  await openCell(p, "f0", "F0-02");
  assert.doesNotMatch(await text(sheet(p)), /Territorio sellado/i, "F0-02 sigue sellada");
  await flow(p).getByLabel("Enfoque", { exact: true }).fill("La celda dos ya deja escribir.");
  await shot(p, `${MODE}-12-f002-abierta`);
  await noOverflow(p, "F0-02");

  await p.setViewportSize({ width: 390, height: 844 });
  await wait(p, 800);
  await noOverflow(p, "F0-02 a 390px");
  await shot(p, `${MODE}-390-f002`);
  await closeSheet(p);
  await openCell(p, "f0", "F0-01");
  await noOverflow(p, "F0-01 a 390px");
  await shot(p, `${MODE}-390-f001`);
  await shotSheet(p, `${MODE}-390-f001-completa`);
  await p.context().close();
  await sample(browser);
  await ontology(browser);
}

async function real(p) {
  const marks = Object.values(MARCAS);
  const cites = (s) => marks.filter((m) => s.toLowerCase().includes(m)).length;
  let t = await askTutor(p);
  if (cites(t.answer) < 2) t = await askTutor(p);
  assertIn(t.prompt, ["prediccion", "nota", "muro", "insight", "enfoque", "defensa", "giro"], "tutor");
  const f = flow(p);
  await f.getByRole("button", { name: "Pedir veredicto" }).click();
  await f.locator("[data-forge-verdict]").waitFor({ timeout: 180000 });
  await wait(p, 4000);
  assert.equal(judged().length, 1);
  assertIn(judged()[0].prompt, ["prediccion", "nota", "muro", "insight", "enfoque", "defensa", "giro"], "evaluador");
  await shot(p, `${MODE}-10-veredicto`, f.locator("[data-forge-verdict]"));
  await shotSheet(p, `${MODE}-10-veredicto-completo`);
  const out = calls.map((c) => ({ action: c.action, deployment: c.deployment, status: c.status, prompt: c.prompt, reply: c.reply }));
  fs.writeFileSync(path.join(EVIDENCE, "e2e-real.json"), JSON.stringify(out, null, 2));
  log("llamadas reales:", calls.map((c) => `${c.action} ${c.deployment} ${c.status}`));
  log("el tutor menciona", cites(t.answer), "marcas; el veredicto menciona", cites(JSON.stringify(judged()[0].reply)));
  assert.ok(cites(t.answer) >= 2, "la respuesta del tutor no cita el trabajo");
  assert.ok(cites(JSON.stringify(judged()[0].reply)) >= 2, "el veredicto no cita el trabajo");
}

/** A stored log: F0-01 must open on the verdict step with its delivery and giro, nothing to rewrite. */
async function owner(browser) {
  const file = process.env.FORGE_E2E_LOG;
  assert.ok(file, "falta FORGE_E2E_LOG");
  const rows = JSON.parse(fs.readFileSync(file, "utf8"));
  const p = await openContext(browser, rows);
  await enterWorld(p);
  await openCell(p, "f0", "F0-01");
  await flow(p).getByRole("button", { name: "Pedir veredicto" }).waitFor({ timeout: 60000 });
  assert.equal(await flow(p).getAttribute("data-paso"), "veredicto");
  assert.equal(await flow(p).getByRole("button", { name: "Entregar" }).count(), 0, "pide reescribir la entrega");
  assert.equal(await flow(p).locator("[data-forge-verdict]").count(), 0, "muestra como actual un veredicto anterior a la entrega");
  await shot(p, "dueno-f001-arriba");
  await shot(p, "dueno-f001-veredicto", flow(p).getByRole("button", { name: "Pedir veredicto" }));
  await shotSheet(p, "dueno-f001-completa");
  await closeSheet(p);
  await openCell(p, "f0", "F0-02");
  assert.match(await text(sheet(p)), /Te falta pedir el veredicto/);
  await shot(p, "dueno-f002-sellada");
  assert.equal(calls.length, 0, "abrir la celda no debe llamar a la IA");
}

/** The same single flow on other cells: the first of several routes and one per kind of flow. */
async function sample(browser) {
  const slugs = ["f0", "a1", "a2", "s1", "s2", "p1", "p2", "p3", "p4", "p5", "f1", "f2", "sw1", "sw2", "sw3", "sw4", "diagnostico", "retos", "expedientes"];
  const targets = [];
  const flows = new Set();
  for (const slug of slugs) {
    const cells = route(slug).cells;
    targets.push({ slug, cell: cells[0] });
    for (const cell of cells) {
      if (cell.flujo === "mision" || flows.has(cell.flujo)) continue;
      flows.add(cell.flujo);
      if (cell !== cells[0]) targets.push({ slug, cell });
    }
  }
  const p = await openContext(browser, seedPrevious(targets));
  await enterWorld(p);
  await wait(p, 4000);
  const out = [];
  for (const { slug, cell } of targets) {
    await openCell(p, slug, cell.code);
    await wait(p, 1000);
    const t = await text(sheet(p));
    const row = {
      celda: cell.code,
      flujo: cell.flujo,
      sellada: /Territorio sellado/i.test(t),
      dominada: (await sheet(p).locator("[data-forge-estado='dominada']").count()) > 0,
      entregable: (await sheet(p).locator("[data-forge-entregable]").count()) > 0,
      campos: await flow(p).locator("form textarea:not([aria-label='Dónde me detengo']):not([aria-label='Cómo lo superé'])").count(),
      ontologia: (await sheet(p).locator("[data-forge-flow='ontologia']").count()) > 0,
      faltaDicha: /Lo siguiente:|no se domina|Hoy no se puede dominar|Ya se abrió/.test(t),
      apilado: [/Evaluación adversarial/i, /Sin libro/, /maestría/i, /¿Cuánto tiempo tienes/, /Ejercicios · Fase/i, /Repaso ·/, /Iniciar tópico/, /El reto va primero/].filter((r) => r.test(t)).map(String),
    };
    out.push(row);
    log(JSON.stringify(row));
    assert.equal(row.sellada, false, `${cell.code} no se abrió`);
    assert.ok(row.faltaDicha, `${cell.code} no dice qué falta`);
    assert.deepEqual(row.apilado, [], `${cell.code} apila el panel genérico`);
    assert.ok(row.entregable, `${cell.code} no muestra su entregable`);
    if (cell.flujo === "mision" && !row.dominada) assert.ok(row.campos >= 3, `${cell.code} no muestra su entrega`);
    if (cell.flujo === "ontologia") assert.equal(row.campos, 0, `${cell.code} muestra un formulario antes de entregar el modelo`);
    await noOverflow(p, cell.code);
    if (["A1-01", "F1-01", "P1-01", "SW1-01"].includes(cell.code) || cell.flujo !== "mision") await shot(p, `muestra-${cell.code}`);
    await closeSheet(p);
  }
  fs.writeFileSync(path.join(EVIDENCE, "e2e-muestra.json"), JSON.stringify(out, null, 2));
  log(`muestra: ${out.length} celdas`);
  await p.context().close();
}

/** Open the targets with approved verdicts for every earlier cell (fake log only). */
function seedPrevious(targets) {
  const rows = [];
  let seq = 0;
  for (const { slug, cell } of targets) {
    for (const prev of route(slug).cells) {
      if (prev.id === cell.id) break;
      const forge = { v: 1, kind: prev.compuerta || "mision", essential: prev.capacidades, capabilities: Object.fromEntries(prev.capacidades.map((c) => [c, 3])), critical: prev.criticas.map((k) => ({ id: k.id, passed: true })), failureMode: null, scope: "local", apoyo: "independiente" };
      seq++;
      rows.push({ seq, id: `0190a000-0000-7000-8000-${String(seq).padStart(12, "0")}`, type: "gate.evaluated", ts: Date.now() - 100000 + seq, device_id: "seed", goal_id: "a0000000-0000-4000-8000-000000000006", module_id: prev.id, v: 1, payload: { passed: true, score: 0.75, summary: "s", feedback: "f", questions: [], source: "ai", provider: "azure", forge } });
    }
  }
  return rows;
}

/** An ontology cell end to end: deliverable on top, model, delivery, verdict, and the verdict is still there on reopening. */
async function ontology(browser) {
  const cell = route("p2").cells[0];
  const md = fs.readFileSync(path.join(WT, "content", "forge", "exercises", "p2-01.md"), "utf8").replace(/\r/g, "");
  const item = md.split(/^## /m).find((x) => x.includes("type: ontologia"));
  const referencia = item.split("### Referencia")[1].split("```json")[1].split("```")[0];
  const borrador = JSON.parse(referencia);
  borrador.objetos[0].nombre = WORK.modelo; // the learner's own word, to find it in the tutor prompt
  const p = await openContext(browser, []);
  await p.context().addInitScript(([k, v]) => localStorage.setItem(k, v), [`arcanum_forge_ontologia:${cell.id}:reasignar-citas`, JSON.stringify(borrador)]);
  await enterWorld(p);
  await openCell(p, "p2", cell.code);
  const head = sheet(p).locator("[data-forge-entregable]");
  await head.waitFor({ timeout: 60000 });
  assert.ok((await head.innerText()).includes(cell.ficha.mision), "no muestra la misión de la celda");
  await sheet(p).getByText("El caso a modelar").waitFor({ timeout: 60000 });
  await shot(p, "ontologia-01-entregable", head);
  // before delivering, the model in the editor is all there is: the tutor has to read it
  const sinEntregar = await askTutor(p, "ontologia-04-tutor-borrador");
  assertIn(sinEntregar.prompt, ["modelo"], "tutor (borrador de ontologÃ­a)");
  assert.ok(sinEntregar.answer.includes(MARCAS.modelo), "la respuesta del tutor no cita el modelo sin entregar");
  await sheet(p).getByRole("button", { name: "Entregar el modelo" }).click();
  const f = flow(p);
  await f.getByLabel("Herramientas y ayuda utilizadas").waitFor();
  assertIn((await askTutor(p, "ontologia-05-tutor-entregado")).prompt, ["modelo"], "tutor (modelo entregado)");
  await f.getByLabel("Herramientas y ayuda utilizadas").fill(WORK.herramientas);
  await f.getByLabel("Defensa").fill(WORK.defensa);
  await f.getByLabel("Independiente").check();
  if (cell.alcance === "local+nativa") await f.getByLabel("Local", { exact: true }).check();
  await f.getByRole("button", { name: "Entregar", exact: true }).click();
  await f.getByLabel("Respuesta al giro").fill(WORK.giro);
  await f.getByRole("button", { name: "Responder al giro" }).click();
  const before = judged().length;
  await f.getByRole("button", { name: "Pedir veredicto" }).click();
  await f.locator("[data-forge-verdict]").waitFor({ timeout: 60000 });
  await wait(p, 4000);
  assert.equal(judged().length, before + 1, "un clic, una llamada al evaluador");
  await closeSheet(p);
  await openCell(p, "p2", cell.code);
  await f.locator("[data-forge-verdict]").waitFor({ timeout: 60000 });
  assert.equal(await f.getByRole("button", { name: "Corregir y volver a entregar" }).count(), 1, "al reabrir no se puede corregir");
  assert.equal(await sheet(p).getByRole("button", { name: /Continuar a la entrega/ }).count(), 0, "al reabrir pide un clic para ver el veredicto");
  await shot(p, "ontologia-02-reabierta", f.locator("[data-forge-verdict]"));
  await shotSheet(p, "ontologia-03-completa");
  await p.setViewportSize({ width: 390, height: 844 });
  await wait(p, 800);
  await noOverflow(p, "P2-01 a 390px");
  await p.context().close();
}

async function run(walk) {
  fs.mkdirSync(SCREENS, { recursive: true });
  fs.mkdirSync(EVIDENCE, { recursive: true });
  await loadEdge();
  let server = null;
  if (!(await up())) {
    server = spawn("pnpm", ["dev", "--port", String(PORT)], { cwd: WT, shell: true, stdio: "ignore", env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://fake.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "fake-anon-key" } });
    for (let i = 0; i < 120 && !(await up()); i++) await new Promise((r) => setTimeout(r, 2000));
  }
  const browser = await pw.chromium.launch();
  try {
    await walk(browser);
    assert.deepEqual(errors, [], "excepciones en la página");
    log(`OK (${MODE}) · llamadas a ai-router: ${calls.map((c) => c.action).join(", ") || "ninguna"}`);
  } finally {
    if (errors.length) log("pageerror:", errors);
    await browser.close();
    if (server) {
      try {
        execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: "ignore" });
      } catch {
        server.kill();
      }
    }
  }
}
if (require.main === module)
  run(MODE === "dueno" ? owner : full).catch((e) => {
    console.error(e.message || e);
    process.exitCode = 1;
  });
module.exports = { WT, SCREENS, route, judged, run, openContext, sheet, flow, wait, noOverflow, enterWorld, openCell, seedPrevious };
