"use client";

import type {
  EmotionType,
  SpeechTone,
} from "@/lib/companion/makimaPersona";
import type { VisualPoseId } from "@/lib/companion/manifest";

export interface SpeechChoreographyBeat {
  /** Normalized utterance progress (0..1) when this gesture beat activates */
  atProgress: number;
  visualPose: VisualPoseId;
  /** Optional micro-nod emphasis when entering this beat */
  nod?: boolean;
}

export interface SpeechChoreographyPlan {
  beats: SpeechChoreographyBeat[];
}

/**
 * Generates a natural multi-beat mid-speech gesture arc from the spoken sentence,
 * base pose, emotion, and tone so Makima flows smoothly between complementary
 * gestures at clause pauses instead of staying frozen in 1 pose for an entire reply.
 */
export function buildSpeechChoreography(params: {
  text: string;
  basePose: VisualPoseId;
  emotion: EmotionType;
  speechTone: SpeechTone;
}): SpeechChoreographyPlan {
  const { text, basePose, emotion, speechTone } = params;
  const clean = text.trim();

  // Short 1-clause replies stay clean on their primary gesture (zero frantic switching)
  const clauses = clean
    .split(/(?:[,.!?…]|\.{2,})+/)
    .map((c) => c.trim())
    .filter((c) => c.length >= 4);

  if (clean.length < 42 || clauses.length < 2) {
    return {
      beats: [{ atProgress: 0, visualPose: basePose }],
    };
  }

  // Pick natural complementary 2- or 3-beat gesture arcs matching the active emotion/tone
  const hasThreeBeats = clauses.length >= 3 && clean.length >= 78;

  if (basePose === "sleepy") {
    return {
      beats: [{ atProgress: 0, visualPose: "sleepy" }],
    };
  }

  if (emotion === "angry" || speechTone === "stern" || basePose === "angry") {
    return {
      beats: hasThreeBeats
        ? [
            { atProgress: 0, visualPose: "angry" },
            { atProgress: 0.45, visualPose: "annoyed" },
            { atProgress: 0.78, visualPose: "side", nod: true },
          ]
        : [
            { atProgress: 0, visualPose: "angry" },
            { atProgress: 0.56, visualPose: "annoyed" },
          ],
    };
  }

  if (
    speechTone === "surprised" ||
    basePose === "startle" ||
    basePose === "shocked"
  ) {
    return {
      beats: hasThreeBeats
        ? [
            { atProgress: 0, visualPose: "shocked" },
            { atProgress: 0.42, visualPose: "flustered", nod: true },
            { atProgress: 0.78, visualPose: "annoyed" },
          ]
        : [
            { atProgress: 0, visualPose: "shocked" },
            { atProgress: 0.54, visualPose: "flustered", nod: true },
          ],
    };
  }

  if (emotion === "pout" || basePose === "pout" || basePose === "annoyed") {
    return {
      beats: hasThreeBeats
        ? [
            { atProgress: 0, visualPose: "annoyed" },
            { atProgress: 0.46, visualPose: "idle_lip" },
            { atProgress: 0.78, visualPose: "pout", nod: true },
          ]
        : [
            { atProgress: 0, visualPose: "annoyed" },
            { atProgress: 0.56, visualPose: "pout" },
          ],
    };
  }

  if (
    emotion === "joy" ||
    basePose === "celebrate" ||
    basePose === "heart_hands" ||
    basePose === "cute_peace"
  ) {
    return {
      beats: hasThreeBeats
        ? [
            { atProgress: 0, visualPose: "praise_clap", nod: true },
            { atProgress: 0.42, visualPose: "heart_hands" },
            { atProgress: 0.8, visualPose: "smile" },
          ]
        : [
            { atProgress: 0, visualPose: basePose === "cute_peace" ? "cute_peace" : "heart_hands" },
            { atProgress: 0.6, visualPose: "smile", nod: true },
          ],
    };
  }

  if (emotion === "proud" || basePose === "praise_clap" || basePose === "smug") {
    return {
      beats: hasThreeBeats
        ? [
            { atProgress: 0, visualPose: "smug", nod: true },
            { atProgress: 0.48, visualPose: "praise_clap" },
            { atProgress: 0.8, visualPose: "smile" },
          ]
        : [
            { atProgress: 0, visualPose: basePose === "smug" ? "smug" : "praise_clap", nod: true },
            { atProgress: 0.56, visualPose: "smile" },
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
      beats: hasThreeBeats
        ? [
            { atProgress: 0, visualPose: "smug" },
            { atProgress: 0.4, visualPose: "tease" },
            { atProgress: 0.8, visualPose: "idle_lip" },
          ]
        : [
            { atProgress: 0, visualPose: basePose === "tease" ? "tease" : "smug" },
            { atProgress: 0.54, visualPose: basePose === "tease" ? "smug" : "tease" },
          ],
    };
  }

  if (basePose === "think" || basePose === "think_alt") {
    return {
      beats: hasThreeBeats
        ? [
            { atProgress: 0, visualPose: "think" },
            { atProgress: 0.42, visualPose: "think_alt", nod: true },
            { atProgress: 0.78, visualPose: "encourage" },
          ]
        : [
            { atProgress: 0, visualPose: basePose },
            { atProgress: 0.55, visualPose: "encourage", nod: true },
          ],
    };
  }

  if (emotion === "concerned" || speechTone === "comforting") {
    return {
      beats: hasThreeBeats
        ? [
            { atProgress: 0, visualPose: "think_alt" },
            { atProgress: 0.38, visualPose: "encourage", nod: true },
            { atProgress: 0.78, visualPose: "cute_cheek" },
          ]
        : [
            { atProgress: 0, visualPose: "encourage" },
            { atProgress: 0.58, visualPose: "smile", nod: true },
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
    return {
      beats: hasThreeBeats
        ? [
            { atProgress: 0, visualPose: basePose === "flustered" ? "flustered" : "shy" },
            { atProgress: 0.44, visualPose: "cute_cheek", nod: true },
            { atProgress: 0.8, visualPose: "smile" },
          ]
        : [
            { atProgress: 0, visualPose: basePose === "flustered" ? "flustered" : "cute_cheek" },
            { atProgress: 0.56, visualPose: "smile", nod: true },
          ],
    };
  }

  // Default warm conversational flow
  return {
    beats: hasThreeBeats
      ? [
          { atProgress: 0, visualPose: basePose },
          { atProgress: 0.44, visualPose: "encourage", nod: true },
          { atProgress: 0.8, visualPose: "smile" },
        ]
      : [
          { atProgress: 0, visualPose: basePose },
          { atProgress: 0.56, visualPose: basePose === "encourage" ? "smile" : "encourage", nod: true },
        ],
  };
}

/** Looks up the active choreographed pose for the current playback progress (0..1) */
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
