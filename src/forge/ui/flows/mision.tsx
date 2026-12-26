"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useArcanum, useArcanumStore } from "@/app/providers";
import { ENTREGA_KEYS, type ArcanumEvent, type EntregaKey, type Json } from "@/core/event";
import { FORGE_GOAL_ID } from "@/core/forge-verdict";
import { submitForgeVerdict, type ForgeApoyo, type ForgeScope, type ForgeSubmitResult } from "@/forge/ai-port";
import type { ForgeBankItem, ForgeItemOf } from "@/forge/bank/registry";
import { ensureForgeBank, loadForgeBankItems, loadForgeBankRubrics, type ForgeBankRubrics } from "@/forge/loaders";
import { CAPACIDAD, criterioCritico, forgeCellProgress } from "@/forge/model/cell-progress";
import { mencionaClinica, NO_APLICA, NOTA_CLINICA, readDraft, realEntrega, writeDraft } from "@/forge/model/cell-work";
import { missionConfigError, type FlowProps } from "@/forge/ui/flow-contract";
import PrediccionRunner from "@/forge/ui/exercises/PrediccionRunner";
import { VerdictPanel } from "@/forge/ui/VerdictPanel";
import { Atorado, AYUDA, BOTON, BOTON_PRINCIPAL, CAMPO, ETIQUETAS_SIN_CODIGO, Paso } from "@/forge/ui/flows/mision-steps";
import { getForgeRuntime, useActions } from "@/ui/use-actions";

// ForgeMission (design §8.3, §9.5): the ONLY component that asks for a gate verdict, in this fixed order:
// (1) the entrega in full or artifact mode, with `apoyo` WITHOUT a default value; (2) await mission.submitted
// { notes, entrega, apoyo } — it does not advance if the write fails; (3) the bank's giro is revealed only now,
// after the entrega (D12), and its answer is recorded; (4) «Pedir veredicto». Without the route's bank on this
// device nothing is graded (M2). The step is DERIVED FROM THE LOG, so closing or reloading loses nothing; what is
// not sent yet is kept as a draft on this device.

export const ENTREGA_LABELS: Record<EntregaKey, string> = {
  problema: "Problema",
  supuestos: "Supuestos",
  enfoque: "Enfoque",
  implementacion: "Implementación",
  pruebas: "Pruebas",
  complejidad: "Complejidad",
  fallos: "Fallos",
  herramientas: "Herramientas y ayuda utilizadas",
  defensa: "Defensa",
};
export const ARTEFACTO_TEXT = "ver el artefacto adjunto";
const ARTEFACTO_KEYS: EntregaKey[] = ["herramientas", "defensa"];
const SIN_CODIGO_KEYS: EntregaKey[] = ["enfoque", "defensa", "herramientas"];
const MAX_SECTION = 8_000;
const MAX_TOTAL = 40_000;
const MOTIVO_SIN_BANCO = "falta el banco de la ruta en este dispositivo: descárgalo";

type Bank = { items: ForgeBankItem[]; pendientes: string[]; rubricas: ForgeBankRubrics | null } | "cargando" | "sin-banco";

function resultText(r: ForgeSubmitResult): string {
  if (r.estado === "acunado") return "Veredicto registrado.";
  if (r.estado === "en-cola") return `En cola: ${r.motivo}. Encolar no abre nada; el veredicto real decide.`;
  return `El envío no se pudo evaluar: ${r.detalle || r.error}. Vuelve a entregar.`;
}

