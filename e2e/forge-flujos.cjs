// node e2e/forge-flujos.cjs [F0-02 P2-01 ...] — synthetic data and model only.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WT, SCREENS, route, judged, run, openContext, sheet, flow, wait, noOverflow, enterWorld, openCell, seedPrevious } = require("./forge-celda.cjs");

const cases = { "F0-02": "f0", "P2-01": "p2", "F2-01": "f2", "SD-01": "expedientes", "F1-02": "f1", "F1-07": "f1", D1: "diagnostico", X01: "retos" };
const codes = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(cases);
for (const code of codes) assert.ok(Object.hasOwn(cases, code), `Celda sin recorrido: ${code}`);
const desktop = { width: 1280, height: 900 };

async function shots(p, name) {
  for (const viewport of [{ width: 390, height: 844 }, desktop]) {
    await p.setViewportSize(viewport);
    await wait(p, 500);
    await noOverflow(p, `${name} a ${viewport.width}px`);
    const height = await sheet(p).evaluate((el) => el.scrollHeight);
    await p.setViewportSize({ width: viewport.width, height: Math.min(9000, Math.max(viewport.height, height + 60)) });
    await wait(p, 400);
    await noOverflow(p, `${name} a ${viewport.width}px`);
    await p.screenshot({ path: path.join(SCREENS, `${name}-${viewport.width}.png`) });
  }
  await p.setViewportSize(desktop);
}

