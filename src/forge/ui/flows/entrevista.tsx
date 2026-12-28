"use client";
import { useState } from "react";
import { askSimulatedUser } from "@/forge/ai-port";
import type { ForgeItemOf } from "@/forge/bank/registry";
import { INTERVIEW_MAX_TURNS, interviewTurnPayload, interviewTurnsFrom } from "@/forge/interview-context";
import type { FlowProps } from "@/forge/ui/flow-contract";
import { BOTON_PRINCIPAL, CAMPO, Paso } from "@/forge/ui/flows/mision-steps";
import { CampoArtefacto, MarcoArtefacto, registros, SinItem, useArtefacto } from "./artefacto";

// The `entrevista` flow (design §9.4, §9.5): questions to the simulated user, then the memo of the item's
// «Entregable». The hidden facts of the sheet are NEVER painted: only what a persona answered (CA-40).

/** The turns are part of the judge's context: past this size no more questions are taken. */
const MAX_TRANSCRIPCION = 50_000;

export default function InterviewConsole(props: FlowProps) {
  const estado = useArtefacto(props);
  const [persona, setPersona] = useState("");
  const [busy, setBusy] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const items = typeof estado.banco === "object" ? estado.banco.items : [];
  const item = items.find((i): i is ForgeItemOf<"entrevista"> => i.type === "entrevista");
  const events = estado.events ?? [];
  const turnos = item ? interviewTurnsFrom(events, props.cellId, item.itemId) : [];
  const turnoIds = item ? registros(events, props.cellId, "entrevista", "turno", item.itemId).map((r) => r.id) : [];
  const memo = item ? registros(events, props.cellId, "entrevista", "memo", item.itemId).at(-1) : undefined;
  const adjunto = memo && turnos.length ? [...turnoIds, memo.id] : null;
  const pregunta = estado.borrador.pregunta ?? "";
  const lleno = turnos.length >= INTERVIEW_MAX_TURNS || JSON.stringify(turnos).length >= MAX_TRANSCRIPCION;
  const destinatario = persona || item?.data.personas[0]?.id || "";
  const nombre = (id?: string) => item?.data.personas.find((p) => p.id === id)?.nombre ?? id ?? "";

  async function preguntar() {
    if (!item || !pregunta.trim()) return;
    setBusy(true);
    setAviso(null);
    const req = { cellCode: props.cellCode, itemId: item.itemId, fase: "preguntas" as const, persona: destinatario, question: pregunta.trim() };
    const r = await askSimulatedUser(req);
    if (r.estado === "respuesta") {
      const { itemId, type, phase, data, source } = interviewTurnPayload(req, r);
      if (await estado.registrar({ itemId, type, phase, data, source })) estado.escribir("pregunta", "");
    } else setAviso(r.estado === "limite" ? `Demasiadas preguntas seguidas: espera ${r.reintentaEnS} s.` : r.motivo);
    setBusy(false);
  }

  return (
    <MarcoArtefacto props={props} estado={estado} flujo="entrevista" adjunto={adjunto}>
      {() =>
        !item ? (
          <SinItem />
        ) : (
          <>
            <Paso n={1} titulo="Entrevista" estado="abierto">
              <p className="whitespace-pre-wrap text-[13px]">{item.statement}</p>
              {turnos.map((t, i) => (
                <div key={i} className="text-[13px]">
                  <p className="whitespace-pre-wrap text-text-muted">Tú, a {nombre(t.persona)}: {t.q}</p>
                  <p className="whitespace-pre-wrap">{nombre(t.persona)}: {t.reply}</p>
                </div>
              ))}
              <label className="block text-[13px]">
                ¿A quién preguntas?
                <select className="mt-1 block min-h-11 w-full min-w-0 border border-[var(--forge-control)] bg-surface px-2" value={destinatario} onChange={(e) => setPersona(e.target.value)}>
                  {item.data.personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} · {p.rol}
                    </option>
                  ))}
                </select>
              </label>
              <textarea aria-label="Tu pregunta" className={CAMPO} value={pregunta} maxLength={1000} onChange={(e) => estado.escribir("pregunta", e.target.value)} />
              <button type="button" className={BOTON_PRINCIPAL} disabled={!pregunta.trim() || busy || lleno} onClick={() => void preguntar()}>
                {busy ? "Preguntando…" : "Preguntar"}
              </button>
              {lleno && <p role="status" className="text-[12px]">La sesión llegó a su límite de preguntas. Escribe tu entregable.</p>}
              {aviso && <p role="status" className="text-[12px]">{aviso}</p>}
            </Paso>
            <CampoArtefacto
              n={2}
              titulo="Tu memo"
              campo="memo"
              estado={estado}
              cerrado={turnos.length === 0}
              guardado={memo ? String(memo.data.texto ?? "") : undefined}
              boton="Registrar el memo"
              ayuda={<p className="whitespace-pre-wrap">{item.data.entregable}</p>}
              onGuardar={(texto) => estado.registrar({ itemId: item.itemId, type: "entrevista", phase: "memo", data: { texto } })}
            />
          </>
        )
      }
    </MarcoArtefacto>
  );
}
