"use client";

// The cell's expediente (design §14.5), painted inside TopicDetailSheet for a Forge cell. It is assembled ONLY from
// the route fiche (routes/*.json): it never reads pilots.json, so the reserved content of a pilot (hidden facts of
// an interview, a reserved variation) is never painted before its event (D12, CA-40). Every state is text + glyph.
import { useCallback, useEffect, useState } from "react";
import { useArcanum, useArcanumStore } from "@/app/providers";
import type { ArcanumEvent } from "@/core/event";
import { isMastered, prereqsOf } from "@/core/roadmap";
import { FORGE_SPINE } from "@/lib/spines-forge";
import { forgeCodeForCellId } from "@/forge/ids";
import { bankHasGiro, ensureForgeBank, ensureForgeBook, loadForgeBankItems, loadForgeBankRubrics, loadForgeRoute, type EnsureResult } from "@/forge/loaders";
import { forgeCellProgress, hasForgeFlow } from "@/forge/model/cell-progress";
import { ForgeEvaluations } from "@/forge/ui/ForgeEvaluations";
import { ForgeMedia } from "@/forge/ui/ForgeMedia";
import { forgeCellState } from "@/forge/model/console-stats";
import { FLOWS } from "@/forge/ui/flows/registry";
import { closingMount, type FlowProps } from "@/forge/ui/flow-contract";
import type { ForgeFlujo } from "@/forge/route-data";
import type { ForgeCellData, ForgeRouteData } from "@/forge/route-data";
import labels from "@/forge/data/labels.json";
import { getBookForModule, type BookRow } from "@/lib/book-store";
import { BookReader } from "@/ui/books/BookReader";
import { Glyph } from "@/forge/ui/glyphs";

const NATURALEZA: Record<string, string> = { a_mano: "a mano", delegable: "delegable", mixto: "mixto" };
const ACCESO: Record<string, string> = {
  publico: "",
  cuenta: labels.cuenta,
  instancia: "Requiere una instancia de Foundry",
  pago: "De pago",
};

type BookState = { kind: "cargando" } | EnsureResult;

