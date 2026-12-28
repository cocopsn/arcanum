"use client";

import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useArcanum, useArcanumStore } from "@/app/providers";
import { useActions } from "@/ui/use-actions";
import { readableAccent } from "@/lib/accent";
import { buildTutorContext } from "@/lib/tutor";
import { askTutor } from "@/sync/ai";
import { isForgeCellId } from "@/forge/ids";
import { AsukaAvatar } from "./AsukaTutor";
import { FullscreenButton, usePanelFullscreen } from "@/ui/FullscreenButton";

export const PREGUNTA_RETRO =
  "Dame retroalimentación de lo que llevo en esta celda: qué está bien, qué falta para cada criterio y qué haría primero.";

type Turn = { question: string; answer: string; provider: string; missingWork: boolean };

function previous(key: string): Turn[] {
  try {
    const turns = JSON.parse(sessionStorage.getItem(key) ?? "[]");
    if (Array.isArray(turns)) return turns.filter(t => typeof t?.question === "string" && typeof t.answer === "string" && typeof t.provider === "string").slice(-30);
  } catch { /* Storage is optional. */ }
  return [];
}

function Copy({ text, label = "Copiar" }: { text: string; label?: string }) {
  const [status, setStatus] = useState("");
  return <button type="button" aria-live="polite" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setStatus("Copiado ✓"); }
    catch { setStatus("No se pudo copiar"); }
  }}>{status || label}</button>;
}

const Answer = memo(function Answer({ turn, save }: { turn: Turn; save: (text: string) => Promise<void> }) {
  const [draft, setDraft] = useState(turn.answer);
  const [state, setState] = useState<"read" | "edit" | "saving" | "saved" | "error">("read");
  return (
    <article aria-label="Respuesta de Asuka" className="min-w-0">
      <div className="mb-2 flex items-center gap-2 text-xs text-text-muted"><span aria-hidden>✦</span> Asuka · {turn.provider}</div>
      {turn.missingWork && <p role="alert" className="mb-2 text-sm text-text-muted">No se pudo leer tu trabajo de esta celda. Esta respuesta no lo tiene en cuenta.</p>}
      <div data-tutor-answer="" className="tutor-markdown">
        <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ href, children }) => href?.startsWith("https://") ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
          pre: ({ children, node }) => {
            const code = node?.children[0];
            const raw = code?.type === "element" ? code.children[0] : null;
            return <div className="rounded-xl bg-ink p-3">
              {raw?.type === "text" && <div className="tutor-actions justify-end"><Copy text={raw.value} label="Copiar código" /></div>}
              <pre>{children}</pre>
            </div>;
          },
          table: ({ children }) => <div className="overflow-x-auto"><table>{children}</table></div>,
        }}>{turn.answer}</ReactMarkdown>
      </div>
      <div className="tutor-actions">
        <Copy text={turn.answer} />
        {state === "saved" ? <span role="status">Nota guardada ✓</span> : state === "read" && <button onClick={() => setState("edit")}>Editar y guardar como nota</button>}
      </div>
      {state !== "read" && state !== "saved" && <div>
        <textarea className="w-full rounded-xl border border-line bg-ink p-3 text-base" aria-label="Borrador de la respuesta, editable" rows={6} value={draft} onChange={e => setDraft(e.target.value)} />
        <div className="tutor-actions">
          <button disabled={!draft.trim() || state === "saving"} onClick={async () => {
            setState("saving");
            try { await save(draft); setState("saved"); } catch { setState("error"); }
          }}>Guardar como nota</button>
          <button disabled={state === "saving"} onClick={() => setState("read")}>Cancelar</button>
        </div>
        {state === "error" && <p role="alert">No se pudo guardar. Inténtalo de nuevo.</p>}
      </div>}
    </article>
  );
});

