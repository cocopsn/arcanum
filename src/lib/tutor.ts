import type { ReadModel } from "@/core/read-model";
import { retrievability } from "@/core/mastery";
import { msToDays } from "@/core/time";
import { prereqsOf } from "@/core/roadmap";
import { contentForModule } from "@/lib/subject-content";
import type { ForgeWork } from "@/forge/model/cell-work";

// RAG retrieval for the per-module tutor (Bloque 6, Kee pattern). Local-first: the
// context is RETRIEVED from the projected read-model (notes, mastery, prereqs, topic)
// on the CLIENT, then the Edge Function ARMS the adversarial prompt and calls the
// model. Pure; `nowMs` explicit. See AGENT.md for the agent design + the future
// door to a direct Kee integration.

export interface TutorNote {
  title: string;
  excerpt: string;
}

export interface TutorContext {
  question: string;
  topicTitle: string;
  /** authored topic summary, or null if none curated */
  topicSummary: string | null;
  /** canonical source URLs of the cell — anchors the answer to the real material */
  sources: string[];
  status: string;
  masteryPct: number;
  prereqTitles: string[];
  /** the user's own notes for this module — the retrieval core of the RAG */
  notes: TutorNote[];
  /** Forge cells only: the mission, its criteria and everything the learner has done in the cell */
  trabajo?: TutorWork;
  dominada?: boolean;
  falta?: string;
}

export type TutorWork = ForgeWork & { mision: string; defensa: string; criterios: string[] };

const EXCERPT = 280;

export function buildTutorContext(
  rm: ReadModel,
  moduleId: string,
  question: string,
  nowMs: number,
  forge?: { trabajo: TutorWork; dominada: boolean; falta: string },
): TutorContext | null {
  const m = rm.modules.find((x) => x.id === moduleId);
  if (!m) return null;
  const nowDays = msToDays(nowMs);
  const byId = new Map(rm.modules.map((x) => [x.id, x]));

  const prereqTitles = prereqsOf(moduleId, rm.edges)
    .map((pid) => byId.get(pid)?.title)
    .filter((t): t is string => Boolean(t));

  const notes: TutorNote[] = rm.notes
    .filter((n) => n.moduleId === moduleId)
    .map((n) => ({
      title: n.title || "(sin título)",
      excerpt: n.markdown.replace(/\s+/g, " ").trim().slice(0, EXCERPT),
    }));

  const content = contentForModule(moduleId);
  return {
    question: question.trim(),
    topicTitle: m.title,
    topicSummary: content?.summary ?? null,
    sources: content?.sourceUrls ?? [],
    status: m.status,
    // a Forge cell is dominated only by an approved verdict: the time-based retention is not mastery there
    masteryPct: forge ? (forge.dominada ? 100 : 0) : Math.round(retrievability(m.S, m.lastReinforcedDays, nowDays) * 100),
    prereqTitles,
    notes,
    ...(forge ?? {}),
  };
}
