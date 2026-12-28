"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RETRO_STAGE_ART } from "@/lib/art";
import { audio } from "@/lib/audio";
import { speakOnce, stopSpeaking } from "@/lib/speech";
import { AsukaAvatar, type TutorMood } from "@/ui/subject/AsukaTutor";

export interface RetroResult {
  /** Only a gate issues a verdict. A module review is informational. */
  passed: boolean | null;
  score: number | null;
  summary?: string;
  feedback?: string;
  questions?: string[];
  source?: "ai" | "heuristic";
  provider?: string | null;
}

export type RetroSubmit = (answer: string) => Promise<RetroResult | null>;

function resultTitle(result: RetroResult) {
  if (result.passed === null) return result.source === "heuristic" ? "Estimación local" : "Revisión del módulo";
  return result.passed ? "Compuerta abierta" : "Compuerta cerrada";
}

function resultMessage(result: RetroResult | null): string {
  if (!result) return "Tu respuesta quedó en cola para el evaluador. Aún no hay veredicto.";
  if (result.source === "heuristic") return "Solo pude consultar tu historial. La IA no revisó tu defensa.";
  if (result.passed === null) return "El porcentaje refleja tu historial de práctica. Revisa los puntos que aún debes justificar.";
  return result.passed ? "Ahora busca un caso límite que ponga a prueba tu argumento." : "Revisa la rúbrica y corrige tu defensa.";
}

type Phase = "briefing" | "combat" | "judging" | "result";

