"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useArcanum, useArcanumStore } from "@/app/providers";
import type { ArcanumEvent, Json } from "@/core/event";
import type { EvidenceRecordedPayload, ForgeEvidenceType } from "@/core/evidence";
import { FORGE_GOAL_ID } from "@/core/forge-verdict";
import type { ForgeBankItem } from "@/forge/bank/registry";
import { ensureForgeBank, loadForgeBankItems, loadForgeBankRubrics, type ForgeBankRubrics } from "@/forge/loaders";
import { forgeSiguientes } from "@/forge/model/cell-progress";
import { readDraft, writeDraft } from "@/forge/model/cell-work";
import type { ForgeCellData } from "@/forge/route-data";
import { closingMount, MISCONFIGURED_TEXT, PENDING_TEXT, type FlowProps } from "@/forge/ui/flow-contract";
import { BOTON, BOTON_PRINCIPAL, CAMPO, criteriosVisibles, Entregable, Paso } from "@/forge/ui/flows/mision-steps";
import { useActions } from "@/ui/use-actions";
import { FLOWS } from "./registry";

// THE COMMON PART of the flows whose artifact is the evidence (expediente, entrevista, gameday) and of the diagnostic.
// Every step is DERIVED FROM THE LOG (the last evidence of its phase), so closing or reloading loses nothing; what is not
// sent yet is a draft on this device. None of them asks for a gate verdict: the flow ends by mounting ForgeMission in
// artifact mode with the ids of its evidence (closing rule, flow-contract.ts).

export const MAX_CAMPO = 8_000;

export interface Registro {
  id: string;
  data: Record<string, unknown>;
}
export interface Banco {
  items: ForgeBankItem[];
  rubricas: ForgeBankRubrics | null;
}

/** The evidence of one phase of a cell's item, in log order. */
export function registros(events: readonly ArcanumEvent[], cellId: string, type: ForgeEvidenceType, phase: string, itemId: string): Registro[] {
  return events.flatMap((e) => {
    if (e.type !== "evidence.recorded" || e.module_id !== cellId) return [];
    const p = e.payload as unknown as EvidenceRecordedPayload;
    if (p.type !== type || p.phase !== phase || p.itemId !== itemId) return [];
    return [{ id: e.id, data: (p.data && typeof p.data === "object" ? p.data : {}) as Record<string, unknown> }];
  });
}

export function useArtefacto({ cellCode, cellId, route }: FlowProps) {
  const cell = route.cells.find((c) => c.code === cellCode) ?? null;
  const store = useArcanumStore();
  const readModel = useArcanum((s) => s.readModel);
  const { fire } = useActions();
  const [events, setEvents] = useState<ArcanumEvent[] | null>(null);
  const [banco, setBanco] = useState<Banco | "cargando" | "sin-banco">("cargando");
  const [borrador, setBorrador] = useState<Record<string, string>>(() => readDraft(cellId).artefacto ?? {});
  const [error, setError] = useState<string | null>(null);

  const releer = useCallback(async () => setEvents(await store.getState().getEvents()), [store]);
  useEffect(() => {
    void releer();
  }, [releer, readModel]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      let b = await loadForgeBankItems(cellCode);
      if (!b && (await ensureForgeBank(cellCode)).ok) b = await loadForgeBankItems(cellCode);
      const rubricas = b ? await loadForgeBankRubrics(cellCode) : null;
      if (alive) setBanco(b ? { items: b.items.filter((i) => !b!.pendientes.includes(i.itemId)), rubricas } : "sin-banco");
    })().catch(() => alive && setBanco("sin-banco"));
    return () => {
      alive = false;
    };
  }, [cellCode]);

  const escribir = useCallback(
    (campo: string, valor: string | undefined) => {
      setBorrador((prev) => {
        const next = { ...prev };
        // No draft: fall back to the saved answer. Empty string: the learner just erased it.
        if (valor === undefined) delete next[campo];
        else next[campo] = valor;
        writeDraft(cellId, { ...readDraft(cellId), artefacto: next });
        return next;
      });
    },
    [cellId],
  );

  /** Write one piece of the artifact; false when the log did not take it (the screen does not advance). */
  const registrar = useCallback(
    async (payload: Omit<EvidenceRecordedPayload, "outcome" | "source"> & { source?: EvidenceRecordedPayload["source"] }) => {
      const refs = { goalId: FORGE_GOAL_ID, moduleId: cellId };
      setError(null);
      try {
        await fire("evidence.recorded", { outcome: "registrado", source: "local", ...payload } as unknown as Json, refs);
      } catch {
        setError("No se pudo guardar en el log. No se avanzó.");
        return false;
      }
      await releer();
      if (store.getState().readModel.modules.find((m) => m.id === cellId)?.status === "idle") await fire("module.started", {}, refs).catch(() => {});
      return true;
    },
    [cellId, fire, releer, store],
  );

  return { cell, events, banco, borrador, escribir, registrar, error, readModel };
}

