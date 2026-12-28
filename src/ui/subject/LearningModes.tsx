"use client";

import type { ModeAvailability, DurationMode } from "@/lib/learning-modes";

// Nature-by-duration SELECTOR: the learner picks how much time they have and the cell switches
// its activity — heavy (the directed mission/gate loop), light (a 10-25 min lesson, Capa B),
// review (a 5-min recall of this cell). Unavailable modes are dimmed + non-interactive. The
// selection drives which flow the cell shows below (real state, not a label).

export function LearningModes({
  modes,
  active,
  onSelect,
  accent,
}: {
  modes: ModeAvailability;
  active: DurationMode;
  onSelect: (m: DurationMode) => void;
  accent: string;
}) {
  const items: { key: DurationMode; label: string; sub: string; hint: string; icon: string; on: boolean }[] = [
    { key: "heavy", label: "Misión grande", sub: "la tarde", hint: "Reto completo + compuerta", icon: "♜", on: modes.heavy },
    { key: "light", label: "Lección corta", sub: "el café", hint: "Micro-retos guiados", icon: "✦", on: modes.light },
    {
      key: "review",
      label: "Repaso",
      sub: modes.review > 0 ? `${modes.review} vencido${modes.review === 1 ? "" : "s"}` : "5 min",
      hint: "Recall activo, sin rodeos",
      icon: "↻",
      on: true, // a quick recall of THIS cell is always available
    },
  ];
  return (
    <div className="rounded-[var(--r-md)] border border-line bg-surface p-3" data-learning-modes="">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-[10px] uppercase tracking-[0.2em] text-text-faint">¿Cuánto tiempo tienes?</div>
        <div className="text-[10px] text-text-faint">Elige tu ruta de hoy</div>
      </div>
      <div className="mt-2.5 grid gap-2" role="group" aria-label="Modo de la celda por duración">
        {items.map((it) => {
          const isActive = active === it.key;
          return (
            <button
              key={it.key}
              type="button"
              disabled={!it.on}
              aria-pressed={isActive}
              onClick={() => it.on && onSelect(it.key)}
              data-mode={it.key}
              className="group flex min-h-[64px] w-full items-center gap-3 rounded-[var(--r-sm)] border p-3 text-left transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                borderColor: isActive ? accent : it.on ? "color-mix(in srgb, " + accent + " 28%, var(--line))" : "var(--line)",
                background: isActive
                  ? "color-mix(in srgb, " + accent + " 13%, var(--surface-raised))"
                  : "color-mix(in srgb, var(--surface-raised) 55%, transparent)",
                boxShadow: isActive ? "inset 3px 0 0 " + accent : undefined,
              }}
            >
              <span
                aria-hidden
                className="grid h-10 w-10 shrink-0 place-items-center rounded-[var(--r-sm)] border text-[18px]"
                style={{
                  borderColor: isActive ? accent : "var(--line)",
                  color: it.on ? (isActive ? accent : "var(--text-muted)") : "var(--text-faint)",
                  background: isActive ? "color-mix(in srgb, " + accent + " 12%, transparent)" : "transparent",
                }}
              >
                {it.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span
                    className="text-[13px] font-medium leading-tight"
                    style={{ color: isActive ? "var(--text)" : it.on ? "var(--text)" : "var(--text-faint)" }}
                  >
                    {it.label}
                  </span>
                  <span className="rounded-[var(--r-pill)] border border-line px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-text-faint">
                    {it.sub}
                  </span>
                  {isActive && (
                    <span className="text-[9px] uppercase tracking-[0.16em]" style={{ color: accent }}>
                      Elegido
                    </span>
                  )}
                  {!it.on && <span className="text-[9px] uppercase tracking-wider text-text-faint">No disponible</span>}
                  <span className="sr-only">{it.on ? (isActive ? " — seleccionado" : " — disponible") : " — no disponible aquí"}</span>
                </span>
                <span className="mt-1 block text-[11px] leading-snug text-text-muted">{it.hint}</span>
              </span>
              <span
                aria-hidden
                className="grid h-5 w-5 shrink-0 place-items-center rounded-full border"
                style={{ borderColor: isActive ? accent : "var(--line)" }}
              >
                {isActive && <span className="h-2.5 w-2.5 rounded-full" style={{ background: accent }} />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
