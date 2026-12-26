"use client";

// The verdict of a Forge cell, in full: result, each essential capability, each critical condition, summary, feedback
// and questions. The data comes from the read model; a native verdict is shown apart and says it opens nothing.
import { FORGE_PASS_SCORE } from "@/core/forge-verdict";
import type { GateRM } from "@/core/read-model";
import { CAPACIDAD, criterioCritico } from "@/forge/model/cell-progress";
import type { ForgeCellData } from "@/forge/route-data";

export function VerdictPanel({ cell, gate, nativa }: { cell: ForgeCellData; gate?: GateRM; nativa?: boolean }) {
  if (!gate) return null;
  const f = gate.forge;
  const aprobado = nativa ? f?.nativePassed === true : gate.passed;
  return (
    <div className="space-y-2 border border-[var(--forge-text)] p-3 text-[13px] leading-snug text-text" data-forge-verdict={aprobado ? "aprobado" : "no-aprobado"}>
      <p className="forge-label text-[12px]">{nativa ? "Veredicto de la instancia real" : "Veredicto"}</p>
      <p className="text-[16px] font-medium">{aprobado ? "✓ Aprobado" : "✕ No aprobado"}</p>
      {nativa && <p className="text-text-muted">No desbloquea la celda.</p>}
      {!!f?.essential?.length && (
        <ul className="space-y-1">
          {f.essential.map((c) => (
            <li key={c}>
              <strong>{CAPACIDAD[c] ?? c}: {f.capabilities?.[c] ?? 0} de 4</strong> (se pide {FORGE_PASS_SCORE})
              {cell.rastroCapacidades[c] ? <span className="text-text-muted"> · {cell.rastroCapacidades[c]}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {!!f?.critical?.length && (
        <ul className="space-y-1">
          {f.critical.map((k) => (
            <li key={k.id}>
              {k.passed ? "✓ Cumplida" : "✕ Sin cumplir"} · {criterioCritico(cell, k.id)}
            </li>
          ))}
        </ul>
      )}
      {gate.summary && <p className="whitespace-pre-wrap">{gate.summary}</p>}
      {gate.feedback && <p className="whitespace-pre-wrap break-words">{gate.feedback}</p>}
      {gate.questions.length > 0 && (
        <div>
          <p className="forge-label text-[12px] text-text-muted">Preguntas para ti</p>
          <ul className="list-disc space-y-1 pl-5">
            {gate.questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
