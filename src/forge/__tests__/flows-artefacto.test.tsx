import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";

vi.mock("@/app/providers", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).providersMock);
vi.mock("@/forge/ai-port", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).aiPortMock);
// the real banks of content/forge/exercises, without the device store
vi.mock("@/forge/loaders", async () => {
  const { readFileSync } = await import("node:fs");
  const { parseExercisesMd } = await import("@/lib/exercises-md");
  const { bankParts } = await import("@/forge/rigor/check");
  const ejercicios = (code: string) => parseExercisesMd(readFileSync(`content/forge/exercises/${code.toLowerCase()}.md`, "utf8"))!.exercises;
  return {
    loadForgeBankItems: async (code: string) => ({ items: ejercicios(code).filter((e) => e.kind === "forge"), pendientes: [] }),
    loadForgeBankRubrics: async (code: string) => {
      const p = bankParts({ flujo: "mision" }, ejercicios(code));
      return { mision: p.mision, defensa: p.defensa, enunciado: p.enunciado, codigo: false };
    },
    ensureForgeBank: async () => ({ ok: true, refreshed: false, pendientes: [] }),
  };
});

import type { ComponentType } from "react";
import type { ForgeItemOf } from "@/forge/bank/registry";
import { readDraft } from "@/forge/model/cell-work";
import { createEnvelope, type Envelope } from "@/forge/__tests__/helpers/flow-envelope";
import type { ForgeRouteData } from "@/forge/route-data";
import type { FlowProps } from "@/forge/ui/flow-contract";
import Diagnostico from "@/forge/ui/flows/diagnostico";
import Entrevista from "@/forge/ui/flows/entrevista";
import Expediente from "@/forge/ui/flows/expediente";
import Gameday from "@/forge/ui/flows/gameday";
import Proyecto from "@/forge/ui/flows/proyecto";
import { parseExercisesMd } from "@/lib/exercises-md";

const route = (slug: string) => JSON.parse(readFileSync(`src/forge/data/routes/${slug}.json`, "utf8")) as ForgeRouteData;
function item<T extends "expediente" | "entrevista" | "gameday">(code: string, type: T): ForgeItemOf<T> {
  return parseExercisesMd(readFileSync(`content/forge/exercises/${code.toLowerCase()}.md`, "utf8"))!.exercises.find((e) => e.kind === "forge" && e.type === type) as ForgeItemOf<T>;
}
function mount(env: Envelope, Flow: ComponentType<FlowProps>, slug: string, code: string) {
  const r = route(slug);
  const cell = r.cells.find((c) => c.code === code)!;
  return env.mount(Flow, { cellCode: code, cellId: cell.id, route: r, readModel: env.store.getState().readModel, onClose: () => {}, embebido: true });
}
const texto = () => document.body.textContent ?? "";
const escribir = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
const pulsar = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** «Entregar», the verdict step of ForgeMission, is only there once the artifact is in the log. */
const hayEntrega = () => screen.queryByRole("button", { name: "Entregar" }) !== null;
const gates = async (env: Envelope) => (await env.events()).filter((e) => e.type === "gate.evaluated");

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe("flujo expediente (SD-02)", () => {
  it("revela cada pasada sólo tras la anterior, recupera el paso al remontar y cierra en ForgeMission", async () => {
    const env = await createEnvelope();
    const it_ = item("SD-02", "expediente");
    const vista = mount(env, Expediente, "expedientes", "SD-02");
    await screen.findByLabelText("Tu diseño");
    expect(texto(), "la pasada 2 se pintó antes de tiempo").not.toContain(it_.data.pasada2);
    expect(texto(), "la pasada 3 se pintó antes de tiempo").not.toContain(it_.data.pasada3);
    for (const r of it_.data.rubrica) expect(texto(), "la rúbrica reservada del expediente se pintó").not.toContain(r);
    escribir("Tu diseño", "diseño uno");
    pulsar("Registrar la pasada 1");
    await screen.findByLabelText("Pasada 2: cambia una condición");
    expect(texto()).not.toContain(it_.data.pasada3);
    vista.unmount();
    mount(env, Expediente, "expedientes", "SD-02");
    await screen.findByLabelText("Pasada 2: cambia una condición");
    expect(texto()).toContain("diseño uno");
    escribir("Pasada 2: cambia una condición", "respuesta dos");
    pulsar("Registrar la pasada 2");
    await screen.findByLabelText("Pasada 3: incidente");
    expect(texto(), "se pudo entregar sin la tercera pasada").toContain("Cuando completes los pasos se abre la entrega");
    escribir("Pasada 3: incidente", "respuesta tres");
    pulsar("Registrar la pasada 3");
    await waitFor(() => expect(hayEntrega()).toBe(true));
    expect(env.verdictCalls).toHaveLength(0);
    expect(await gates(env)).toEqual([]);
  });
});

