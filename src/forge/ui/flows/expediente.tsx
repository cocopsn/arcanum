"use client";
import type { ForgeItemOf } from "@/forge/bank/registry";
import type { FlowProps } from "@/forge/ui/flow-contract";
import { CampoArtefacto, MarcoArtefacto, registros, SinItem, useArtefacto } from "./artefacto";

// The `expediente` flow (design §9.5): design → evidence → the second pass is revealed → evidence → the third →
// evidence. A pass is never painted before the previous one is in the log (CA-40).

export default function ExpedienteEditor(props: FlowProps) {
  const estado = useArtefacto(props);
  const items = typeof estado.banco === "object" ? estado.banco.items : [];
  const item = items.find((i): i is ForgeItemOf<"expediente"> => i.type === "expediente");
  const pasadas = [1, 2, 3].map((n) => (item ? registros(estado.events ?? [], props.cellId, "expediente", `pasada-${n}`, item.itemId).at(-1) : undefined));
  const adjunto = pasadas.every(Boolean) ? pasadas.map((p) => p!.id) : null;
  return (
    <MarcoArtefacto props={props} estado={estado} flujo="expediente" adjunto={adjunto}>
      {() =>
        !item ? (
          <SinItem />
        ) : (
          <>
            {(["Tu diseño", "Pasada 2: cambia una condición", "Pasada 3: incidente"] as const).map((titulo, i) => (
              <CampoArtefacto
                key={titulo}
                n={i + 1}
                titulo={titulo}
                campo={`pasada-${i + 1}`}
                estado={estado}
                cerrado={i > 0 && !pasadas[i - 1]}
                guardado={pasadas[i] ? String(pasadas[i]!.data.texto ?? "") : undefined}
                boton={`Registrar la pasada ${i + 1}`}
                ayuda={i === 0 ? (estado.cell?.sd?.plantilla ?? "Incluye aquí lo que pide «Tu entregable».") : "Explica qué cambia y qué preservas, sin borrar lo anterior."}
                onGuardar={(texto) => estado.registrar({ itemId: item.itemId, type: "expediente", phase: `pasada-${i + 1}`, data: { texto } })}
              >
                <p className="whitespace-pre-wrap text-[13px]">{[item.statement, item.data.pasada2, item.data.pasada3][i]}</p>
              </CampoArtefacto>
            ))}
          </>
        )
      }
    </MarcoArtefacto>
  );
}
