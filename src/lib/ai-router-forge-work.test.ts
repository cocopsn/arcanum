import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// The Edge asks both the tutor and the judge to quote the learner's own work. The e2e (e2e/forge-celda.cjs) checks
// the built prompts; this keeps the instructions from disappearing without a browser run.
const src = readFileSync("supabase/functions/ai-router/index.ts", "utf8");

describe("ai-router · the learner's work in the prompts", () => {
  it("the tutor quotes the work of a Forge cell and does not write the delivery", () => {
    expect(src).toContain("context.trabajo");
    expect(src).toContain("cita textualmente entre comillas al menos ");
    expect(src).toContain("redactes la entrega por él");
  });

  it("forge_judge quotes the delivery and says what each failed criterion is missing", () => {
    expect(src).toContain("El feedback cita textualmente entre comillas fragmentos de la entrega");
    expect(src).toContain("qué falta para lograrla");
    expect(src).toContain("la EVIDENCIA DEL APRENDIZ, con su cuaderno,");
  });
});