describe("flujo entrevista (F1-03)", () => {
  it("no pinta hechos ocultos, exige un turno contestado y recupera la sesión", async () => {
    const env = await createEnvelope();
    const it_ = item("F1-03", "entrevista");
    const ocultos = it_.data.hechos.filter((h) => h.oculto).map((h) => h.texto);
    expect(ocultos.length).toBeGreaterThan(0);
    const vista = mount(env, Entrevista, "f1", "F1-03");
    await screen.findByLabelText("Tu pregunta");
    for (const h of ocultos) expect(texto(), "un hecho oculto se pintó").not.toContain(h);
    escribir("Tu pregunta", "¿quién decide?");
    pulsar("Preguntar");
    await screen.findByText(/necesita al usuario simulado/);
    expect(screen.queryByLabelText("Tu memo"), "el memo se abrió sin un turno contestado").toBeNull();
    env.simulatedUserReply = () => ({ estado: "respuesta", reply: "RESPUESTA-DEL-JEFE", revealed: [] });
    pulsar("Preguntar");
    await screen.findByText(/RESPUESTA-DEL-JEFE/);
    escribir("Tu memo", "memo de una página");
    pulsar("Registrar el memo");
    await waitFor(() => expect(hayEntrega()).toBe(true));
    vista.unmount();
    mount(env, Entrevista, "f1", "F1-03");
    await screen.findByText(/RESPUESTA-DEL-JEFE/);
    expect(texto()).toContain("memo de una página");
    for (const h of ocultos) expect(texto(), "un hecho oculto se pintó").not.toContain(h);
    expect(env.verdictCalls).toHaveLength(0);
    expect(await gates(env)).toEqual([]);
  });
});

describe("flujo gameday (F1-07)", () => {
  it("califica en el dispositivo sin pintar la clave y entrega sólo con la comunicación", async () => {
    const env = await createEnvelope();
    const { data } = item("F1-07", "gameday");
    const vista = mount(env, Gameday, "f1", "F1-07");
    await screen.findByRole("button", { name: "Registrar la decisión" });
    expect(screen.queryByLabelText("Comunicación del incidente")).toBeNull();
    for (const r of data.rubrica) expect(texto(), "la rúbrica reservada del game day se pintó").not.toContain(r);
    fireEvent.click(screen.getByLabelText(data.causas.find((c) => c.id === data.clave.causa)!.texto));
    fireEvent.click(screen.getByLabelText(`Evento ${data.clave.evidencia[0]! + 1}`));
    fireEvent.click(screen.getByLabelText(data.acciones.find((a) => a.id === data.clave.acciones_validas[0])!.texto));
    pulsar("Registrar la decisión");
    await screen.findByText(/Intentos: 1\./);
    expect(hayEntrega()).toBe(false);
    escribir("Comunicación del incidente", "aviso a las 10:00");
    pulsar("Registrar la comunicación");
    await waitFor(() => expect(hayEntrega()).toBe(true));
    vista.unmount();
    mount(env, Gameday, "f1", "F1-07");
    await screen.findByText(/Intentos: 1\./);
    expect(texto()).toContain("aviso a las 10:00");
    expect(await gates(env)).toEqual([]);
  });
});