export function TutorSheet({ moduleId, accent, onClose }: { moduleId: string; accent: string; onClose: () => void }) {
  const store = useArcanumStore();
  const mod = useArcanum(s => s.readModel.modules.find(m => m.id === moduleId));
  const { createNote } = useActions();
  const forge = isForgeCellId(moduleId);
  const key = `arcanum.tutor.v1.${moduleId}`;
  const [turns, setTurns] = useState(() => previous(key));
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [away, setAway] = useState(false);
  const request = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const screen = usePanelFullscreen();
  const thread = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const last = turns.at(-1);

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => { request.current?.abort(); node.close(); };
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem(key, JSON.stringify(turns.slice(-30))); } catch { /* Private browsing. */ }
  }, [key, turns]);
  useLayoutEffect(() => {
    const el = input.current!;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [question]);
  useLayoutEffect(() => {
    const el = thread.current!;
    if (follow.current) el.scrollTop = el.scrollHeight;
  }, [turns, pending, error]);

  function stop() {
    request.current?.abort();
    request.current = null;
    setQuestion(pending);
    setPending("");
    input.current?.focus();
  }

  async function send(text: string, retry = false) {
    const prompt = text.trim();
    if (!prompt || request.current || !mod) return;
    const ac = new AbortController();
    request.current = ac;
    const history = retry ? turns.slice(0, -1) : turns;
    follow.current = true;
    setAway(false);
    setQuestion("");
    setPending(prompt);
    setError("");
    try {
      const { readModel, getEvents } = store.getState();
      const extra = forge ? await import("@/forge/tutor-work").then(async m => m.forgeTutorExtra(moduleId, readModel, await getEvents())).catch(() => null) : null;
      if (ac.signal.aborted) return;
      const ctx = buildTutorContext(readModel, moduleId, prompt, Date.now(), extra ?? undefined);
      const historial = history.slice(-4).map(t => ({ pregunta: t.question.slice(0, 1000), respuesta: t.answer.slice(0, 2200) }));
      const reply = ctx ? await askTutor({ ...ctx, historial }, ac.signal) : null;
      if (ac.signal.aborted) return;
      if (!reply?.answer.trim()) throw new Error();
      setTurns([...history, { question: prompt, ...reply, missingWork: forge && !extra }]);
    } catch {
      if (!ac.signal.aborted) {
        setQuestion(prompt);
        setError("No pude responder. Revisa tu conexión y tu sesión, y vuelve a enviar la pregunta.");
      }
    } finally {
      if (request.current === ac) { request.current = null; setPending(""); }
    }
  }

  const save = async (text: string) => {
    await createNote({ moduleId, goalId: mod?.goalId ?? null }, `Tutor · ${mod?.title ?? "tópico"}`.slice(0, 80), text);
  };

  return (
    <dialog ref={dialog} aria-label="Tutor del tópico" className="tutor-chat" data-expanded={screen.expanded} onCancel={onClose}
      onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={e => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        if (pending) { e.preventDefault(); stop(); }
        else if (screen.expanded) { e.preventDefault(); screen.toggle(); }
      }}>
      <div className="flex h-full flex-col bg-surface text-text">
        <header className="px-safe pt-safe flex items-center gap-1 border-b border-line pb-3 sm:gap-3">
          <AsukaAvatar mood={pending ? "thinking" : "idle"} accent={accent} size={40} />
          <div className="min-w-0 flex-1"><strong className="text-sm">Asuka · Tutor</strong><p className="truncate text-xs text-text-muted" title={mod?.title}>{mod?.title}</p></div>
          <button className="tap text-sm" onClick={() => { stop(); setTurns([]); setQuestion(""); setError(""); }} aria-label="Nuevo chat" title="Nuevo chat">＋<span className="hidden sm:inline"> Nuevo</span></button>
          <FullscreenButton screen={screen} className="tap grid place-items-center text-text-muted hover:text-text" />
          <button aria-label="Cerrar" className="tap text-2xl" onClick={onClose}>×</button>
        </header>
        <div ref={thread} className="scroll-touch min-h-0 flex-1 overflow-y-auto" onScroll={e => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 56;
          setAway(!follow.current);
        }}>
          <div className="px-safe mx-auto flex min-h-full max-w-[760px] flex-col gap-5 py-5">
            {!last && !pending && !error && <div className="my-auto py-4 text-center">
              <h2 className="font-sans text-2xl">¿Qué quieres entender?</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-text-muted">{forge ? "Puedo revisar tu entrega, tu borrador y tus notas de esta lección." : "Pregúntame sobre esta lección o sobre tus notas."}</p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {["Explícamelo con un ejemplo", "Dame una pista", "Hazme una pregunta de repaso"].map(s => <button key={s} className="min-h-11 rounded-full border border-line px-4 text-sm hover:bg-surface-raised" onClick={() => void send(s)}>{s}</button>)}
              </div>
            </div>}
            {turns.map((turn, i) => <div key={`${i}:${turn.question}:${turn.answer.slice(0, 50)}`} className="space-y-3">
              <p className="tutor-question">{turn.question}</p>
              <Answer turn={turn} save={save} />
            </div>)}
            {last && !pending && !question && <div className="tutor-actions">
              <button onClick={() => { setQuestion(last.question); input.current?.focus(); }}>Editar pregunta</button>
              <button onClick={() => void send(last.question, true)}>Regenerar</button>
            </div>}
            {pending && <><p className="tutor-question">{pending}</p><p role="status" aria-busy="true" className="text-sm text-text-muted">✦ Asuka está preparando tu respuesta…</p></>}
            {error && <p role="alert" className="text-sm">{error}</p>}
          </div>
        </div>
        {away && <button className="mx-auto min-h-10 text-sm text-text-muted" onClick={() => { thread.current!.scrollTop = thread.current!.scrollHeight; }}>↓ Ir al último mensaje</button>}
        <form className="px-safe pb-safe mx-auto w-full max-w-[760px] pt-2" onSubmit={e => { e.preventDefault(); void send(question); }}>
          <div className="rounded-[22px] border border-line bg-surface-raised p-2 shadow-lg focus-within:border-current">
            <textarea ref={input} rows={1} className="block max-h-[24dvh] min-h-11 w-full resize-none bg-transparent px-3 py-2 text-base outline-none" aria-label="Tu pregunta al tutor" readOnly={!!pending} maxLength={4000}
              placeholder={pending ? "Esperando a Asuka…" : last ? "Sigue preguntando…" : "Pregunta lo que quieras…"} value={question} onChange={e => setQuestion(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(question); } }} />
            <div className="flex items-center justify-between gap-2">
              {forge ? <button type="button" className="min-h-11 rounded-full border border-line px-3 text-xs hover:bg-surface" disabled={!!pending} onClick={() => void send(PREGUNTA_RETRO)}>Dame retro de mi trabajo</button> : <span className="pl-3 text-xs text-text-muted">{turns.length ? "Con contexto de esta charla" : "Con tus notas"}</span>}
              {pending ? <button key="stop" aria-label="Detener respuesta" type="button" className="tap rounded-full bg-text text-ink" onClick={stop}>■</button> :
                <button key="send" type="submit" aria-label={error ? "Reintentar" : "Enviar"} className="tap rounded-full text-xl disabled:opacity-40" style={{ background: readableAccent(accent), color: "var(--ink)" }} disabled={!question.trim()}>↑</button>}
            </div>
          </div>
        </form>
      </div>
    </dialog>
  );
}