export type Artefacto = ReturnType<typeof useArtefacto>;

/** One text field of the artifact: an open step until it is in the log, then a done step that can be corrected. */
export function CampoArtefacto({
  n,
  titulo,
  ayuda,
  campo,
  guardado,
  anterior,
  cerrado,
  boton,
  estado,
  onGuardar,
  children,
}: {
  n: number;
  titulo: string;
  ayuda: ReactNode;
  campo: string;
  /** the text already in the log */
  guardado: string | undefined;
  /** Last answer when a changed decision or declaration requires a fresh registration. */
  anterior?: string;
  cerrado?: boolean;
  boton: string;
  estado: Artefacto;
  onGuardar: (texto: string) => Promise<boolean>;
  children?: ReactNode;
}) {
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [busy, setBusy] = useState(false);
  if (cerrado) return <Paso n={n} titulo={titulo} estado="cerrado" />;
  const texto = estado.borrador[campo] ?? guardado ?? anterior ?? "";
  if (guardado !== undefined && !corrigiendo)
    return (
      <Paso n={n} titulo={titulo} estado="hecho">
        {children}
        <p className="whitespace-pre-wrap break-words text-[13px]">{guardado}</p>
        <button type="button" className={BOTON} onClick={() => setCorrigiendo(true)}>
          Corregir este paso
        </button>
      </Paso>
    );
  return (
    <Paso n={n} titulo={titulo} estado="abierto">
      {children}
      <div className="text-[12px] text-text-muted">{ayuda}</div>
      <textarea aria-label={titulo} className={CAMPO} value={texto} readOnly={busy} maxLength={MAX_CAMPO} onChange={(e) => estado.escribir(campo, e.target.value)} />
      <p className="text-[12px] text-text-muted">{texto.length} de {MAX_CAMPO} caracteres</p>
      <button
        type="button"
        className={BOTON_PRINCIPAL}
        disabled={!texto.trim() || texto.length > MAX_CAMPO || busy}
        onClick={() => {
          setBusy(true);
          void onGuardar(texto).then((ok) => {
            setBusy(false);
            if (!ok) return;
            estado.escribir(campo, undefined);
            setCorrigiendo(false);
          });
        }}
      >
        {boton}
      </button>
    </Paso>
  );
}

/** The frame: the deliverable and how it is judged on top, the steps, and ForgeMission once the artifact is complete. */
export function MarcoArtefacto({
  props,
  estado,
  flujo,
  adjunto,
  children,
}: {
  props: FlowProps;
  estado: Artefacto;
  flujo: "expediente" | "entrevista" | "gameday";
  /** ids of the evidence that is the artifact; null while it is incomplete */
  adjunto: string[] | null;
  children: (banco: Banco) => ReactNode;
}) {
  const { cell, banco, events, readModel, error } = estado;
  const entregada = !!events?.some((e) => e.type === "mission.submitted" && e.module_id === props.cellId);
  const closing = adjunto && cell ? closingMount(cell.compuerta, adjunto) : null;
  const Mission = FLOWS.mision;
  return (
    <section data-forge-flow={flujo} data-cell={props.cellCode} aria-label={`Entrega de ${props.cellCode}`} className="space-y-3 text-text">
      {!cell ? (
        <p role="alert">{MISCONFIGURED_TEXT}</p>
      ) : banco === "cargando" || !events ? (
        <p role="status">Cargando el banco de la celda…</p>
      ) : banco === "sin-banco" ? (
        <p role="status">Falta el banco de la ruta en este dispositivo: descárgalo.</p>
      ) : (
        <>
          <EntregableArtefacto cell={cell} banco={banco} siguientes={forgeSiguientes(readModel, props.cellId)} completo={!!adjunto} entregada={entregada} />
          {children(banco)}
          {closing ? (
            <Mission {...props} kind={closing.kind} attachments={closing.attachments} />
          ) : (
            <p className="text-[12px] text-text-muted">Cuando completes los pasos se abre la entrega y el veredicto.</p>
          )}
        </>
      )}
      {error && <p role="alert" className="text-[13px]">✕ {error}</p>}
      {!props.embebido && <button type="button" className={BOTON} onClick={props.onClose}>Cerrar</button>}
    </section>
  );
}

function EntregableArtefacto({ cell, banco, siguientes, completo, entregada }: { cell: ForgeCellData; banco: Banco; siguientes: string[]; completo: boolean; entregada: boolean }) {
  return (
    <Entregable
      cell={cell}
      enunciado={banco.rubricas?.enunciado}
      donde="en los pasos de abajo: juntos son tu entregable. Después completas la defensa y pides el veredicto."
      rubrica={criteriosVisibles(cell, banco.rubricas, banco.items, { artefacto: completo, entregada })}
      siguientes={siguientes}
    >
      <p><span className="forge-label text-[12px]">Defensa: </span>{cell.ficha.defensa}</p>
    </Entregable>
  );
}

export function SinItem() {
  return <p role="status">{PENDING_TEXT}</p>;
}