describe("corregir lo ya registrado", () => {
  it("recupera la pasada guardada sin impedir que el alumno borre o sustituya el texto", async () => {
    const env = await createEnvelope();
    mount(env, Expediente, "expedientes", "SD-02");
    await screen.findByLabelText("Tu diseño");
    escribir("Tu diseño", "diseño uno");
    pulsar("Registrar la pasada 1");
    await screen.findByLabelText("Pasada 2: cambia una condición");
    const id = route("expedientes").cells.find((c) => c.code === "SD-02")!.id;
    await waitFor(() => expect(readDraft(id).artefacto?.["pasada-1"]).toBeUndefined());
    fireEvent.click(await screen.findByText("Corregir este paso"));
    expect(screen.getByLabelText("Tu diseño")).toHaveValue("diseño uno");
    escribir("Tu diseño", "");
    expect(screen.getByLabelText("Tu diseño")).toHaveValue("");
    escribir("Tu diseño", "nuevo diseño");
    pulsar("Registrar la pasada 1");
    await screen.findByText("nuevo diseño");
  });

  it("cambiar el apoyo conserva la solución y exige registrarla antes de pedir otra observación", async () => {
    const env = await createEnvelope();
    mount(env, Diagnostico, "diagnostico", "D1");
    await screen.findByLabelText("Tu respuesta");
    escribir("Tu respuesta", "mi solución");
    fireEvent.click(screen.getByLabelText("Independiente"));
    pulsar("Registrar la respuesta");
    await screen.findByText("Pedir observación");
    fireEvent.click(screen.getByLabelText("Con apoyo"));
    expect(screen.getByLabelText("Tu respuesta")).toHaveValue("mi solución");
    expect(screen.queryByText("Pedir observación")).toBeNull();
    pulsar("Registrar la respuesta");
    await screen.findByText("Pedir observación");
  });
});

describe("flujo proyecto (F2-01)", () => {
  it("pinta el proyecto y monta la misión completa", async () => {
    const env = await createEnvelope();
    mount(env, Proyecto, "f2", "F2-01");
    await screen.findByRole("button", { name: "Entregar" });
    const cell = route("f2").cells[0]!;
    expect(texto()).toContain(cell.proyecto!.titulo);
    expect(document.querySelector("[data-forge-enunciado]")?.textContent?.length).toBeGreaterThanOrEqual(200);
    expect(await gates(env)).toEqual([]);
  });
});

describe("flujo diagnostico (D1)", () => {
  it("no tiene apoyo por omisión, pide una observación y nunca domina ni entrega", async () => {
    const env = await createEnvelope();
    const vista = mount(env, Diagnostico, "diagnostico", "D1");
    await screen.findByLabelText("Tu respuesta");
    escribir("Tu respuesta", "mi solución");
    const registrar = () => screen.getByRole("button", { name: /registrar/i }) as HTMLButtonElement;
    fireEvent.click(registrar());
    expect((await env.events()).filter((e) => e.type === "evidence.recorded"), "se registró sin declarar el apoyo").toEqual([]);
    expect(screen.queryByRole("button", { name: "Pedir observación" })).toBeNull();
    fireEvent.click(screen.getByLabelText("Independiente"));
    fireEvent.click(registrar());
    fireEvent.click(await screen.findByRole("button", { name: "Pedir observación" }));
    await waitFor(() => expect(env.verdictCalls).toHaveLength(1));
    expect(env.verdictCalls[0]!.req).toMatchObject({ kind: "diagnostico", apoyo: "independiente" });
    expect(env.verdictCalls[0]!.req.artefactoEventIds).toHaveLength(1);
    expect(hayEntrega()).toBe(false);
    vista.unmount();
    mount(env, Diagnostico, "diagnostico", "D1");
    await screen.findByText("mi solución");
    expect((await env.events()).filter((e) => e.type === "mission.submitted" || e.type === "gate.evaluated")).toEqual([]);
  });
});
