"use client";

import type {
  EmotionType,
  SpeechTone,
} from "@/lib/companion/makimaPersona";
import type { VisualPoseId } from "@/lib/companion/manifest";
import type { KineticGestureId } from "@/lib/companion/gestureLibrary";

export interface SpeechChoreographyBeat {
  /** Normalized utterance progress (0..1) aligned to real clause boundaries */
  atProgress: number;
  visualPose: VisualPoseId;
  /** Smooth kinetic gesture triggered right as this spoken clause begins */
  kineticGesture?: KineticGestureId;
  /** Optional subtle micro-nod emphasis when entering this beat */
  nod?: boolean;
}

export interface SpeechChoreographyPlan {
  beats: SpeechChoreographyBeat[];
}

interface ParsedClause {
  text: string;
  startProgress: number;
  endsWithQuestion: boolean;
  endsWithExclaim: boolean;
}

/**
 * Splits spoken text into real timed clauses based on actual character lengths and
 * punctuation boundaries (comma, period, ?, !, …) so gestures fire RIGHT on clause starts.
 */
function parseTimedClauses(clean: string): ParsedClause[] {
  const rawParts = clean
    .match(/[^,.!?…]+[,.!?…]*/g)
    ?.map((s) => s.trim())
    .filter((s) => s.length >= 3);

  if (!rawParts || rawParts.length === 0) {
    return [
      {
        text: clean,
        startProgress: 0,
        endsWithQuestion: clean.includes("?"),
        endsWithExclaim: clean.includes("!"),
      },
    ];
  }

  // Merge tiny trailing fragments (<12 chars) into previous clause so transitions never feel frantic
  const merged: string[] = [];
  for (const part of rawParts) {
    if (merged.length > 0 && part.length < 12) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${part}`;
    } else {
      merged.push(part);
    }
  }

  const totalChars = Math.max(
    1,
    merged.reduce((sum, s) => sum + s.length, 0)
  );
  let cursor = 0;
  return merged.map((text, idx) => {
    const startProgress = idx === 0 ? 0 : Math.min(0.86, cursor / totalChars);
    cursor += text.length;
    return {
      text,
      startProgress,
      endsWithQuestion: text.includes("?"),
      endsWithExclaim: text.includes("!"),
    };
  });
}

function pickClauseGesture(
  clause: ParsedClause,
  emotion: EmotionType,
  speechTone: SpeechTone,
  beatIndex: number
): KineticGestureId {
  const lower = clause.text.toLowerCase();

  if (emotion === "angry" || speechTone === "stern") {
    return beatIndex === 0 ? "cold_glare_lock" : "exasperated_sigh";
  }
  if (emotion === "pout") {
    return beatIndex === 0 ? "pout_shake" : "exasperated_sigh";
  }
  if (speechTone === "surprised") {
    return beatIndex === 0 ? "startle_recoil" : "shy_cover_shrink";
  }
  if (clause.endsWithQuestion) {
    return "curious_double_tilt";
  }
  if (
    /\b(sayang|manis|hangat|pelan|tenang|sini|bareng|bersama|kangen)\b/.test(
      lower
    ) ||
    speechTone === "affectionate" ||
    emotion === "shy"
  ) {
    return beatIndex === 0 ? "warm_tilt" : "soft_nod";
  }
  if (
    /\b(hebat|keren|mantap|bagus|benar|sempurna|bangga|selamat)\b/.test(
      lower
    ) ||
    emotion === "proud" ||
    emotion === "joy" ||
    speechTone === "proud"
  ) {
    return beatIndex === 0 ? "clap_pulse" : "warm_tilt";
  }
  if (
    emotion === "tease" ||
    emotion === "winking" ||
    speechTone === "teasing"
  ) {
    return beatIndex === 0 ? "tease_wink_lean" : "playful_sway";
  }
  if (clause.endsWithExclaim) {
    return beatIndex === 0 ? "lecture_lean_in" : "soft_nod";
  }
  return beatIndex === 0 ? "lecture_lean_in" : "soft_nod";
}

/**
 * Generates a cohesive, clause-synced speech gesture arc directly from the spoken sentence,
 * base pose, emotion, and tone. Avoids jarring silhouette jumps (like front -> 3/4 side mid-sentence)
 * and synchronizes each kinetic movement right onto actual clause boundaries.
 */
export function buildSpeechChoreography(params: {
  text: string;
  basePose: VisualPoseId;
  emotion: EmotionType;
  speechTone: SpeechTone;
}): SpeechChoreographyPlan {
  const { text, basePose, emotion, speechTone } = params;
  const clean = text.trim();
  const clauses = parseTimedClauses(clean);

  if (basePose === "sleepy") {
    return {
      beats: [
        { atProgress: 0, visualPose: "sleepy", kineticGesture: "sleepy_drift" },
      ],
    };
  }

  // Keep 3/4 profile cohesive if already in `side` (no jarring snap mid-sentence)
  if (basePose === "side") {
    return {
      beats: [
        {
          atProgress: 0,
          visualPose: "side",
          kineticGesture:
            emotion === "angry" || speechTone === "stern"
              ? "turn_away_dismiss"
              : "warm_tilt",
        },
      ],
    };
  }

  const openingGesture = pickClauseGesture(clauses[0], emotion, speechTone, 0);

  // Short 1-clause replies stay gracefully on 1 pose with a single synced opening kinetic gesture
  if (clean.length < 36 || clauses.length < 2) {
    return {
      beats: [
        {
          atProgress: 0,
          visualPose: basePose,
          kineticGesture: openingGesture,
          nod: openingGesture === "soft_nod",
        },
      ],
    };
  }

  // Pick at most 2–3 well-spaced clause beats (minimum 0.28 progress apart so transitions stay silky!)
  const secondClause =
    clauses.find((c, i) => i > 0 && c.startProgress >= 0.28) ?? clauses[1];
  const thirdClause =
    clauses.length >= 3 && clean.length >= 82
      ? clauses.find(
          (c) => c.startProgress >= Math.max(0.62, secondClause.startProgress + 0.26)
        )
      : undefined;

  const p2 = Math.max(0.34, Math.min(0.66, secondClause.startProgress));
  const p3 = thirdClause
    ? Math.max(p2 + 0.24, Math.min(0.84, thirdClause.startProgress))
    : null;

  const g2 = pickClauseGesture(secondClause, emotion, speechTone, 1);
  const g3 = thirdClause
    ? pickClauseGesture(thirdClause, emotion, speechTone, 2)
    : undefined;

  if (emotion === "angry" || speechTone === "stern" || basePose === "angry") {
    return {
      beats: p3
        ? [
            { atProgress: 0, visualPose: "angry", kineticGesture: "cold_glare_lock" },
            { atProgress: p2, visualPose: "annoyed", kineticGesture: g2 },
            { atProgress: p3, visualPose: "annoyed", kineticGesture: "exasperated_sigh", nod: true },
          ]
        : [
            { atProgress: 0, visualPose: "angry", kineticGesture: "cold_glare_lock" },
            { atProgress: p2, visualPose: "annoyed", kineticGesture: g2 },
          ],
    };
  }

  if (
    speechTone === "surprised" ||
    basePose === "startle" ||
    basePose === "shocked"
  ) {
    return {
      beats: p3
        ? [
            { atProgress: 0, visualPose: "shocked", kineticGesture: "startle_recoil" },
            { atProgress: p2, visualPose: "flustered", kineticGesture: "shy_cover_shrink" },
            { atProgress: p3, visualPose: "shy", kineticGesture: "soft_nod", nod: true },
          ]
        : [
            { atProgress: 0, visualPose: "shocked", kineticGesture: "startle_recoil" },
            { atProgress: p2, visualPose: "flustered", kineticGesture: "shy_cover_shrink", nod: true },
          ],
    };
  }

  if (emotion === "pout" || basePose === "pout" || basePose === "annoyed") {
    return {
      beats: p3
        ? [
            { atProgress: 0, visualPose: "annoyed", kineticGesture: "pout_shake" },
            { atProgress: p2, visualPose: "pout", kineticGesture: "exasperated_sigh" },
            { atProgress: p3, visualPose: "idle_lip", kineticGesture: "soft_nod", nod: true },
          ]
        : [
            { atProgress: 0, visualPose: "annoyed", kineticGesture: "pout_shake" },
            { atProgress: p2, visualPose: "pout", kineticGesture: "exasperated_sigh" },
          ],
    };
  }

  if (
    emotion === "joy" ||
    basePose === "celebrate" ||
    basePose === "heart_hands" ||
    basePose === "cute_peace"
  ) {
    const startPose =
      basePose === "cute_peace" || basePose === "heart_hands"
        ? basePose
        : "praise_clap";
    return {
      beats: p3
        ? [
            { atProgress: 0, visualPose: startPose, kineticGesture: openingGesture, nod: true },
            { atProgress: p2, visualPose: "smile", kineticGesture: "warm_tilt" },
            { atProgress: p3, visualPose: "heart_hands", kineticGesture: g3 ?? "soft_nod" },
          ]
        : [
            { atProgress: 0, visualPose: startPose, kineticGesture: openingGesture },
            { atProgress: p2, visualPose: "smile", kineticGesture: "warm_tilt", nod: true },
          ],
    };
  }

  if (emotion === "proud" || basePose === "praise_clap" || basePose === "smug") {
    const startPose = basePose === "smug" ? "smug" : "praise_clap";
    return {
      beats: p3
        ? [
            { atProgress: 0, visualPose: startPose, kineticGesture: openingGesture, nod: true },
            { atProgress: p2, visualPose: "encourage", kineticGesture: g2 },
            { atProgress: p3, visualPose: "smile", kineticGesture: "warm_tilt" },
          ]
        : [
            { atProgress: 0, visualPose: startPose, kineticGesture: openingGesture, nod: true },
            { atProgress: p2, visualPose: "smile", kineticGesture: "warm_tilt" },
          ],
    };
  }

  if (
    emotion === "tease" ||
    emotion === "winking" ||
    speechTone === "teasing" ||
    basePose === "tease"
  ) {
    return {
      beats: p3
        ? [
            { atProgress: 0, visualPose: basePose === "tease" ? "tease" : "smug", kineticGesture: "tease_wink_lean" },
            { atProgress: p2, visualPose: basePose === "tease" ? "smug" : "tease", kineticGesture: g2 },
            { atProgress: p3, visualPose: "idle_lip", kineticGesture: "warm_tilt" },
          ]
        : [
            { atProgress: 0, visualPose: basePose === "tease" ? "tease" : "smug", kineticGesture: "tease_wink_lean" },
            { atProgress: p2, visualPose: "smile", kineticGesture: g2 },
          ],
    };
  }

  if (basePose === "think" || basePose === "think_alt") {
    return {
      beats: p3
        ? [
            { atProgress: 0, visualPose: basePose, kineticGesture: "curious_double_tilt" },
            { atProgress: p2, visualPose: "encourage", kineticGesture: "lecture_lean_in", nod: true },
            { atProgress: p3, visualPose: "smile", kineticGesture: "soft_nod" },
          ]
        : [
            { atProgress: 0, visualPose: basePose, kineticGesture: "curious_double_tilt" },
            { atProgress: p2, visualPose: "encourage", kineticGesture: "lecture_lean_in", nod: true },
          ],
    };
  }

  if (emotion === "concerned" || speechTone === "comforting") {
    return {
      beats: p3
        ? [
            { atProgress: 0, visualPose: "cute_cheek", kineticGesture: "warm_tilt" },
            { atProgress: p2, visualPose: "encourage", kineticGesture: "soft_nod", nod: true },
            { atProgress: p3, visualPose: "smile", kineticGesture: "warm_tilt" },
          ]
        : [
            { atProgress: 0, visualPose: "cute_cheek", kineticGesture: "warm_tilt" },
            { atProgress: p2, visualPose: "smile", kineticGesture: "soft_nod", nod: true },
          ],
    };
  }

  if (
    emotion === "shy" ||
    speechTone === "affectionate" ||
    basePose === "shy" ||
    basePose === "flustered" ||
    basePose === "cute_cheek"
  ) {
    const startPose = basePose === "flustered" ? "flustered" : "shy";
    return {
      beats: p3
        ? [
            { atProgress: 0, visualPose: startPose, kineticGesture: "warm_tilt" },
            { atProgress: p2, visualPose: "cute_cheek", kineticGesture: g2, nod: true },
            { atProgress: p3, visualPose: "smile", kineticGesture: "soft_nod" },
          ]
        : [
            { atProgress: 0, visualPose: startPose, kineticGesture: "warm_tilt" },
            { atProgress: p2, visualPose: "smile", kineticGesture: g2, nod: true },
          ],
    };
  }

  // Default warm conversational flow
  return {
    beats: p3
      ? [
          { atProgress: 0, visualPose: basePose, kineticGesture: openingGesture },
          { atProgress: p2, visualPose: "encourage", kineticGesture: g2, nod: true },
          { atProgress: p3, visualPose: "smile", kineticGesture: g3 ?? "warm_tilt" },
        ]
      : [
          { atProgress: 0, visualPose: basePose, kineticGesture: openingGesture },
          {
            atProgress: p2,
            visualPose: basePose === "encourage" ? "smile" : "encourage",
            kineticGesture: g2,
            nod: true,
          },
        ],
  };
}

/** Looks up the active choreographed pose & kinetic gesture for the current playback progress (0..1) */
export function sampleChoreographyPose(
  plan: SpeechChoreographyPlan | null,
  progress: number
): SpeechChoreographyBeat | null {
  if (!plan || plan.beats.length === 0) return null;
  const p = Math.max(0, Math.min(1, progress));
  let active = plan.beats[0];
  for (let i = 1; i < plan.beats.length; i++) {
    if (p >= plan.beats[i].atProgress) {
      active = plan.beats[i];
    } else {
      break;
    }
  }
  return active;
}
