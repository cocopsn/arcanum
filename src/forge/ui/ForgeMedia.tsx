"use client";

import { useEffect, useState } from "react";

const formats = {
  audio: { name: "Audio", language: "Inglés", action: "Escuchar" },
  video: { name: "Video", language: "Español", action: "Ver" },
};
type Kind = keyof typeof formats;
type Inventory = Record<Kind, number>;

export function ForgeMedia({ mediaKey, level }: { mediaKey: string; level: "módulo" | "lección" }) {
  const endpoint = `/api/forge-media/${encodeURIComponent(mediaKey)}`;
  const [files, setFiles] = useState<Inventory | null>(null);
  const [active, setActive] = useState<Kind | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    fetch(endpoint, { signal: ac.signal, cache: "no-store" }).then(async res => {
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!ac.signal.aborted) setFiles(data);
    }).catch(() => {
      if (!ac.signal.aborted) setError("No se pudo consultar el material.");
    });
    return () => ac.abort();
  }, [endpoint, attempt]);

  const kinds = (Object.keys(formats) as Kind[]).filter(k => files && files[k] > 0);
  const title = level === "módulo" ? "Material del módulo" : "Material de la lección";
  function playerError() {
    setActive(null);
    setError("No se pudo reproducir. Prueba la descarga o vuelve a intentarlo.");
  }
  return (
    <section className="my-3 min-w-0 border border-[var(--forge-control)] bg-surface px-3 py-2 text-[13px]" aria-label={title} data-forge-media={mediaKey}>
      <h3 className="forge-label text-[11px] text-text-muted">{level === "módulo" ? "Módulo completo" : "Esta lección"} · NotebookLM</h3>
      {!error && !files && <p role="status" className="mt-1 text-text-muted">Consultando material…</p>}
      {!error && files && !kinds.length && <p className="mt-1 text-text-muted">Audio y video pendientes de publicación.</p>}
      {files && kinds.map(kind => {
        const f = formats[kind];
        return <div key={kind} className="mt-1 flex flex-wrap items-center justify-between gap-x-2">
          <button type="button" className="flex min-h-11 flex-wrap items-center gap-x-2 text-left font-medium text-text" aria-pressed={active === kind}
            onClick={() => { setError(""); setActive(active === kind ? null : kind); }}>
            <span aria-hidden>{active === kind ? "×" : "▶"}</span>
            {active === kind ? "Cerrar" : f.action} {f.name.toLowerCase()}
            <span className="text-xs text-text-muted">{f.language}</span>
          </button>
          <a className="inline-flex min-h-11 items-center gap-1 underline underline-offset-4" href={`${endpoint}?file=${kind}&download=1`}
            aria-label={`Descargar ${f.name.toLowerCase()} · ${level} ${mediaKey}`}>
            ↓ Descargar <span className="tnum text-xs text-text-muted">{(files[kind] / 1e6).toFixed(1)} MB</span>
          </a>
        </div>;
      })}
      {active === "audio" && <audio aria-label={`Audio · ${level}`} className="mb-2 w-full" controls autoPlay src={`${endpoint}?file=audio`} onError={playerError} />}
      {active === "video" && <video aria-label={`Video · ${level}`} className="mb-2 aspect-video max-h-[65dvh] w-full bg-black" controls autoPlay playsInline src={`${endpoint}?file=video`} onError={playerError} />}
      {error && <div role="status" className="text-text-muted">{error} <button type="button" className="min-h-11 px-2 text-text underline" onClick={() => { setError(""); setAttempt(n => n + 1); }}>Reintentar</button></div>}
    </section>
  );
}
