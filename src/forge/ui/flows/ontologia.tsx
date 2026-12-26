"use client";

import { useEffect, useState } from "react";
import { useArcanum, useArcanumStore } from "@/app/providers";
import { ensureForgeBank, loadForgeBankItems, loadForgeBankRubrics, type ForgeBankRubrics } from "@/forge/loaders";
import type { ForgeBankItem } from "@/forge/bank/registry";
import { forgeSiguientes } from "@/forge/model/cell-progress";
import { closingMount, PENDING_TEXT, type FlowProps } from "@/forge/ui/flow-contract";
import { OntologyEditor, type OntologyItem } from "@/forge/ui/OntologyEditor";
import { criteriosVisibles, Entregable } from "@/forge/ui/flows/mision-steps";
import { FLOWS } from "./registry";

// ONTOLOGY FORGE, the `ontologia` flow of P2-01, P2-02, P2-03, P2-05 and P2-08 (design §9.3 l, §9.5). The learner models
// the brief; with ZERO structural findings «Entregar el modelo» writes the evidence phase "modelo" and, once it is in the
// log, the flow ends by mounting the `mision` flow of the registry in ARTIFACT mode with kind = cell.compuerta and
// attachments.eventIds = [that evidence] (closing rule, flow-contract.ts). This flow NEVER asks for a verdict: only
// ForgeMission does, after the delivery with apoyo and the giro. The deliverable stays on top in both phases, and once the
// log has a mission.submitted of the cell, reopening goes straight to the delivery, where the verdict is.

type Load = { estado: "cargando" } | { estado: "sin-banco" } | { estado: "pendiente" } | { estado: "sin-item" } | { estado: "listo"; item: OntologyItem };

export default function OntologyForge(props: FlowProps) {
  const { cellCode, cellId, route, onClose } = props;
  const cell = route.cells.find((c) => c.code === cellCode) ?? null;
  const [load, setLoad] = useState<Load>({ estado: "cargando" });
  const [mission, setMission] = useState<string | null>(null);
  const [banco, setBanco] = useState<{ rubricas: ForgeBankRubrics | null; items: ForgeBankItem[] }>({ rubricas: null, items: [] });
  // null until the log is read: was the mission of this cell already delivered?
  const [entregada, setEntregada] = useState<boolean | null>(null);
  const store = useArcanumStore();
  const readModel = useArcanum((s) => s.readModel);
  // one ontology item per cell: the last delivered model is the artifact, even while the bank is still loading
  const delivered = useArcanum((s) => s.readModel.evidence.filter((e) => e.moduleId === cellId && e.type === "ontologia" && e.phase === "modelo").at(-1)?.id ?? null);

  useEffect(() => {
    let alive = true;
    void store.getState().getEvents().then((all) => {
      if (alive) setEntregada(all.some((e) => e.type === "mission.submitted" && e.module_id === cellId));
    });
    return () => {
      alive = false;
    };
  }, [store, cellId]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      let r = await loadForgeBankItems(cellCode);
      if (!r && (await ensureForgeBank(cellCode)).ok) r = await loadForgeBankItems(cellCode);
      if (!alive) return;
      if (!r) return setLoad({ estado: "sin-banco" });
      const rubricas = await loadForgeBankRubrics(cellCode);
      if (!alive) return;
      setBanco({ rubricas, items: r.items });
      const item = r.items.find((i): i is OntologyItem => i.type === "ontologia");
      if (item) return setLoad({ estado: "listo", item });
      setLoad(r.pendientes.length ? { estado: "pendiente" } : { estado: "sin-item" });
    })().catch(() => alive && setLoad({ estado: "sin-banco" }));
    return () => {
      alive = false;
    };
  }, [cellCode]);

  const adjunto = mission ?? (entregada ? delivered : null);
  const closing = adjunto && cell ? closingMount(cell.compuerta, [adjunto]) : null;
  const Mission = FLOWS.mision;

  const caso = load.estado === "listo" && (
    <>
      <p className="forge-label text-[12px]">El caso a modelar</p>
      <p className="text-[12px] text-text-muted">Es un caso inventado para esta celda, no tu proyecto: modélalo tal como está.</p>
      <p style={{ whiteSpace: "pre-wrap" }}>{load.item.statement}</p>
      <OntologyEditor item={load.item} cellId={cellId} onDelivered={(id) => setMission(id)} deliverLabel="Entregar el modelo" />
    </>
  );

  return (
    <section data-forge-flow="ontologia" data-cell={cellCode} aria-label={`Ontology Forge · ${cellCode}`} className="space-y-3 text-text">
      <p style={{ fontFamily: "ui-monospace, monospace", fontSize: "0.7rem", letterSpacing: "0.14em", textTransform: "uppercase", color: "#b9b9b9" }}>
        Ontology Forge · {cellCode}
      </p>
      {cell && (
        <Entregable
          cell={cell}
          donde="aquí. Primero modelas el caso en el editor y pulsas «Entregar el modelo»; después completas la entrega y pides el veredicto."
          enunciado={banco.rubricas?.enunciado}
          rubrica={criteriosVisibles(cell, banco.rubricas, banco.items, { artefacto: !!closing, entregada: !!entregada })}
          siguientes={forgeSiguientes(readModel, cellId)}
        >
          {cell.ficha.defensa && (
            <p><span className="forge-label text-[12px]">Defensa: </span>{cell.ficha.defensa}</p>
          )}
        </Entregable>
      )}
      {entregada === null ? (
        <p role="status">Cargando tu avance…</p>
      ) : closing ? (
        <>
          <Mission {...props} kind={closing.kind} attachments={closing.attachments} />
          {caso && (
            <details className="border border-[var(--forge-control)] p-3" data-forge-modelo="">
              <summary className="min-h-11 cursor-pointer text-[13px]">El caso y tu modelo (revisar o corregir)</summary>
              <p className="text-[12px] text-text-muted">Para que cuente un modelo corregido, entrégalo aquí antes de pedir el veredicto. Si ya tienes veredicto, después pulsa «Corregir y volver a entregar».</p>
              {caso}
            </details>
          )}
        </>
      ) : (
        <>
          {load.estado === "cargando" && <p role="status">Cargando el banco de la celda…</p>}
          {load.estado === "sin-banco" && <p role="status">Falta el banco de la ruta en este dispositivo: descárgalo para modelar.</p>}
          {(load.estado === "pendiente" || load.estado === "sin-item") && <p role="status">{PENDING_TEXT}</p>}
          {caso}
          {load.estado === "listo" && delivered && (
            <button type="button" onClick={() => setMission(delivered)} style={{ background: "#2f3234", color: "#ffffff", border: "1px solid #9b9b9b", padding: "0.35rem 0.7rem", minHeight: 44 }}>
              Continuar a la entrega de la misión con el modelo entregado
            </button>
          )}
        </>
      )}
      {!props.embebido && !closing && (
        <button type="button" onClick={onClose}>
          Cerrar
        </button>
      )}
    </section>
  );
}
