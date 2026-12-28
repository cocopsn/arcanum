"use client";

import { useArcanum } from "@/app/providers";
import { audio } from "@/lib/audio";
import { readableAccent } from "@/lib/accent";
import { speakOnce, stopSpeaking } from "@/lib/speech";

export type TutorMood = "idle" | "thinking" | "challenge" | "passed" | "failed";

const MOOD_LABEL: Record<TutorMood, string> = {
  idle: "vigilante",
  thinking: "evaluando",
  challenge: "retando",
  passed: "aprueba",
  failed: "señala el hueco",
};

export function AsukaAvatar({
  accent,
  mood = "idle",
  size = 76,
}: {
  accent: string;
  mood?: TutorMood;
  size?: number;
}) {
  const mouth =
    mood === "passed"
      ? "M31 48 Q36 53 41 48"
      : mood === "failed"
        ? "M31 51 Q36 46 41 51"
        : mood === "thinking"
          ? "M34 49 Q36 50 38 49"
          : "M32 49 Q36 48 40 49";
  return (
    <div
      className="asuka-avatar relative shrink-0"
      data-mood={mood}
      style={{ width: size, height: size * 1.12, color: accent }}
      aria-hidden
    >
      <svg viewBox="0 0 72 88" width="100%" height="100%" role="presentation">
        <circle cx="36" cy="45" r="33" fill="none" stroke="currentColor" strokeOpacity="0.16" strokeDasharray="2 6" className="asuka-orbit" />
        <g className="asuka-float">
          <path d="M10 87 C12 71 23 64 36 64 C49 64 60 71 62 87 Z" fill="var(--surface-raised)" stroke="var(--line)" strokeWidth="1.2" />
          <path d="M31 57 H41 V66 H31 Z" fill="var(--surface)" stroke="var(--line)" strokeWidth="1" />
          <path
            d="M13 38 C9 18 22 6 36 6 C52 6 63 19 59 40 L61 68 L50 57 L22 57 L11 68 Z"
            fill="currentColor"
            fillOpacity="0.17"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <ellipse cx="36" cy="37" rx="15" ry="18" fill="var(--surface)" stroke="var(--line)" strokeWidth="1.2" />
          <path
            d="M20 33 C22 15 50 13 52 33 L46 24 L42 34 L36 24 L30 34 L26 24 Z"
            fill="currentColor"
            fillOpacity="0.72"
            stroke="currentColor"
            strokeWidth="0.8"
          />
          <g className="asuka-eyes">
            <ellipse cx="29.5" cy="38" rx="2.6" ry="1.8" fill="var(--text)" />
            <ellipse cx="42.5" cy="38" rx="2.6" ry="1.8" fill="var(--text)" />
            <circle cx="29.5" cy="38" r="0.9" fill="currentColor" />
            <circle cx="42.5" cy="38" r="0.9" fill="currentColor" />
          </g>
          <path d={mouth} fill="none" stroke="var(--text)" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M27 64 L36 72 L45 64" fill="none" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.1" />
        </g>
      </svg>
      <span className="asuka-mood-dot" aria-hidden />
    </div>
  );
}

/** Persistent adversarial tutor: it reads the cell's real progress and pushes the learner
 *  to justify, never to recognize. The avatar is original CSS/SVG (no external asset). */