async function walk(p, slug, cell) {
  const { code, flujo } = cell;
  const panel = sheet(p);
  const form = flow(p);
  const field = (label) => panel.getByLabel(label, { exact: true });
  const button = (name) => panel.getByRole("button", { name, exact: true });
  const value = (what) => `${code} ${what}: la jefa de almacén decide cada tarde qué pedidos salen mañana. Caso ajolote.`;
  const open = async () => {
    await enterWorld(p);
    await openCell(p, slug, code);
    await panel.locator("[data-forge-entregable]").first().waitFor({ timeout: 60000 });
  };
  const reload = async () => {
    await p.reload();
    await open();
  };
  async function register(label, action, correct = false) {
    const answer = value(label);
    await field(label).fill(answer);
    await button(action).click();
    await field(label).waitFor({ state: "detached" });
    const saved = panel.locator("details[data-estado='hecho']").filter({ hasText: answer }).first();
    await saved.waitFor();
    if (!correct) return;
    await saved.locator("summary").click();
    await saved.getByRole("button", { name: "Corregir este paso" }).click();
    assert.equal(await field(label).inputValue(), answer, `${code}: corrección sin respuesta`);
    await button(action).click();
    await field(label).waitFor({ state: "detached" });
  }

  await open();
  await shots(p, `${code}-01-entregable`);
  if (flujo === "proyecto") {
    const project = panel.locator("[data-forge-proyecto]");
    await project.locator("summary").click();
    assert.ok(await project.locator("div").first().isVisible());
  } else if (flujo === "expediente") {
    assert.equal(await field("Pasada 2: cambia una condición").count(), 0);
    await register("Tu diseño", "Registrar la pasada 1", true);
    const second = "Pasada 2: cambia una condición";
    await field(second).fill(value(second));
    await reload();
    assert.equal(await field(second).inputValue(), value(second));
    await register(second, "Registrar la pasada 2");
    await register("Pasada 3: incidente", "Registrar la pasada 3");
  } else if (flujo === "entrevista") {
    await field("Tu pregunta").fill("¿Quién revisa esto hoy y qué cambia cuando lo mira?");
    await button("Preguntar").click();
    await panel.getByText("respuesta sintética").first().waitFor();
    await register("Tu memo", "Registrar el memo", true);
  } else if (flujo === "gameday") {
    await panel.locator("input[name=causa]").first().check();
    await field("Evento 1").check();
    await panel.locator("fieldset").filter({ hasText: "Acciones que tomas" }).getByRole("checkbox").first().check();
    await button("Registrar la decisión").click();
    await panel.locator("[data-forge-gameday-resultado]").waitFor();
    await register("Comunicación del incidente", "Registrar la comunicación", true);
  } else if (flujo === "ontologia") {
    const md = fs.readFileSync(path.join(WT, "content", "forge", "exercises", `${code.toLowerCase()}.md`), "utf8").replace(/\r/g, "");
    const item = md.split(/^## /m).find((x) => x.includes("type: ontologia"));
    const model = item.split("### Referencia")[1].split("```json")[1].split("```")[0];
    const itemId = /^id: (.+)$/m.exec(item)[1].trim();
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [`arcanum_forge_ontologia:${cell.id}:${itemId}`, model]);
    await reload();
    await button("Entregar el modelo").click();
  }

  const diagnostic = flujo === "diagnostico";
  const sent = [];
  if (diagnostic) {
    const answer = value("Tu respuesta");
    await field("Tu respuesta").fill(answer);
    await reload();
    assert.equal(await field("Tu respuesta").inputValue(), answer);
    await field("Independiente").check();
    await shots(p, `${code}-02-lleno`);
    await register("Tu respuesta", "Registrar la respuesta", true);
    sent.push(answer);
  } else {
    const inputs = form.locator("form textarea[id][aria-label]");
    await inputs.first().waitFor({ timeout: 60000 });
    const labels = await inputs.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    for (const label of labels) {
      await field(label).fill(value(label));
      sent.push(value(label));
    }
    await reload();
    if (flujo === "ontologia") await panel.getByRole("button", { name: /Continuar a la entrega/ }).click();
    if (flujo === "entrevista") await panel.getByText("respuesta sintética").first().waitFor();
    for (const label of labels) assert.equal(await field(label).inputValue(), value(label), `${code}: se perdió ${label}`);
    await form.getByLabel("Independiente").check();
    if (cell.alcance === "local+nativa") await form.getByLabel("Local", { exact: true }).check();
    await shots(p, `${code}-02-lleno`);
    await button("Entregar").click();
    const giro = field("Respuesta al giro");
    await giro.or(button("Pedir veredicto")).first().waitFor();
    if (await giro.count()) {
      await giro.fill(value("giro"));
      await button("Responder al giro").click();
      sent.push(value("giro"));
    }
  }

  const before = judged().length;
  await button(diagnostic ? "Pedir observación" : "Pedir veredicto").click();
  const verdict = panel.locator(diagnostic ? "[data-forge-observacion]" : "[data-forge-verdict]");
  await verdict.waitFor({ timeout: 60000 });
  for (const s of sent) assert.ok(judged().at(-1).prompt.includes(s), `${code}: el evaluador no recibió ${s}`);
  await shots(p, `${code}-03-veredicto`);
  await reload();
  await verdict.waitFor({ timeout: 60000 });
  for (const s of sent) assert.ok((await panel.textContent()).includes(s), `${code}: se perdió ${s}`);
  if (diagnostic) await panel.getByText("Observación recibida", { exact: true }).waitFor();
  await shots(p, `${code}-04-recargada`);
  assert.equal(judged().length, before + 1, `${code}: una llamada por envío, ninguna al recargar`);
}

run(async (browser) => {
  const failed = [];
  for (const code of codes) {
    const slug = cases[code];
    const cell = route(slug).cells.find((c) => c.code === code);
    const p = await openContext(browser, seedPrevious([{ slug, cell }]));
    try {
      await walk(p, slug, cell);
      console.log(`OK ${code} (${cell.flujo})`);
    } catch (error) {
      console.error(`FALLA ${code}:`, error);
      failed.push(code);
      await p.screenshot({ path: path.join(SCREENS, `${code}-falla.png`) }).catch(() => {});
    } finally {
      await p.context().close();
    }
  }
  assert.deepEqual(failed, []);
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
