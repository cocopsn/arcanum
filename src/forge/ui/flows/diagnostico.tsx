"use client";
import { useState } from "react";
import type { ArcanumEvent } from "@/core/event";
import type { EvidenceRecordedPayload } from "@/core/evidence";
import { submitForgeVerdict, type ForgeApoyo } from "@/forge/ai-port";
import { FORGE_PASS_SCORE } from "@/core/forge-verdict";
import { CAPACIDAD } from "@/forge/model/cell-progress";
import { MISCONFIGURED_TEXT, type FlowProps } from "@/forge/ui/flow-contract";
import { BOTON, BOTON_PRINCIPAL, criteriosVisibles, Paso } from "@/forge/ui/flows/mision-steps";
import { CampoArtefacto, registros, useArtefacto } from "./artefacto";

// The `diagnostico` flow (D1–D8): the statement of §13, the answer with the declared help, and an OBSERVATION judged as
// evidence (kind «diagnostico»). It has no gate: nothing here dominates a cell or unlocks another.

/** The last judged observation of the cell, read from the log (the read model truncates long data). */
function ultimaObservacion(events: readonly ArcanumEvent[], cellId: string): { ts: number; payload: EvidenceRecordedPayload } | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    const p = e.payload as unknown as EvidenceRecordedPayload;
    if (e.type !== "evidence.recorded" || e.module_id !== cellId || p.type !== "diagnostico") continue;
    if (p.phase === "respuesta") return null;
    if (p.phase === "veredicto" || p.phase === "invalida") return { ts: e.ts, payload: p };
  }
  return null;
}

export default function DiagnosticFlow(props: FlowProps) {
  const estado = useArtefacto(props);
  const { cell, events, banco, readModel } = estado;
  const itemId = `diagnostico-${props.cellCode.toLowerCase()}`;
  const respuesta = events ? registros(events, props.cellId, "diagnostico", "respuesta", itemId).at(-1) : undefined;
  const [elegido, setElegido] = useState<ForgeApoyo | null>(null);
  const [busy, setBusy] = useState(false);
  const [nota, setNota] = useState<string | null>(null);
  const apoyo = elegido ?? ((respuesta?.data.apoyo as ForgeApoyo | undefined) ?? null);
  const lista = !!respuesta && apoyo === respuesta.data.apoyo && estado.borrador.respuesta === undefined;
  const observacion = events ? ultimaObservacion(events, props.cellId) : null;
  const data = (observacion?.payload.data ?? {}) as { summary?: string; feedback?: string; questions?: string[]; motivo?: string };
  const enCola = readModel.pendingAi.some((p) => p.kind === "forge" && p.moduleId === props.cellId);

  async function pedir() {
    if (!respuesta) return;
    setBusy(true);
    setNota(null);
    const r = await submitForgeVerdict({ cellCode: props.cellCode, kind: "diagnostico", scope: "local", apoyo: respuesta.data.apoyo as ForgeApoyo, artefactoEventIds: [respuesta.id] });
    if (r.estado === "en-cola") setNota(`En cola: ${r.motivo}.`);
    else if (r.estado === "rechazado") setNota(`El envío no se pudo evaluar: ${r.detalle || r.error}.`);
    setBusy(false);
  }

  return (
    <section data-forge-flow="diagnostico" data-cell={props.cellCode} aria-label={`Diagnóstico ${props.cellCode}`} className="space-y-3 text-text">
      {!cell?.d ? (
        <p role="alert">{MISCONFIGURED_TEXT}</p>
      ) : !events || banco === "cargando" ? (
        <p role="status">Cargando…</p>
      ) : (
        <>
          <div className="space-y-2 border border-[var(--forge-control)] p-3 text-[13px] leading-snug" data-forge-entregable="">
            <p className="forge-label text-[12px]">Diagnóstico · {cell.d.minutos} minutos · no domina ni desbloquea celdas</p>
            <p className="whitespace-pre-wrap">{cell.d.enunciado}</p>
            {cell.d.aplicacion && <p className="text-text-muted">{cell.d.aplicacion}</p>}
            {banco !== "sin-banco" && (
              <>
                <p className="forge-label text-[12px]">Qué se observa</p>
                <ul className="list-disc pl-5">
                  {criteriosVisibles(cell, banco.rubricas, banco.items).map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <CampoArtefacto
            n={1}
            titulo="Tu respuesta"
            campo="respuesta"
            estado={estado}
            anterior={respuesta ? String(respuesta.data.texto ?? "") : undefined}
            guardado={lista ? String(respuesta.data.texto ?? "") : undefined}
            boton={apoyo ? "Registrar la respuesta" : "Declara cómo lo hiciste para registrar"}
            ayuda="Incluye tu resultado, el tiempo, las dudas y tu confianza antes de comprobar."
            onGuardar={async (texto) => (apoyo ? estado.registrar({ itemId, type: "diagnostico", phase: "respuesta", data: { texto, apoyo } }) : false)}
          >
            <fieldset className="text-[13px]">
              <legend>¿Cómo lo hiciste?</legend>
              <label className="mr-4 inline-flex min-h-11 items-center gap-2">
                <input type="radio" name="apoyo-diagnostico" checked={apoyo === "independiente"} onChange={() => setElegido("independiente")} /> Independiente
              </label>
              <label className="inline-flex min-h-11 items-center gap-2">
                <input type="radio" name="apoyo-diagnostico" checked={apoyo === "con_apoyo"} onChange={() => setElegido("con_apoyo")} /> Con apoyo
              </label>
            </fieldset>
          </CampoArtefacto>
          <Paso n={2} titulo="Observación" estado={lista ? "abierto" : "cerrado"}>
            {banco === "sin-banco" ? (
              <p role="status">Falta el banco de la ruta en este dispositivo: descárgalo para pedir la observación.</p>
            ) : (
              <button type="button" className={BOTON_PRINCIPAL} disabled={busy || enCola} onClick={() => void pedir()}>
                {busy ? "Evaluando…" : observacion?.payload.phase === "veredicto" ? "Pedir otra observación" : "Pedir observación"}
              </button>
            )}
            {enCola && !nota && <p role="status" className="text-[13px]">La observación está en cola.</p>}
            {nota && <p role="status" className="text-[13px]">{nota}</p>}
          </Paso>
          {observacion && (
            <div className="space-y-2 border border-[var(--forge-text)] p-3 text-[13px] leading-snug" data-forge-observacion="">
              <p className="forge-label text-[12px]">Observación (no desbloquea)</p>
              {observacion.payload.phase === "invalida" ? (
                <p>El envío no se pudo evaluar: {data.motivo}.</p>
              ) : (
                <>
                  <ul>
                    {(observacion.payload.verdict?.essential ?? []).map((c) => (
                      <li key={c}>{CAPACIDAD[c] ?? c}: {observacion.payload.verdict?.capabilities?.[c] ?? 0} de 4 (referencia: {FORGE_PASS_SCORE})</li>
                    ))}
                  </ul>
                  {data.summary && <p className="whitespace-pre-wrap">{data.summary}</p>}
                  {data.feedback && <p className="whitespace-pre-wrap break-words">{data.feedback}</p>}
                  {!!data.questions?.length && (
                    <ul className="list-disc pl-5">
                      {data.questions.map((q) => (
                        <li key={q}>{q}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
      {!props.embebido && <button type="button" className={BOTON} onClick={props.onClose}>Cerrar</button>}
    </section>
  );
}
