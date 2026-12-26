"use client";

// Presentation of the steps of ForgeMission (mision.tsx). No log, no AI: only what each step looks like.
import { useState, type ReactNode } from "react";
import type { EntregaKey } from "@/core/event";
import { CAPACIDAD, criterioCritico } from "@/forge/model/cell-progress";
import type { ForgeCellData } from "@/forge/route-data";

export const CAMPO = "block w-full min-h-24 border border-[var(--forge-control)] bg-transparent p-2 text-[14px] leading-snug text-text";
export const BOTON = "min-h-11 border border-[var(--forge-control)] px-3 text-[13px] text-text disabled:opacity-40";
export const BOTON_PRINCIPAL = "min-h-11 w-full border border-[var(--forge-text)] px-3 text-[13px] text-text disabled:opacity-40";

/** Labels of the three fields a cell without code asks for. */
export const ETIQUETAS_SIN_CODIGO: Partial<Record<EntregaKey, string>> = {
  enfoque: "Tu respuesta a la misión",
  defensa: "Tu defensa",
  herramientas: "Ayuda que usaste",
};

export const AYUDA: Record<EntregaKey, string> = {
  problema: "Qué problema resuelves y para quién.",
  supuestos: "Qué das por cierto sin haberlo comprobado.",
  enfoque: "Responde aquí a la misión.",
  implementacion: "Tu código o los pasos que seguiste.",
  pruebas: "Cómo comprobaste que funciona.",
  complejidad: "Costo en tiempo y memoria, y por qué.",
  fallos: "Dónde puede fallar.",
  herramientas: "Personas, herramientas o IA que usaste. Si ninguna, escribe «ninguna».",
  defensa: "Defiende tu respuesta.",
};

/** The top of a cell: the one deliverable, where it goes, how it is judged and what opens when it is approved. */
export function Entregable({ cell, donde, rubrica, siguientes, children }: { cell: ForgeCellData; donde: string; rubrica: string[]; siguientes: string[]; children?: ReactNode }) {
  return (
    <header className="space-y-1 border border-[var(--forge-control)] p-3 text-[13px] leading-snug" data-forge-entregable="">
      <p className="text-[15px]"><span className="forge-label text-[12px]">Tu entregable: </span>{cell.ficha.mision}</p>
      <p><span className="forge-label text-[12px]">Dónde: </span>{donde}</p>
      {children}
      <div>
        <p className="forge-label text-[12px]">Cómo se juzga</p>
        <ul className="list-disc pl-5">
          {cell.capacidades.map((c) => (
            <li key={c}>{CAPACIDAD[c] ?? c}, al menos 3 de 4{cell.rastroCapacidades[c] ? `: ${cell.rastroCapacidades[c]}` : ""}</li>
          ))}
          {cell.criticas.map((k) => (
            <li key={k.id}>Condición obligatoria · {criterioCritico(cell, k.id)}</li>
          ))}
          {rubrica.map((r, i) => <li key={`r${i}`}>{r}</li>)}
        </ul>
      </div>
      <p><span className="forge-label text-[12px]">Al aprobar se abre: </span>{siguientes.join(" · ") || "nada más: es la última celda de su ruta"}</p>
    </header>
  );
}

export function Paso({ n, titulo, estado, children }: { n: number; titulo: string; estado: "abierto" | "hecho" | "cerrado"; children?: ReactNode }) {
  const head = `Paso ${n} · ${titulo}`;
  if (estado === "cerrado")
    return (
      <div className="border border-dashed border-[var(--forge-control)] p-3" data-forge-paso={n} data-estado={estado}>
        <h4 className="forge-label text-[12px] text-text-muted">{head}</h4>
        <p className="text-[12px] text-text-muted">Se abre al terminar el paso {n - 1}.</p>
      </div>
    );
  if (estado === "hecho")
    return (
      <details className="border border-[var(--forge-control)] p-3" data-forge-paso={n} data-estado={estado}>
        <summary className="min-h-11 cursor-pointer text-[13px] text-text">✓ {head}</summary>
        <div className="mt-2 space-y-2">{children}</div>
      </details>
    );
  return (
    <div className="space-y-2 border border-[var(--forge-text)] p-3" data-forge-paso={n} data-estado={estado}>
      <h4 className="forge-label text-[12px] text-text">{head}</h4>
      {children}
    </div>
  );
}

/** «¿Te atoraste?»: the wall and the insight live inside the delivery of the same mission. */
export function Atorado({ onMuro, onInsight }: { onMuro: (t: string) => Promise<void>; onInsight: (t: string) => Promise<void> }) {
  const [muro, setMuro] = useState("");
  const [insight, setInsight] = useState("");
  const [nota, setNota] = useState<string | null>(null);
  const guardar = async (fn: (t: string) => Promise<void>, texto: string, limpiar: () => void, ok: string) => {
    try {
      await fn(texto.trim());
      limpiar();
      setNota(ok);
    } catch {
      setNota("No se pudo guardar en este dispositivo. Vuelve a intentarlo.");
    }
  };
  return (
    <details className="border border-dashed border-[var(--forge-control)] p-2">
      <summary className="min-h-11 cursor-pointer text-[13px] text-text">¿Te atoraste?</summary>
      <div className="space-y-2">
        <p className="text-[12px] text-text-muted">Intenta primero sin recursos. Anota dónde te detienes en esta misión.</p>
        <textarea aria-label="Dónde me detengo" className={CAMPO} value={muro} onChange={(e) => setMuro(e.target.value)} />
        <button type="button" className={BOTON} disabled={!muro.trim()} onClick={() => void guardar(onMuro, muro, () => setMuro(""), "Muro registrado.")}>
          Registrar muro
        </button>
        <textarea aria-label="Cómo lo superé" className={CAMPO} value={insight} onChange={(e) => setInsight(e.target.value)} />
        <button type="button" className={BOTON} disabled={!insight.trim()} onClick={() => void guardar(onInsight, insight, () => setInsight(""), "Insight sellado.")}>
          Sellar insight (+25 XP)
        </button>
        {nota && <p role="status" className="text-[12px] text-text-muted">{nota}</p>}
      </div>
    </details>
  );
}
