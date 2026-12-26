"use client";
import { useState } from "react";
import type { ForgeItemOf } from "@/forge/bank/registry";
import { fnv1a, seededShuffle } from "@/forge/eval/prng";
import type { FlowProps } from "@/forge/ui/flow-contract";
import { BOTON, BOTON_PRINCIPAL, Paso } from "@/forge/ui/flows/mision-steps";
import { CampoArtefacto, MarcoArtefacto, registros, SinItem, useArtefacto } from "./artefacto";

// The `gameday` flow (design §9.3 p, §9.5): timeline → cause, evidence and actions, graded on this device against the
// reserved key → communication. The key is never painted and neither is how close a decision came (CA-40): attempts
// are unlimited and ALL of them travel to the judge, which penalises guessing (CRITERIO_TANTEO).

type Gameday = ForgeItemOf<"gameday">["data"];

export const AVISO_INTENTOS =
  "Antes de decidir: el evaluador recibe todas tus decisiones, no sólo la última. Adivinar por tanteo cuenta en contra; si cambias de decisión, explica en la comunicación qué evidencia te hizo cambiar. No se muestran aciertos.";

export const AVISO_COMUNICACION = "Cambiaste la decisión: corrige la comunicación y regístrala otra vez para poder entregar.";

export function calificarGameday(data: Gameday, causa: string, evidencia: number[], acciones: string[]) {
  const { clave } = data;
  return {
    causaCorrecta: causa === clave.causa,
    evidenciaCompleta: clave.evidencia.every((i) => evidencia.includes(i)),
    evidenciaDeMas: evidencia.some((i) => !clave.evidencia.includes(i)),
    accionesValidasCompletas: clave.acciones_validas.every((a) => acciones.includes(a)),
    conAccionPeligrosa: acciones.some((a) => clave.acciones_peligrosas.includes(a)),
  };
}

export default function GamedayConsole(props: FlowProps) {
  const estado = useArtefacto(props);
  const [causa, setCausa] = useState("");
  const [evidencia, setEvidencia] = useState<number[]>([]);
  const [acciones, setAcciones] = useState<string[]>([]);
  const [rehacer, setRehacer] = useState(false);
  const items = typeof estado.banco === "object" ? estado.banco.items : [];
  const item = items.find((i): i is ForgeItemOf<"gameday"> => i.type === "gameday");
  const events = estado.events ?? [];
  const decisiones = item ? registros(events, props.cellId, "gameday", "decision", item.itemId) : [];
  const decision = decisiones.at(-1);
  const ultimaComunicacion = item ? registros(events, props.cellId, "gameday", "comunicacion", item.itemId).at(-1) : undefined;
  // a communication older than the last decision cannot explain it: it has to be recorded again (C3)
  const posicion = (id: string) => events.findIndex((e) => e.id === id);
  const atrasada = !!decision && !!ultimaComunicacion && posicion(ultimaComunicacion.id) < posicion(decision.id);
  const comunicacion = atrasada ? undefined : ultimaComunicacion;
  const adjunto = decision && comunicacion ? [...decisiones.map((x) => x.id), comunicacion.id] : null;
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

  async function decidir() {
    if (!item) return;
    const d = item.data;
    const texto = (xs: { id: string; texto: string }[], id: string) => xs.find((x) => x.id === id)?.texto ?? id;
    const ok = await estado.registrar({
      itemId: item.itemId,
      type: "gameday",
      phase: "decision",
      data: {
        causa: texto(d.causas, causa),
        evidencia: [...evidencia].sort((a, b) => a - b).map((i) => d.linea[i]!.texto),
        acciones: acciones.map((a) => texto(d.acciones, a)),
        // the short form of the decision: what travels for the earlier attempts
        ids: { causa, eventos: [...evidencia].sort((a, b) => a - b).map((i) => i + 1), acciones },
        resultado: calificarGameday(d, causa, evidencia, acciones),
        intento: decisiones.length + 1,
      },
    });
    if (!ok) return;
    setRehacer(false);
    // the earlier text comes back as the draft, to be corrected and recorded again
    if (ultimaComunicacion && !estado.borrador.comunicacion) estado.escribir("comunicacion", String(ultimaComunicacion.data.texto ?? ""));
  }

  return (
    <MarcoArtefacto props={props} estado={estado} flujo="gameday" adjunto={adjunto}>
      {() => {
        if (!item) return <SinItem />;
        const d = item.data;
        const orden = <T extends { id: string }>(xs: T[]) => seededShuffle(xs, fnv1a(props.cellCode));
        const casilla = "flex min-h-11 items-start gap-2 py-1 text-[13px]";
        return (
          <>
            <Paso n={1} titulo="Línea de tiempo y decisión" estado={decision && !rehacer ? "hecho" : "abierto"}>
              <p className="whitespace-pre-wrap text-[13px]">{item.statement}</p>
              <ol className="space-y-1 text-[13px]">
                {d.linea.map((e, i) => (
                  <li key={i}>
                    <span className="text-text-muted">{i + 1}. {String(e.t)} · {e.tipo} · {e.fuente}</span>
                    <br />
                    {e.texto}
                  </li>
                ))}
              </ol>
              {(!decision || rehacer) && (
                <>
                  <p className="text-[13px]" data-forge-gameday-aviso="">{AVISO_INTENTOS}</p>
                  <fieldset>
                    <legend className="forge-label text-[12px]">Causa</legend>
                    {orden(d.causas).map((c) => (
                      <label key={c.id} className={casilla}>
                        <input type="radio" name="causa" checked={causa === c.id} onChange={() => setCausa(c.id)} /> {c.texto}
                      </label>
                    ))}
                  </fieldset>
                  <fieldset>
                    <legend className="forge-label text-[12px]">Eventos que la sustentan</legend>
                    {d.linea.map((e, i) => (
                      <label key={i} className={casilla}>
                        <input type="checkbox" checked={evidencia.includes(i)} onChange={() => setEvidencia(toggle(evidencia, i))} /> Evento {i + 1}
                      </label>
                    ))}
                  </fieldset>
                  <fieldset>
                    <legend className="forge-label text-[12px]">Acciones que tomas</legend>
                    {orden(d.acciones).map((a) => (
                      <label key={a.id} className={casilla}>
                        <input type="checkbox" checked={acciones.includes(a.id)} onChange={() => setAcciones(toggle(acciones, a.id))} /> {a.texto}
                      </label>
                    ))}
                  </fieldset>
                  <button type="button" className={BOTON_PRINCIPAL} disabled={!causa || !evidencia.length || !acciones.length} onClick={() => void decidir()}>
                    Registrar la decisión
                  </button>
                </>
              )}
            </Paso>
            {decision && !rehacer && (
              <div className="text-[13px]" data-forge-gameday-resultado="">
                <p>Decisión registrada. Intentos: {decisiones.length}. El evaluador los recibe todos.</p>
                <button type="button" className={BOTON} onClick={() => setRehacer(true)}>
                  Volver a decidir
                </button>
              </div>
            )}
            <CampoArtefacto
              n={2}
              titulo="Comunicación del incidente"
              campo="comunicacion"
              estado={estado}
              cerrado={!decision}
              guardado={comunicacion ? String(comunicacion.data.texto ?? "") : undefined}
              boton="Registrar la comunicación"
              ayuda={atrasada ? AVISO_COMUNICACION : "Escribe aquí el aviso y el resto de lo que pide «Tu entregable»."}
              onGuardar={(texto) => estado.registrar({ itemId: item.itemId, type: "gameday", phase: "comunicacion", data: { texto } })}
            />
          </>
        );
      }}
    </MarcoArtefacto>
  );
}
