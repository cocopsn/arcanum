import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/app/providers", async () => (await import("@/forge/__tests__/helpers/flow-envelope")).providersMock);
vi.mock("@/sync/ai", () => ({ askTutor: vi.fn(async () => ({ provider: "falso", answer: "respuesta del tutor" })) }));
const forgeTutorExtra = vi.hoisted(() => vi.fn());
vi.mock("@/forge/tutor-work", () => ({ forgeTutorExtra }));

import { createEnvelope } from "@/forge/__tests__/helpers/flow-envelope";
import { TutorSheet } from "@/ui/subject/TutorSheet";
import { forgeCellId } from "@/forge/ids";

const AVISO = /No se pudo leer tu trabajo de esta celda/;

describe("TutorSheet · the work of a Forge cell", () => {
  afterEach(cleanup);

  async function pedirRetro() {
    await createEnvelope();
    render(<TutorSheet moduleId={forgeCellId("F0-01")} accent="#888888" onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Dame retro de mi trabajo" }));
    await screen.findByDisplayValue("respuesta del tutor");
  }

  it("says so when the work could not be read", async () => {
    forgeTutorExtra.mockRejectedValue(new Error("sin chunk"));
    await pedirRetro();
    expect(screen.queryByText(AVISO), "el tutor respondió sin el trabajo y no lo avisó").not.toBeNull();
  });

  it("says nothing when the work travelled", async () => {
    forgeTutorExtra.mockResolvedValue({ trabajo: { notas: [], muros: [], insights: [], practica: [], mision: "m", defensa: "d", criterios: [] }, dominada: false, falta: "" });
    await pedirRetro();
    expect(screen.queryByText(AVISO)).toBeNull();
  });
});