function fmtTime(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Full-screen retro evaluation hall: Asuka at the front, stage art, verdict, audio and
 *  "preguntar más". Deliberately has no skip-to-mastery path: the verdict is the real caller's. */
export function RetroEvaluation({
  moduleId,
  title,
  accent,
  question,
  rubric,
  initialResult = null,
  onSubmit,
  onClose,
  onAskMore,
  intro,
}: {
  moduleId: string;
  title: string;
  accent: string;
  question: string;
  rubric?: string;
  initialResult?: RetroResult | null;
  onSubmit: RetroSubmit;
  onClose: () => void;
  onAskMore?: (answer: string, result: RetroResult | null) => void;
  intro?: string;
}) {
  const [phase, setPhase] = useState<Phase>(initialResult ? "result" : "briefing");
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<RetroResult | null>(initialResult);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [showMore, setShowMore] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  // Native modal keeps the floating assistant and the topic sheet behind the evaluation.
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = old;
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
    if (phase !== "combat") return;
    areaRef.current?.focus();
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [phase]);

  const speak = (text: string) => {
    audio.unlock();
    speakOnce(text, { voiceURI: audio.getConfig().ttsVoiceURI, rate: audio.getConfig().ttsRate, pitch: 0.9 });
  };

  const briefingLine =
    intro ??
    "Defiende tu respuesta desde el primer principio. Voy a contrastarla con la rúbrica y buscar dónde falla tu argumento.";
  const judgingLine = "Estoy leyendo tu defensa. No busco palabras bonitas: busco si el argumento se sostiene cuando lo presiono.";
  const resultLine = resultMessage(result);

  const begin = () => {
    setPhase("combat");
    setError("");
    setSeconds(0);
  };

  const submit = async () => {
    const text = answer.trim();
    if (text.length < 12) {
      setError("Escribe una defensa real: al menos una idea completa, no una palabra.");
      return;
    }
    setPhase("judging");
    setError("");
    setQueued(false);
    audio.sfx("primary");
    speak(judgingLine);
    try {
      const r = await onSubmit(text);
      if (!dialogRef.current) return;
      if (!r) {
        setQueued(true);
        setResult(null);
        setPhase("result");
        audio.sfx("blocked");
        speak(resultMessage(null));
        return;
      }
      setResult(r);
      setPhase("result");
      if (r.passed !== null) audio.sfx(r.passed ? "gate" : "error");
      const line = `${resultTitle(r)}. ${resultMessage(r)} ${r.summary ?? ""} ${r.feedback ?? ""}`.trim();
      speak(line);
    } catch {
      setError("No se pudo obtener el veredicto. Tu respuesta sigue aquí; inténtalo de nuevo.");
      setPhase("combat");
    }
  };

  const retry = () => {
    setResult(null);
    setQueued(false);
    setShowMore(false);
    if (phase === "combat") setAnswer("");
    begin();
    areaRef.current?.focus();
  };

  const mood: TutorMood =
    phase === "judging" || queued ? "thinking" : result?.passed == null ? "challenge" : result.passed ? "passed" : "failed";
  const avatarSize = phase === "combat" ? 118 : 96;

  return (
    <dialog
      ref={dialogRef}
      className="fixed inset-0 m-0 flex h-[100dvh] max-h-none w-full max-w-none items-center justify-center bg-black/85 p-0 sm:p-4"
      onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
      onCancel={onClose}
      aria-modal="true"
      aria-labelledby="retro-title"
      data-retro-phase={phase}
      data-retro-module={moduleId}
    >
      <div
        className="retro-stage relative flex h-full max-h-[100dvh] w-full max-w-5xl flex-col overflow-hidden border border-line bg-black shadow-2xl sm:h-auto sm:max-h-[94dvh] sm:rounded-[var(--r-lg)]"
        style={{ borderColor: "color-mix(in srgb, " + accent + " 38%, var(--line))" }}
      >
        <div
          aria-hidden
          className="retro-stage-bg absolute inset-0 bg-cover bg-center opacity-70"
          style={{ backgroundImage: `url('${RETRO_STAGE_ART}')` }}
        />
        <div aria-hidden className="retro-stage-vignette absolute inset-0" />
        <div aria-hidden className="retro-scanlines absolute inset-0" />

        <header className="px-safe pt-safe relative z-10 flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-black/35 pb-2.5 backdrop-blur-sm">
          <div className="min-w-0">
            <div className="text-[9px] uppercase tracking-[0.28em] text-white/55">Sala retro</div>
            <h2 id="retro-title" className="font-display text-[13px] uppercase tracking-[0.14em] text-white" style={{ textShadow: "0 0 18px " + accent }}>
              {title}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {phase === "combat" && (
              <span className="tnum rounded border border-white/15 px-2 py-1 text-[10px] text-white/70" aria-label="Tiempo de respuesta">
                {fmtTime(seconds)}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                audio.sfx("close");
                onClose();
              }}
              aria-label="Cerrar sala de evaluación"
              className="grid h-11 w-11 place-items-center rounded border border-white/15 text-lg text-white/75 transition hover:bg-white/10 hover:text-white"
            >
              ×
            </button>
          </div>
        </header>

        <div ref={contentRef} className="scroll-touch px-safe pb-safe relative z-10 min-h-0 space-y-3 overflow-y-auto break-words pt-4 sm:px-safe-lg sm:pb-safe-lg sm:pt-6">
          <div className="flex items-end gap-3 sm:gap-5">
            <div className="retro-avatar-wrap relative shrink-0 self-end">
              <AsukaAvatar accent={accent} mood={mood} size={avatarSize} />
            </div>
            <div
              className="retro-bubble relative min-w-0 flex-1 rounded-[var(--r-md)] border bg-black/70 p-3.5 backdrop-blur-sm sm:p-4"
              style={{ borderColor: "color-mix(in srgb, " + accent + " 38%, rgba(255,255,255,0.12))" }}
            >
              <div className="flex flex-wrap items-center gap-x-2 text-[9px] uppercase tracking-[0.22em]">
                <span style={{ color: accent }}>ASUKA · TURNO ADVERSARIAL</span>
                <span className="text-white/60">{phase === "judging" ? "evaluando" : queued ? "en cola" : phase === "result" ? "resultado" : "en guardia"}</span>
              </div>
              <p className="mt-1.5 font-serif text-[13px] leading-relaxed text-white/90 sm:text-sm" role="status" aria-live="polite">
                {phase === "briefing" ? briefingLine : phase === "judging" ? judgingLine : phase === "result" ? resultLine : "Dispara tu defensa. Sin notas, sin rodeos: sostén el criterio y acepta el límite."}
              </p>
              {phase !== "combat" && (
                <button
                  type="button"
                  onClick={() => speak(phase === "briefing" ? briefingLine : phase === "judging" ? judgingLine : resultLine)}
                  className="mt-2 min-h-9 rounded border border-white/15 px-2.5 text-[10px] uppercase tracking-[0.14em] text-white/70 transition hover:bg-white/10 hover:text-white"
                >
                  Escuchar a Asuka
                </button>
              )}
            </div>
          </div>

          {phase === "briefing" && (
            <section className="retro-panel relative overflow-hidden rounded-[var(--r-md)] border border-white/10 bg-black/60 p-4 backdrop-blur-sm sm:p-5">
              <div className="text-[9px] uppercase tracking-[0.26em]" style={{ color: accent }}>
                Tu reto
              </div>
              <p className="mt-2 font-serif text-[15px] leading-relaxed text-white sm:text-base">{question}</p>
              {rubric && (
                <details className="mt-3 rounded border border-white/10 bg-white/[0.03] p-3">
                  <summary className="min-h-9 cursor-pointer text-[10px] uppercase tracking-[0.18em] text-white/60">Ver rúbrica</summary>
                  <p className="mt-2 font-serif text-[12px] leading-relaxed text-white/75">{rubric}</p>
                </details>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={begin} className="retro-btn retro-btn-primary min-h-11 flex-1 px-5 text-[12px] uppercase tracking-[0.18em]" style={{ borderColor: accent, color: "#fff", background: "color-mix(in srgb, " + accent + " 34%, black)" }}>
                  Entrar al combate
                </button>
              </div>
            </section>
          )}

          {phase === "combat" && (
            <section className="retro-panel relative overflow-hidden rounded-[var(--r-md)] border border-white/10 bg-black/65 p-4 backdrop-blur-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[9px] uppercase tracking-[0.26em]" style={{ color: accent }}>
                  Pregunta en pantalla
                </div>
                <div className="text-[9px] uppercase tracking-[0.16em] text-white/60">Sin apuntes</div>
              </div>
              <p className="mt-2 font-serif text-[14px] leading-relaxed text-white sm:text-[15px]">{question}</p>
              {rubric && <p className="mt-2 text-[10px] leading-snug text-white/45">Rúbrica: {rubric}</p>}
              <label htmlFor="retro-answer" className="sr-only">
                Tu defensa
              </label>
              <textarea
                id="retro-answer"
                ref={areaRef}
                value={answer}
                onChange={(e) => {
                  setAnswer(e.target.value);
                  if (error) setError("");
                }}
                rows={5}
                placeholder="Defiende tu criterio: qué afirmas, por qué se sostiene y qué lo rompería..."
                className="mt-3 w-full resize-y rounded-[var(--r-sm)] border border-white/15 bg-black/60 p-3 font-serif text-[13px] leading-relaxed text-white outline-none placeholder:text-white/30 focus:border-white/40"
                style={{ minHeight: 132 }}
              />
              {error && <p className="mt-2 text-[11px] text-[#ff8a7a]" role="alert">{error}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={retry} className="retro-btn retro-btn-ghost min-h-11 px-3 text-[10px] uppercase tracking-[0.14em]">
                  Limpiar
                </button>
                <button
                  type="button"
                  onClick={() => void submit()}
                  disabled={answer.trim().length < 12}
                  className="retro-btn retro-btn-primary min-h-11 flex-1 px-5 text-[11px] uppercase tracking-[0.18em] disabled:cursor-not-allowed disabled:opacity-40"
                  style={{ borderColor: accent, color: "#fff", background: "color-mix(in srgb, " + accent + " 34%, black)" }}
                >
                  Someter a Asuka
                </button>
              </div>
            </section>
          )}

          {phase === "judging" && (
            <section className="retro-panel relative overflow-hidden rounded-[var(--r-md)] border border-white/10 bg-black/65 p-5 text-center backdrop-blur-sm" aria-live="polite">
              <div className="mx-auto flex w-fit items-center gap-1.5" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <span key={i} className="retro-dot h-2 w-2 rounded-full" style={{ background: accent, animationDelay: `${i * 0.16}s` }} />
                ))}
              </div>
              <div className="mt-3 text-[10px] uppercase tracking-[0.24em]" style={{ color: accent }}>
                Asuka está interrogando tu respuesta
              </div>
              <p className="mx-auto mt-2 max-w-md font-serif text-[13px] leading-relaxed text-white/70">{judgingLine}</p>
            </section>
          )}

          {phase === "result" && (
            <section className="retro-panel relative overflow-hidden rounded-[var(--r-md)] border border-white/10 bg-black/70 p-4 backdrop-blur-sm sm:p-5" aria-live="polite">
              {queued || !result ? (
                <>
                  <div className="text-[10px] uppercase tracking-[0.24em] text-white/65">Veredicto en cola</div>
                  <p className="mt-2 font-serif text-[14px] leading-relaxed text-white/80">
                    Tu respuesta quedó guardada para el evaluador. No hay resultado todavía y no voy a inventarlo. Vuelve cuando llegue la respuesta.
                  </p>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[9px] uppercase tracking-[0.26em] text-white/65">{result.passed === null ? "Progreso" : "Veredicto"}</div>
                    {result.source && (
                      <span className="rounded border border-white/15 px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-white/50">
                        {result.source === "ai" ? "evaluador IA" : "heurística"}
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline gap-3">
                    <h3 className="font-display text-xl uppercase tracking-[0.08em] sm:text-2xl" style={{ color: result.passed === false ? "#ff8a7a" : "white" }}>
                      {resultTitle(result)}
                    </h3>
                    {result.score != null && (
                      <span className="tnum text-sm text-white/75">{result.passed === null && "Historial · "}{Math.round(result.score * 100)}%</span>
                    )}
                  </div>
                  {result.summary && <p className="mt-2 font-serif text-[14px] leading-relaxed text-white/85">{result.summary}</p>}
                  {result.feedback && (
                    <div className="mt-3 rounded border border-white/10 bg-white/[0.04] p-3">
                      <div className="text-[9px] uppercase tracking-[0.2em] text-white/45">Lo que debes corregir</div>
                      <p className="mt-1 font-serif text-[13px] leading-relaxed text-white/80">{result.feedback}</p>
                    </div>
                  )}
                  {result.questions && result.questions.length > 0 && (
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setShowMore((v) => !v);
                          onAskMore?.(answer, result);
                        }}
                        className="min-h-11 rounded border border-white/20 px-3 text-[10px] uppercase tracking-[0.16em] text-white/80 transition hover:bg-white/10"
                        aria-expanded={showMore}
                      >
                        {showMore ? "Ocultar preguntas de Asuka" : "Preguntar más"}
                      </button>
                      {showMore && (
                        <ul className="mt-2 space-y-1.5 rounded border border-white/10 bg-black/40 p-3">
                          {result.questions.map((q, i) => (
                            <li key={i} className="font-serif text-[13px] leading-snug text-white/80">— {q}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {!queued && (
                  <button type="button" onClick={retry} className="retro-btn retro-btn-ghost min-h-11 px-4 text-[10px] uppercase tracking-[0.16em]">
                    Volver a intentar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    audio.sfx("close");
                    onClose();
                  }}
                  className="retro-btn retro-btn-primary min-h-11 flex-1 px-4 text-[11px] uppercase tracking-[0.18em]"
                  style={{ borderColor: accent, color: "#fff", background: "color-mix(in srgb, " + accent + " 34%, black)" }}
                >
                  Salir de la sala
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </dialog>
  );
}