export default function ForgeMission({ cellCode, cellId, route, kind, attachments, onClose, embebido, onTutor }: FlowProps) {
  const { fire, logError, resolveError } = useActions();
  const store = useArcanumStore();
  const readModel = useArcanum((s) => s.readModel);
  const cell = route.cells.find((c) => c.code === cellCode) ?? null;
  const mode: "completo" | "artefacto" = kind === "mision" ? "completo" : "artefacto";
  const configError = cell ? missionConfigError(cell.compuerta, kind, mode, attachments) : "Este flujo no está bien configurado";
  useEffect(() => {
    if (configError) console.error(`ForgeMission ${cellCode}: ${configError} (kind=${String(kind)})`);
  }, [configError, cellCode, kind]);

  const [events, setEvents] = useState<ArcanumEvent[] | null>(null);
  const [motivos, setMotivos] = useState<ReadonlyMap<string, string>>(new Map());
  const [bank, setBank] = useState<Bank>("cargando");
  const [text, setText] = useState<Partial<Record<EntregaKey, string>>>({});
  const [giroTexto, setGiroTexto] = useState("");
  const [apoyo, setApoyo] = useState<ForgeApoyo | null>(null);
  const [scopeElegido, setScope] = useState<ForgeScope | null>(null);
  const [rehacer, setRehacer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ForgeSubmitResult | null>(null);
  const [busy, setBusy] = useState(false);
  const restored = useRef(false);

  useEffect(() => {
    // while an action runs, the screen keeps the step it started on; the action reloads the log itself
    if (busy) return;
    let alive = true;
    void (async () => {
      const all = await store.getState().getEvents();
      if (!alive) return;
      setEvents(all);
      if (readModel.pendingAi.some((p) => p.kind === "forge" && p.moduleId === cellId)) {
        const { forgeQueueMotivos } = await import("@/forge/ai-drain");
        if (alive) setMotivos(new Map(forgeQueueMotivos));
      }
    })();
    return () => {
      alive = false;
    };
  }, [store, readModel, cellId, busy]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      let b = await loadForgeBankItems(cellCode);
      if (!b) {
        const r = await ensureForgeBank(cellCode);
        if (r.ok) b = await loadForgeBankItems(cellCode);
      }
      const rubricas = b ? await loadForgeBankRubrics(cellCode) : null;
      if (alive) setBank(b ? { ...b, rubricas } : "sin-banco");
    })();
    return () => {
      alive = false;
    };
  }, [cellCode]);

  const usable = typeof bank === "object" ? bank.items.filter((i) => !bank.pendientes.includes(i.itemId)) : [];
  const giro = usable.find((i) => i.type === "giro") ?? null;
  const prediccion = usable.find((i): i is ForgeItemOf<"prediccion"> => i.type === "prediccion") ?? null;
  // without the bank it is unknown whether the cell is a code cell: all the sections are asked
  const codigo = bank === "sin-banco" || (typeof bank === "object" && !!bank.rubricas?.codigo);
  const progress = useMemo(
    () => (cell && events ? forgeCellProgress(readModel, events, cell, { tieneGiro: !!giro, motivos }) : null),
    [cell, events, readModel, giro, motivos],
  );

  // what the learner already sent (from the log) and what is not sent yet (from this device)
  const enviada = useMemo(() => {
    const p = progress?.entrega?.payload as { entrega?: unknown; apoyo?: ForgeApoyo } | undefined;
    const entrega = realEntrega(p?.entrega);
    for (const k of ENTREGA_KEYS) if (entrega[k] === ARTEFACTO_TEXT) delete entrega[k];
    return { entrega, apoyo: p?.apoyo ?? null };
  }, [progress?.entrega]);

  useEffect(() => {
    if (restored.current || !progress) return;
    restored.current = true;
    const draft = readDraft(cellId);
    setText({ ...enviada.entrega, ...draft.entrega });
    setGiroTexto(draft.giro ?? progress.giroRespuesta ?? "");
    setApoyo(enviada.apoyo);
  }, [progress, enviada, cellId]);

  const keys = useMemo<EntregaKey[]>(() => {
    if (mode === "artefacto") return ARTEFACTO_KEYS;
    if (codigo) return [...ENTREGA_KEYS];
    // an entrega already written in the 9 sections keeps every section that has real text
    const extra = ENTREGA_KEYS.filter((k) => !SIN_CODIGO_KEYS.includes(k) && enviada.entrega[k]);
    return [...SIN_CODIGO_KEYS, ...extra];
  }, [mode, codigo, enviada]);
  const etiqueta = (k: EntregaKey) => (mode === "completo" && !codigo ? ETIQUETAS_SIN_CODIGO[k] : undefined) ?? ENTREGA_LABELS[k];
  const ayuda = (k: EntregaKey) => {
    if (k === "defensa") return cell?.ficha.defensa ?? AYUDA[k];
    if (k === "enfoque" && mode === "completo" && !codigo) return `Responde a la misión: ${cell?.ficha.mision ?? ""}`;
    return AYUDA[k];
  };

  const nativa = cell?.alcance === "local+nativa";
  const scope: ForgeScope | null = nativa ? scopeElegido : "local";
  const total = keys.reduce((n, k) => n + (text[k]?.length ?? 0), 0);
  const filled = keys.every((k) => (text[k] ?? "").trim().length > 0);
  const tooLong = keys.some((k) => (text[k]?.length ?? 0) > MAX_SECTION) || total > MAX_TOTAL;
  const canSubmit = filled && !tooLong && apoyo !== null && scope !== null && !busy && bank !== "cargando";

  if (!cell || configError) {
    return (
      <section data-forge-flow="mision" data-cell={cellCode}>
        <p role="alert">{configError ?? "Este flujo no está bien configurado"}</p>
        {!embebido && <button type="button" className={BOTON} onClick={onClose}>Cerrar</button>}
      </section>
    );
  }
  if (!progress) return <p role="status" className="text-[12px] text-text-muted">Cargando tu avance…</p>;

  const refs = { goalId: FORGE_GOAL_ID, moduleId: cellId };
  const dominada = progress.paso === "dominada";
  const entregada = !!progress.entrega && !rehacer;
  const retoRespondido = entregada && (!giro || !!progress.giroRespuesta);
  const gate = readModel.gates.find((g) => g.moduleId === cellId);
  const gateVigente = gate && (dominada || (progress.entrega && gate.ts >= progress.entrega.ts)) ? gate : undefined;
  const nativeGate = readModel.nativeGates.find((g) => g.moduleId === cellId && progress.entrega && g.ts >= progress.entrega.ts);
  const pendiente = readModel.pendingAi.filter((p) => p.kind === "forge" && p.moduleId === cellId).at(-1);

  async function iniciar() {
    if (readModel.modules.find((m) => m.id === cellId)?.status === "idle") await fire("module.started", {}, refs);
  }
  function guardarBorrador(entrega: Partial<Record<EntregaKey, string>>, respuesta: string) {
    writeDraft(cellId, { entrega, giro: respuesta });
  }

  async function entregar() {
    if (!canSubmit || !apoyo) return;
    const relleno = mode === "completo" ? NO_APLICA : ARTEFACTO_TEXT;
    const entrega = Object.fromEntries(ENTREGA_KEYS.map((k) => [k, keys.includes(k) ? (text[k] ?? "") : relleno])) as Record<EntregaKey, string>;
    const notes = (mode === "completo" ? keys : ENTREGA_KEYS).map((k) => `## ${etiqueta(k)}\n\n${entrega[k]}`).join("\n\n");
    setBusy(true);
    setError(null);
    try {
      await fire("mission.submitted", { notes, entrega, apoyo } as unknown as Json, refs);
    } catch {
      setBusy(false);
      setError("No se pudo guardar la entrega en el log. No se avanzó.");
      return;
    }
    guardarBorrador({}, giroTexto);
    setEvents(await store.getState().getEvents());
    setRehacer(false);
    setResult(null);
    setBusy(false);
    await iniciar().catch(() => {});
  }

  async function responderGiro() {
    if (!giro || !giroTexto.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await fire(
        "evidence.recorded",
        { itemId: giro.itemId, type: "giro", phase: "respuesta", outcome: "registrado", source: "local", data: { respuesta: giroTexto } } as unknown as Json,
        refs,
      );
      guardarBorrador({}, "");
      setEvents(await store.getState().getEvents());
    } catch {
      setError("No se pudo guardar la respuesta al reto.");
    } finally {
      setBusy(false);
    }
  }

  async function pedirVeredicto() {
    if (!kind || !scope) return;
    setBusy(true);
    setError(null);
    const r = await submitForgeVerdict({
      cellCode,
      kind,
      scope,
      ...(attachments?.eventIds.length ? { artefactoEventIds: attachments.eventIds } : {}),
      ...(progress?.giroRespuesta ? { giroRespuesta: progress.giroRespuesta } : {}),
    });
    setResult(r);
    setBusy(false);
  }

  async function reintentar() {
    const rt = getForgeRuntime();
    if (!pendiente || !rt) return;
    setBusy(true);
    setResult(null);
    const { drainForgeItem, defaultDrainDeps, forgeQueueMotivos } = await import("@/forge/ai-drain");
    await drainForgeItem(pendiente, { ...defaultDrainDeps, events: rt.events, fire: rt.fire });
    setMotivos(new Map(forgeQueueMotivos));
    setBusy(false);
  }

  let n = 0;
  const bankReady = bank !== "cargando";

  return (
    <section data-forge-flow="mision" data-cell={cellCode} data-mode={mode} data-paso={progress.paso} aria-label={`Entrega de ${cellCode}`} className="space-y-3 text-text">
      {mode === "completo" ? (
        <header className="space-y-1 border border-[var(--forge-control)] p-3 text-[13px] leading-snug" data-forge-entregable="">
          <p className="text-[15px]"><span className="forge-label text-[12px]">Tu entregable: </span>{cell.ficha.mision}</p>
          <p><span className="forge-label text-[12px]">Dónde: </span>aquí, en el paso {prediccion ? 2 : 1}.</p>
          <div>
            <p className="forge-label text-[12px]">Cómo se juzga</p>
            <ul className="list-disc pl-5">
              {cell.capacidades.map((c) => (
                <li key={c}>{CAPACIDAD[c] ?? c}, al menos 3 de 4{cell.rastroCapacidades[c] ? `: ${cell.rastroCapacidades[c]}` : ""}</li>
              ))}
              {cell.criticas.map((k) => (
                <li key={k.id}>Condición obligatoria · {criterioCritico(cell, k.id)}</li>
              ))}
              {typeof bank === "object" && bank.rubricas?.mision.map((r, i) => <li key={`r${i}`}>{r}</li>)}
            </ul>
          </div>
          <p><span className="forge-label text-[12px]">Al aprobar se abre: </span>{progress.siguientes.join(" · ") || "nada más: es la última celda de su ruta"}</p>
        </header>
      ) : (
        <p className="forge-label text-[12px]">↳ {cellCode} · Entrega del artefacto</p>
      )}

      {mode === "completo" && prediccion && (
        <Paso n={++n} titulo="Calentamiento (opcional, no es tu entrega)" estado={readModel.evidence.some((e) => e.moduleId === cellId && e.itemId === prediccion.itemId) || entregada ? "hecho" : "abierto"}>
          {mencionaClinica(prediccion.statement) && (
            <p className="text-[12px] text-text-muted">Caso de ejemplo: una clínica. Sirve para calentar; tu entrega es sobre tu proyecto.</p>
          )}
          <div className="text-[13px] leading-snug [&_button]:min-h-11 [&_button]:border [&_button]:border-[var(--forge-control)] [&_button]:px-3 [&_label]:block [&_label]:py-1">
            <PrediccionRunner item={prediccion} cellCode={cellCode} cellId={cellId} readModel={readModel} onClose={onClose} sinCerrar onRegistrada={() => void iniciar().catch(() => {})} />
          </div>
        </Paso>
      )}

      {!dominada || progress.entrega ? (
        <Paso n={++n} titulo="Tu entrega" estado={entregada ? "hecho" : "abierto"}>
          {entregada ? (
            keys.map((k) => (
              <div key={k}>
                <p className="forge-label text-[12px] text-text-muted">{etiqueta(k)}</p>
                <p className="whitespace-pre-wrap break-words text-[13px]">{enviada.entrega[k] ?? (mode === "artefacto" ? ARTEFACTO_TEXT : "")}</p>
              </div>
            ))
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void entregar();
              }}
            >
              {mode === "artefacto" && <p className="text-[12px] text-text-muted">El artefacto del flujo ya está en el log y es la evidencia. Los otros siete apartados dicen «{ARTEFACTO_TEXT}».</p>}
              {keys.map((k) => (
                <div key={k} className="space-y-1">
                  <label htmlFor={`${cellId}-${k}`} className="block text-[13px] font-medium">{etiqueta(k)}</label>
                  <p className="text-[12px] text-text-muted">{ayuda(k)}</p>
                  <textarea
                    id={`${cellId}-${k}`}
                    aria-label={etiqueta(k)}
                    className={CAMPO}
                    value={text[k] ?? ""}
                    maxLength={MAX_SECTION + 1}
                    onChange={(e) => {
                      const next = { ...text, [k]: e.target.value };
                      setText(next);
                      guardarBorrador(next, giroTexto);
                    }}
                  />
                </div>
              ))}
              {total > 0 && <p className="text-[12px] text-text-muted">Borrador guardado en este dispositivo.</p>}
              <fieldset className="text-[13px]">
                <legend>¿Cómo lo hiciste?</legend>
                <label className="mr-4 inline-flex min-h-11 items-center gap-2">
                  <input type="radio" name="apoyo" value="independiente" checked={apoyo === "independiente"} onChange={() => setApoyo("independiente")} /> Independiente
                </label>
                <label className="inline-flex min-h-11 items-center gap-2">
                  <input type="radio" name="apoyo" value="con_apoyo" checked={apoyo === "con_apoyo"} onChange={() => setApoyo("con_apoyo")} /> Con apoyo
                </label>
              </fieldset>
              {nativa && (
                <fieldset className="text-[13px]">
                  <legend>Alcance de la evidencia</legend>
                  <label className="mr-4 inline-flex min-h-11 items-center gap-2">
                    <input type="radio" name="alcance" value="local" checked={scopeElegido === "local"} onChange={() => setScope("local")} /> Local
                  </label>
                  <label className="inline-flex min-h-11 items-center gap-2">
                    <input type="radio" name="alcance" value="nativa" checked={scopeElegido === "nativa"} onChange={() => setScope("nativa")} /> Instancia real (nativa)
                  </label>
                  <p className="text-[12px] text-text-muted">La instancia real queda registrada pero no desbloquea.</p>
                </fieldset>
              )}
              {tooLong && <p role="alert" className="text-[12px]">Máximo 8,000 caracteres por apartado y 40,000 en total.</p>}
              <button type="submit" className={BOTON_PRINCIPAL} disabled={!canSubmit}>Entregar</button>
              {mode === "completo" && (
                <Atorado
                  onMuro={async (t) => {
                    await logError(refs, t);
                    await iniciar();
                  }}
                  onInsight={async (t) => {
                    await resolveError(refs, t);
                    await iniciar();
                  }}
                />
              )}
            </form>
          )}
        </Paso>
      ) : null}

      {giro && (!dominada || progress.entrega) && (
        <Paso n={++n} titulo="El reto: cambia una condición" estado={!entregada ? "cerrado" : progress.giroRespuesta ? "hecho" : "abierto"}>
          {entregada && (
            <div data-forge-giro="" className="space-y-2 text-[13px] leading-snug">
              <p>{giro.statement}</p>
              {mencionaClinica(giro.statement) && <p className="text-[12px] text-text-muted">{NOTA_CLINICA}</p>}
              {progress.giroRespuesta ? (
                <p className="whitespace-pre-wrap break-words">{progress.giroRespuesta}</p>
              ) : (
                <>
                  <textarea
                    aria-label="Respuesta al giro"
                    className={CAMPO}
                    value={giroTexto}
                    onChange={(e) => {
                      setGiroTexto(e.target.value);
                      guardarBorrador({}, e.target.value);
                    }}
                  />
                  <button type="button" className={BOTON_PRINCIPAL} disabled={!giroTexto.trim() || busy} onClick={() => void responderGiro()}>
                    Responder al giro
                  </button>
                </>
              )}
            </div>
          )}
        </Paso>
      )}

      <Paso n={++n} titulo="Veredicto" estado={retoRespondido || dominada || gateVigente ? "abierto" : "cerrado"}>
        {(retoRespondido || dominada || gateVigente) && (
          <div className="space-y-2 text-[13px]">
            {!retoRespondido ? null : bank === "sin-banco" ? (
              <p role="status">✕ {MOTIVO_SIN_BANCO}. Tu entrega quedó en el log; el veredicto se pide con el banco en el dispositivo.</p>
            ) : !bankReady ? (
              <p role="status">Cargando el banco de la celda…</p>
            ) : progress.paso === "en-cola" ? (
              <>
                <p role="status">{progress.falta[0]}</p>
                <button type="button" className={BOTON_PRINCIPAL} disabled={busy} onClick={() => void reintentar()}>
                  {busy ? "Evaluando…" : "Reintentar"}
                </button>
              </>
            ) : progress.paso === "veredicto" ? (
              <>
                <p>
                  Se evalúa tu entrega ({keys.map(etiqueta).join(", ")}){giro ? " y tu respuesta al reto" : ""}. Tu predicción, notas y muros de esta celda van como contexto.
                </p>
                <button type="button" className={BOTON_PRINCIPAL} disabled={busy} onClick={() => void pedirVeredicto()}>
                  {busy ? "Evaluando…" : "Pedir veredicto"}
                </button>
              </>
            ) : null}
            {result && progress.paso !== "en-cola" && !gateVigente && <p role="status">{resultText(result)}</p>}
            <VerdictPanel cell={cell} gate={gateVigente} />
            <VerdictPanel cell={cell} gate={nativeGate} nativa />
            {progress.paso === "reprobado" && !rehacer && (
              <button type="button" className={BOTON_PRINCIPAL} onClick={() => { setRehacer(true); setResult(null); }}>
                Corregir y volver a entregar
              </button>
            )}
            {onTutor && !dominada && (
              <button type="button" className={BOTON} onClick={onTutor}>
                {gateVigente ? "Pedir retro al tutor" : "Pedir retro al tutor antes"}
              </button>
            )}
          </div>
        )}
      </Paso>

      {progress.falta.length > 0 && (
        <div data-forge-falta="" className="text-[13px]">
          <p className="forge-label text-[12px]">Para dominar esta celda</p>
          <ul className="list-disc pl-5">
            {progress.falta.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      {error && <p role="alert" className="text-[13px]">✕ {error}</p>}
      {!embebido && <button type="button" className={BOTON} onClick={onClose}>Cerrar</button>}
    </section>
  );
}
