"use client";
import { closingMount, MISCONFIGURED_TEXT, type FlowProps } from "@/forge/ui/flow-contract";
import { BOTON } from "@/forge/ui/flows/mision-steps";
import { FLOWS } from "./registry";

// The `proyecto` flow (F2-01…F2-06, design §9.5): the project of the master program, verbatim, and ForgeMission in
// full mode, which shows the deliverable, takes it and asks for the verdict.

export default function ProjectPanel(props: FlowProps) {
  const cell = props.route.cells.find((c) => c.code === props.cellCode) ?? null;
  const closing = cell ? closingMount(cell.compuerta) : null;
  const Mission = FLOWS.mision;
  return (
    <section data-forge-flow="proyecto" data-cell={props.cellCode} aria-label={`Proyecto ${props.cellCode}`} className="space-y-3 text-text">
      {!cell || !closing ? (
        <p role="alert">{MISCONFIGURED_TEXT}</p>
      ) : (
        <>
          {cell.proyecto && (
            <details className="space-y-2 border border-[var(--forge-control)] p-3 text-[13px] leading-snug" data-forge-proyecto="">
              <summary className="forge-label min-h-11 cursor-pointer text-[12px]">Ver caso completo · {cell.proyecto.titulo}</summary>
              {cell.proyecto.campos.map((c) => (
                <div key={c.etiqueta}>
                  <p className="forge-label text-[12px] text-text-muted">{c.etiqueta}</p>
                  {c.texto && <p className="whitespace-pre-wrap">{c.texto}</p>}
                  {c.items && (
                    <ul className="list-disc pl-5">
                      {c.items.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </details>
          )}
          <Mission {...props} kind={closing.kind} />
        </>
      )}
      {!props.embebido && <button type="button" className={BOTON} onClick={props.onClose}>Cerrar</button>}
    </section>
  );
}
