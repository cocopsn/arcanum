"use client";
import { useState } from "react";
import type { ForgeItemOf } from "@/forge/bank/registry";
import { fnv1a, seededShuffle } from "@/forge/eval/prng";
import type { FlowProps } from "@/forge/ui/flow-contract";
import { BOTON, BOTON_PRINCIPAL, Paso } from "@/forge/ui/flows/mision-steps";
import { CampoArtefacto, MarcoArtefacto, registros, SinItem, useArtefacto } from "./artefacto";

// The `gameday` flow (design §9.3 p, §9.5): timeline → cause, evidence and actions, graded on this device against the
// reserved key → communication. The key is never painted: after deciding, only the counts are shown (CA-40).

type Gameday = ForgeItemOf<"gameday">["data"];

export function calificarGameday(data: Gameday, causa: string, evidencia: number[], acciones: string[]) {
  const { clave } = data;
  return {
    causaCorrecta: causa === clave.causa,
    evidenciaAcertada: evidencia.filter((i) => clave.evidencia.includes(i)).length,
    evidenciaDeLaClave: clave.evidencia.length,
    evidenciaDeMas: evidencia.filter((i) => !clave.evidencia.includes(i)).length,
    accionesValidas: acciones.filter((a) => clave.acciones_validas.includes(a)).length,
    accionesValidasDeLaClave: clave.acciones_validas.length,
    accionesPeligrosas: acciones.filter((a) => clave.acciones_peligrosas.includes(a)).length,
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
  const comunicacion = item ? registros(events, props.cellId, "gameday", "comunicacion", item.itemId).at(-1) : undefined;
  const adjunto = decision && comunicacion ? [decision.id, comunicacion.id] : null;
  const resultado = decision?.data.resultado as ReturnType<typeof calificarGameday> | undefined;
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
        resultado: calificarGameday(d, causa, evidencia, acciones),
        intento: decisiones.length + 1,
      },
    });
    if (ok) setRehacer(false);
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
            {resultado && !rehacer && (
              <div className="text-[13px]" data-forge-gameday-resultado="">
                <p>
                  Causa {resultado.causaCorrecta ? "correcta" : "incorrecta"} · evidencia {resultado.evidenciaAcertada} de {resultado.evidenciaDeLaClave} ({resultado.evidenciaDeMas} de más) · acciones
                  válidas {resultado.accionesValidas} de {resultado.accionesValidasDeLaClave} · acciones peligrosas {resultado.accionesPeligrosas}. Intento {String(decision!.data.intento ?? 1)}.
                </p>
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
              ayuda="Escribe aquí el aviso y el resto de lo que pide «Tu entregable»."
              onGuardar={(texto) => estado.registrar({ itemId: item.itemId, type: "gameday", phase: "comunicacion", data: { texto } })}
            />
          </>
        );
      }}
    </MarcoArtefacto>
  );
}