export function AsukaTutor({
  moduleId,
  accent,
  onOpenTutor,
  askLabel = "Preguntar",
  message,
  mood,
  showProgress = true,
}: {
  moduleId: string;
  accent: string;
  onOpenTutor?: () => void;
  askLabel?: string;
  message?: string;
  mood?: TutorMood;
  showProgress?: boolean;
}) {
  const readModel = useArcanum((s) => s.readModel);
  const retrievability = useArcanum((s) => s.viewModel.modules.find((m) => m.id === moduleId)?.retrievability ?? 0);
  const mod = readModel.modules.find((m) => m.id === moduleId) ?? null;
  const gate = readModel.gates.find((g) => g.moduleId === moduleId) ?? null;
  const evaluation = readModel.evaluations.find((e) => e.moduleId === moduleId) ?? null;
  const pending = readModel.pendingAi.some((p) => p.moduleId === moduleId);
  const notes = readModel.notes.filter((n) => n.moduleId === moduleId).length;

  if (!mod) return null;

  const statusLabel = mod.gatePassed ? "compuerta abierta" : mod.status === "started" ? "en curso" : mod.status === "completed" ? "completado" : "disponible";
  const pct = Math.round(retrievability * 100);
  const derivedMood: TutorMood =
    mood ??
    (gate?.passed ? "passed" : pending ? "thinking" : gate || evaluation?.gaps.length ? "challenge" : "idle");
  const derivedMessage =
    message ??
    (pending
      ? "Tu respuesta está en cola. No voy a fingir un veredicto: espera al evaluador real y mientras tanto defiende por qué tu argumento aguanta."
      : gate?.passed
        ? "La compuerta cedió, pero eso no es recordar: explícamelo otra vez sin tus notas y dime qué supuesto lo rompería."
        : gate && !gate.passed
          ? `No abrió. ${gate.feedback || "Tu respuesta describió el qué; falta el porqué y el límite."} Corrige el hueco antes de volver a someterla.`
          : evaluation?.gaps[0]
            ? `Tu evaluación marcó este hueco: «${evaluation.gaps[0]}». ¿Qué ejemplo usarías para demostrar que ya lo resolviste?`
            : notes === 0
              ? "Aún no has escrito nada. No te doy la respuesta: dime qué crees que pasa, por qué y qué lo rompería."
              : "Estoy mirando tu avance. Antes de seguir, sostén la invariante: ¿por qué funciona y bajo qué condición falla?");

  const speak = () => {
    audio.unlock();
    speakOnce(derivedMessage, {
      voiceURI: audio.getConfig().ttsVoiceURI,
      rate: audio.getConfig().ttsRate,
      pitch: 0.9,
    });
  };

  return (
    <section
      className="asuka-tutor relative mt-3 shrink-0 overflow-hidden rounded-[var(--r-md)] border border-line bg-surface p-3"
      aria-label="Tutor adversarial"
      data-tutor-module={moduleId}
      data-tutor-mood={derivedMood}
      style={{ borderColor: "color-mix(in srgb, " + accent + " 28%, var(--line))" }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-px"
        style={{ background: "linear-gradient(90deg, transparent, " + accent + ", transparent)", opacity: 0.55 }}
      />
      <div className="flex items-start gap-3">
        <AsukaAvatar accent={accent} mood={derivedMood} size={66} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-display text-[11px] uppercase tracking-[0.2em]" style={{ color: readableAccent(accent) }}>
              ASUKA
            </span>
            <span className="text-[9px] uppercase tracking-[0.16em] text-text-faint" data-tutor-mood-label>
              {MOOD_LABEL[derivedMood]}
            </span>
            {showProgress && (
              <span className="ml-auto text-[9px] uppercase tracking-wider text-text-faint">
                {statusLabel} · {pct}% retención
              </span>
            )}
          </div>
          <p
            role="status"
            aria-live="polite"
            className="mt-1.5 font-serif text-[13px] leading-snug text-text"
            data-tutor-message=""
          >
            {derivedMessage}
          </p>
          {showProgress && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-text-faint">
              <span>{notes} nota{notes === 1 ? "" : "s"}</span>
              {evaluation && <span>evaluación {Math.round((evaluation.score ?? 0) * 100)}%</span>}
              {pending && <span className="text-[var(--amber)]">evaluación en cola</span>}
              {mod.gatePassed && <span style={{ color: readableAccent(accent) }}>compuerta abierta</span>}
            </div>
          )}
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
        {onOpenTutor && (
          <button
            type="button"
            onClick={onOpenTutor}
            className="min-h-9 rounded-[var(--r-sm)] border px-3 text-[10px] uppercase tracking-[0.14em] transition hover:brightness-125"
            style={{ borderColor: accent, color: readableAccent(accent) }}
          >
            {askLabel}
          </button>
        )}
        <button
          type="button"
          onClick={speak}
          className="min-h-9 rounded-[var(--r-sm)] border border-line px-3 text-[10px] uppercase tracking-[0.14em] text-text-muted transition hover:text-text"
        >
          Escuchar
        </button>
        <button
          type="button"
          onClick={() => stopSpeaking()}
          className="min-h-9 px-2 text-[10px] uppercase tracking-[0.14em] text-text-faint transition hover:text-text"
        >
          Silenciar
        </button>
      </div>
    </section>
  );
}
