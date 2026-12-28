const WORLD_ART = new Set(["itc", "fred", "competitiva", "aleman", "oa", "forge"]);

const FORGE_ROUTE_ART = new Set([
  "f0",
  "a1",
  "a2",
  "s1",
  "s2",
  "p1",
  "p2",
  "p3",
  "p4",
  "p5",
  "f1",
  "f2",
  "sw1",
  "sw2",
  "sw3",
  "sw4",
  "diagnostico",
  "retos",
  "expedientes",
]);

/** Hero art for a subject world; null when no illustration was authored for the slug. */
export function worldArt(slug: string): string | null {
  return WORLD_ART.has(slug) ? `/art/worlds/${slug}.png` : null;
}

/** Route art for an Engineering Forge path; null when the slug has no illustration. */
export function forgeRouteArt(slug: string): string | null {
  return FORGE_ROUTE_ART.has(slug) ? `/art/forge/${slug}.png` : null;
}

export const RETRO_STAGE_ART = "/art/retro/eval-stage.png";
