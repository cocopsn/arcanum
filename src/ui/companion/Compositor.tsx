// Compositor del compañero (design §12.5, §14.4): el campo donde el aprendiz escribe, el selector de fase, los chips de
// pedido/nivel y el botón que se vuelve «Cancelar» (cuadrado) mientras hay una consulta. El compositor cuenta 1-2,000
// caracteres. Sólo clases cmp-*. No lee el value de ningún otro campo: es su propio textarea controlado.
"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { FASES, PEDIDOS, type Fase, type Pedido } from "@/lib/companion/tipos";

export interface CompositorProps {
  /** hay una consulta en curso: el botón es «Cancelar» */
  enCurso: boolean;
  fase: Fase;
  faseInferida: Fase;
  onFase: (f: Fase) => void;
  onEnviar: (texto: string, pedido: Pedido) => void;
  onCancelar: () => void;
}

const MAX = 2_000;

export function Compositor({ enCurso, fase, faseInferida, onFase, onEnviar, onCancelar }: CompositorProps) {
  const [texto, setTexto] = useState("");
  const [pedido, setPedido] = useState<Pedido>("explicar");
  const entrada = useRef<HTMLTextAreaElement>(null);
  const opciones = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    const el = entrada.current!;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [texto]);
  const limpio = texto.trim();
  const puedeEnviar = limpio.length >= 1 && limpio.length <= MAX && !enCurso;

  return (
    <form
      className="cmp-compositor"
      onSubmit={(e) => {
        e.preventDefault();
        if (!puedeEnviar) return;
        if (opciones.current) opciones.current.open = false;
        onEnviar(limpio, pedido);
        setTexto("");
      }}
    >
      <textarea
        ref={entrada}
        rows={1}
        className="cmp-entrada"
        aria-label="Tu pregunta al compañero"
        value={texto}
        maxLength={MAX}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="Pregunta lo que quieras…"
        onKeyDown={e => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (puedeEnviar) e.currentTarget.form?.requestSubmit();
          } else if (e.key === "Escape" && enCurso) {
            e.stopPropagation();
            onCancelar();
          }
        }}
      />
      <div className="cmp-compositor-pie">
        <details ref={opciones} className="cmp-opciones" onKeyDown={e => {
          if (e.key === "Escape" && e.currentTarget.open) {
            e.stopPropagation();
            e.currentTarget.open = false;
            entrada.current?.focus();
          }
        }}>
          <summary>Modo · {pedido}</summary>
          <div className="cmp-ajustes">
            <div className="cmp-pedido-fila">
              {PEDIDOS.map(p => <button key={p} type="button" className={p === pedido ? "cmp-chip cmp-chip-activo" : "cmp-chip"}
                aria-pressed={p === pedido} onClick={() => { setPedido(p); opciones.current!.open = false; entrada.current?.focus(); }}>{p}</button>)}
            </div>
            <label className="cmp-fase-label">Fase
              <select className="cmp-fase-select" value={fase} onChange={e => onFase(e.target.value as Fase)}>
                {FASES.map(f => <option key={f} value={f}>{f}{f === faseInferida ? " (inferida)" : ""}</option>)}
              </select>
            </label>
          </div>
        </details>
        {texto.length >= MAX - 200 && <span className="cmp-contador">{texto.length}/{MAX}</span>}
        {enCurso ? (
          <button type="button" className="cmp-boton cmp-cancelar" aria-label="Cancelar" onClick={onCancelar}>
            <span className="cmp-cuadro" aria-hidden="true" />
          </button>
        ) : (
          <button type="submit" className="cmp-boton cmp-enviar" aria-label="Enviar" disabled={!puedeEnviar}>
            ↑
          </button>
        )}
      </div>
    </form>
  );
}