export function ForgeCellPanel({ moduleId, onTutor, onCodigo }: { moduleId: string; onTutor?: () => void; onCodigo?: (codigo: boolean) => void }) {
  const readModel = useArcanum((s) => s.readModel);
  const store = useArcanumStore();
  const code = forgeCodeForCellId(moduleId);
  const spineCell = FORGE_SPINE.cells.find((c) => c.id === moduleId);
  const slug = spineCell?.pathSlug ?? FORGE_SPINE.paths[0]!.slug;
  const [route, setRoute] = useState<ForgeRouteData | null | "cargando">("cargando");
  const [book, setBook] = useState<BookState>({ kind: "cargando" });
  const [row, setRow] = useState<BookRow | null>(null);
  const [reading, setReading] = useState(false);
  const [events, setEvents] = useState<ArcanumEvent[] | null>(null);
  const [tieneGiro, setTieneGiro] = useState(false);
  const [bankNote, setBankNote] = useState<string | null>(null);
  // for a sealed cell: whether each pending previous cell has a challenge (unknown until its bank is read)
  const [previaGiro, setPreviaGiro] = useState<Record<string, boolean>>({});
  // why a queued verdict is still waiting, as the queue drain reported it
  const [motivos, setMotivos] = useState<ReadonlyMap<string, string>>(new Map());
  const byId = new Map(readModel.modules.map((m) => [m.id, m]));
  const sealed = forgeCellState(byId.get(moduleId), readModel, byId) === "sellado";

  useEffect(() => {
    let cancel = false;
    void store.getState().getEvents().then(async (all) => {
      if (cancel) return;
      setEvents(all);
      if (readModel.pendingAi.some((x) => x.kind === "forge")) {
        const { forgeQueueMotivos } = await import("@/forge/ai-drain");
        if (!cancel) setMotivos(new Map(forgeQueueMotivos));
      }
    });
    return () => {
      cancel = true;
    };
  }, [store, readModel]);

  // the bank goes to the device before any flow reads its items (§6.3); a failure keeps its reason visible
  useEffect(() => {
    if (!code) return;
    let cancel = false;
    void (async () => {
      const r = await ensureForgeBank(code);
      const bank = await loadForgeBankItems(code);
      const rubrics = bank ? await loadForgeBankRubrics(code) : null;
      if (cancel) return;
      setBankNote(r.ok || r.reason === "desconocido" ? null : r.reason === "invalido" ? "Banco inválido en esta versión" : "Banco no descargado · requiere conexión una vez");
      setTieneGiro(bankHasGiro(bank));
      onCodigo?.(!!rubrics?.codigo);
    })();
    return () => {
      cancel = true;
    };
    // onCodigo is a state setter of the sheet
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  useEffect(() => {
    let cancel = false;
    void loadForgeRoute(slug).then((r) => {
      if (!cancel) setRoute(r);
    });
    return () => {
      cancel = true;
    };
  }, [slug]);

  const prepareBook = useCallback(() => {
    if (!code) return () => {};
    let cancel = false;
    setBook({ kind: "cargando" });
    // every opening calls ensureForgeBook (a deploy that changes the book reaches the device, §6.2)
    void ensureForgeBook(code, readModel).then(async (r) => {
      if (cancel) return;
      setBook(r);
      if (r.ok) {
        const b = await getBookForModule(moduleId);
        if (!cancel) setRow(b);
      }
    });
    return () => {
      cancel = true;
    };
    // readModel only matters for the diagnostic guard; re-running on every fold would refetch needlessly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, moduleId]);
  useEffect(() => prepareBook(), [prepareBook]);

  const previas = sealed
    ? prereqsOf(moduleId, readModel.edges)
        .map((id) => byId.get(id))
        .filter((m): m is NonNullable<typeof m> => !!m && !m.archived && !isMastered(m))
    : [];
  const previasIds = previas.map((m) => m.id).join(",");

  useEffect(() => {
    let cancel = false;
    for (const id of previasIds.split(",").filter(Boolean)) {
      const previaCode = forgeCodeForCellId(id);
      if (!previaCode) continue;
      void (async () => {
        await ensureForgeBank(previaCode);
        const bank = await loadForgeBankItems(previaCode);
        if (!cancel && bank) setPreviaGiro((known) => ({ ...known, [id]: bankHasGiro(bank) }));
      })();
    }
    return () => {
      cancel = true;
    };
  }, [previasIds]);

  if (!code) return null;
  const cell: ForgeCellData | undefined = route && route !== "cargando" ? route.cells.find((c) => c.code === code) : undefined;

  const progress = cell && events ? forgeCellProgress(readModel, events, cell, { tieneGiro, motivos }) : null;
  const dominada = progress?.paso === "dominada";
  const flujo = !!cell && !sealed && hasForgeFlow(cell.flujo);
  return (
    <section className="mt-3 space-y-3" aria-label={`Expediente ${code}`} data-forge-cell-panel={code}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="forge-label border border-[var(--forge-text)] px-1.5 py-0.5 text-[11px] text-text">{code}</span>
        {route && route !== "cargando" && <span className="forge-label text-[11px] text-text-muted">{route.name}</span>}
      </div>

      {route === "cargando" && <p className="text-[12px] text-text-muted">Cargando la ficha…</p>}
      {route === null && (
        <p className="border border-dashed border-[var(--forge-control)] p-2 text-[12px] text-text-muted">
          <Glyph name="cross" size={10} className="mr-1 inline-block" />
          La ficha de esta ruta no se pudo cargar en este dispositivo · requiere conexión una vez.
        </p>
      )}

      {/* state and what is missing */}
      {sealed ? (
        <div className="border border-dashed border-[var(--forge-control)] p-3 text-[13px] text-text" data-forge-sellada="">
          <p className="forge-label text-[12px]">⊘ Territorio sellado</p>
          {previas.map((p) => {
            const previa = route && route !== "cargando" ? route.cells.find((c) => c.id === p.id) : undefined;
            const falta = previa && events && p.id in previaGiro ? forgeCellProgress(readModel, events, previa, { tieneGiro: previaGiro[p.id], motivos }).falta : [];
            return (
              <div key={p.id} className="mt-2">
                <p>Se abre cuando «{p.title}» tenga un veredicto aprobado.</p>
                {falta.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-text-muted">
                    {falta.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      ) : progress ? (
        <div className="border border-[var(--forge-control)] p-3 text-[13px] text-text" data-forge-estado={progress.paso}>
          <p className="forge-label text-[12px]">
            {progress.paso === "observacion" ? (progress.falta.length ? "Diagnóstico" : "Observación recibida") : dominada ? "✓ Dominada" : "No dominada"}
          </p>
          {dominada && <p>Ya se abrió: {progress.siguientes.join(" · ") || "era la última celda de su ruta"}.</p>}
          {flujo && progress.falta[0] && <p>Lo siguiente: {progress.falta[0]}.</p>}
          {progress.paso === "reprobado" && flujo && (
            <button
              type="button"
              className="forge-correction-link mt-2 min-h-11 w-full border border-[var(--forge-control)] px-3"
              onClick={(e) => {
                const panel = e.currentTarget.closest("[data-forge-cell-panel]");
                const target = panel?.querySelector<HTMLElement>("[data-forge-correct], [data-forge-flow='mision'] form textarea");
                target?.focus();
                target?.scrollIntoView({ block: "center" });
              }}
            >
              Ir a la corrección
            </button>
          )}
          {!dominada && !flujo && progress.falta.map((f) => <p key={f}>{f}.</p>)}
        </div>
      ) : null}

      {!sealed && <ForgeMedia key={code} mediaKey={code} level="lección" />}
      {/* the cell's flow (§5.2, §9.5), right here: never on a sealed cell (fail-closed fog-of-war) */}
      {bankNote && <p className="text-[12px] text-text-muted">{bankNote}</p>}
      {flujo && cell && route && route !== "cargando" && (
        <FlowHost
          key={moduleId}
          flujo={cell.flujo}
          // the `mision` flow opened straight from the cell closes the cell's own gate (§9.5 closing rule)
          props={{ cellCode: code, cellId: moduleId, route, readModel, kind: cell.flujo === "mision" ? closingMount(cell.compuerta)?.kind : undefined, onClose: () => {}, embebido: true, onTutor }}
        />
      )}

      {/* a cell without a working flow still says what it asks for */}
      {cell && !flujo && (
        <>
          <Field label="Misión" text={cell.ficha.mision} />
          <Field label="Defensa" text={cell.ficha.defensa} />
        </>
      )}

      {/* the book of the cell (§6.2): lazy per route, every state named */}
      <div className="border border-[rgba(255,255,255,0.12)] p-3" data-forge-book-state={"kind" in book ? book.kind : book.ok ? "ok" : book.reason}>
        <div className="forge-label text-[10px] text-text-muted">Libro</div>
        {"kind" in book ? (
          <p className="mt-1 text-[12px] text-text-muted">Buscando el libro…</p>
        ) : book.ok ? (
          <button
            type="button"
            disabled={!row}
            onClick={() => setReading(true)}
            className="mt-1 min-h-11 w-full border border-[var(--forge-text)] px-3 text-[13px] text-text disabled:opacity-60"
          >
            <Glyph name="enter" size={11} className="mr-1.5 inline-block" />
            Leer el libro{row ? ` · ${row.title}` : ""}
          </button>
        ) : book.reason === "desconocido" ? (
          <p className="mt-1 text-[12px] text-text-muted">Libro pendiente</p>
        ) : book.reason === "no-descargado" ? (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <p className="text-[12px] text-text-muted">Libro no descargado · requiere conexión una vez</p>
            <button type="button" onClick={() => prepareBook()} className="min-h-11 border border-[var(--forge-control)] px-3 text-[12px] text-text">
              Reintentar
            </button>
          </div>
        ) : book.reason === "formato" ? (
          <p className="mt-1 text-[12px] text-text-muted">
            <Glyph name="cross" size={10} className="mr-1 inline-block" />
            Libro dañado en esta versión
          </p>
        ) : (
          <p className="mt-1 text-[12px] text-text-muted">La lectura se abre después de tu primer intento</p>
        )}
      </div>

      {cell && (
        <details className="border border-[rgba(255,255,255,0.12)] p-3" data-forge-contexto="">
          <summary className="min-h-11 cursor-pointer text-[13px] text-text">Contexto de la celda</summary>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              <Chip>naturaleza · {NATURALEZA[cell.naturaleza.valor] ?? cell.naturaleza.valor}</Chip>
              <Chip>{cell.alcance === "local+nativa" ? labels.alcance.localNativa : labels.alcance.local}</Chip>
              {cell.requireEnglish && <Chip>en inglés</Chip>}
            </div>
            {route && route !== "cargando" && route.header.entradaRecomendada.length > 0 && (
              <p className="text-[12px] text-text-muted">
                <span className="forge-label mr-1 text-[10px]">Entrada recomendada</span>
                {route.header.entradaRecomendada.join(" · ")}
              </p>
            )}
            <Field label="Foco" text={cell.ficha.foco} />
            <Field label="Resultado" text={cell.ficha.resultado} />
            <Field label="Transferencia" text={cell.ficha.transferencia} />
            {cell.ficha.fuentes.length > 0 && (
              <div>
                <div className="forge-label text-[10px] text-text-muted">Fuentes</div>
                <ul className="mt-0.5 space-y-1">
                  {cell.ficha.fuentes.map((f, i) => (
                    <li key={`${f.url}-${i}`} className="text-[12px] leading-snug">
                      <a href={f.url} target="_blank" rel="noopener noreferrer" className="break-words text-text underline underline-offset-2">
                        {f.etiqueta || f.url}
                      </a>
                      {ACCESO[f.acceso] && <span className="ml-1 text-[11px] text-text-muted">· {ACCESO[f.acceso]}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {cell.usadoEn && cell.usadoEn.length > 0 && (
              <p className="text-[12px] text-text-muted">
                <span className="forge-label mr-1 text-[10px]">Usado en</span>
                {cell.usadoEn.join(" · ")}
              </p>
            )}
          </div>
        </details>
      )}

      {cell && !sealed && (
        <details className="border border-[rgba(255,255,255,0.12)] p-3" data-forge-evaluations={code}>
          <summary className="min-h-11 cursor-pointer text-[13px] text-text">Práctica opcional</summary>
          <p className="text-[12px] text-text-muted">No cuenta para dominar la celda.</p>
          <ForgeEvaluations code={code} cellId={moduleId} readModel={readModel} sinCalentamiento={flujo && (cell.flujo === "mision" || cell.flujo === "proyecto")} />
        </details>
      )}

      {reading && row && <BookReader book={row} onClose={() => setReading(false)} />}
    </section>
  );
}

function FlowHost({ flujo, props }: { flujo: ForgeFlujo; props: FlowProps }) {
  const Flow = FLOWS[flujo];
  return (
    <div className="border border-[var(--forge-control)] p-3" data-forge-flow={flujo}>
      <Flow {...props} />
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="forge-label border border-[var(--forge-control)] px-1.5 py-0.5 text-[10px] text-text-muted">{children}</span>;
}

function Field({ label, text }: { label: string; text?: string }) {
  if (!text) return null;
  return (
    <div>
      <div className="forge-label text-[10px] text-text-muted">{label}</div>
      <p className="mt-0.5 whitespace-pre-line text-[13px] leading-snug text-text">{text}</p>
    </div>
  );
}
