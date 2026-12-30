import { createEmptyCard } from "ts-fsrs";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type QuizDifficulty,
  type QuizItem,
  type StudyModule,
  type WorkspaceTabId,
} from "@/lib/db/dexie";
import {
  deleteModuleCascade,
  saveModuleOutputToDb,
  updateModuleMetadata,
} from "@/lib/db/modulePersistence";
import { exportAlbetLearnBackup } from "@/lib/db/backup";
import { generateOfflineModuleOutput } from "@/lib/ai/offlineFallback";
import { useSettingsStore } from "@/store/useSettingsStore";
import { playCorrect, playNodeUnlock, playTick } from "@/lib/audio/soundEngine";

export type AgentNavigationTarget =
  | "home"
  | "upload"
  | "analytics"
  | "ai-studio"
  | "settings"
  | "settings_voice"
  | "settings_study"
  | "rank_ladder"
  | "command_palette"
  | "tutor_sidebar"
  | "boss"
  | "blitz"
  | "revenge"
  | "guided"
  | WorkspaceTabId;

export type AgentAction =
  | {
      type: "navigate";
      target: AgentNavigationTarget;
      label?: string;
    }
  | {
      type: "select_module";
      moduleQuery: string;
      openWorkspace?: boolean;
      label?: string;
    }
  | {
      type: "create_flashcards";
      cards: { front: string; back: string; hint?: string; nodeTitle?: string }[];
      label?: string;
    }
  | {
      type: "create_quizzes";
      questions: {
        question: string;
        options?: string[];
        correctAnswer: string;
        explanation: string;
        difficulty?: QuizDifficulty;
        nodeTitle?: string;
      }[];
      label?: string;
    }
  | {
      type: "create_concept_node";
      title: string;
      microLesson: string;
      workedExample?: string;
      examWeight?: number;
      label?: string;
    }
  | {
      type: "append_note";
      heading: string;
      markdown: string;
      label?: string;
    }
  | {
      type: "mark_node_mastered";
      nodeQuery: string;
      label?: string;
    }
  | {
      type: "update_setting";
      setting:
        | "theme"
        | "zenMode"
        | "quizQuestionCount"
        | "quizDifficulty"
        | "masteryGating"
        | "soundEnabled"
        | "reducedMotion"
        | "dailyGoalMinutes"
        | "language"
        | "depth"
        | "tutorStyle";
      value: string | number | boolean;
      label?: string;
    }
  | {
      type: "create_module";
      title: string;
      textContent: string;
      label?: string;
    }
  | {
      type: "resize_companion";
      scalePercent?: number;
      delta?: number;
      label?: string;
    }
  | {
      type: "control_companion";
      voiceSource?: "gemini" | "neural" | "elevenlabs" | "browser" | "mute";
      geminiVoice?: "auto" | "Leda" | "Achernar" | "Despina" | "Aoede" | "Kore";
      edgeVoice?: "id-ID-GadisNeural" | "ms-MY-YasminNeural";
      voicePreset?: "sweet" | "alluring" | "natural";
      voiceVolume?: number;
      pose?: string;
      chatCommand?: "clear" | "new_tab" | "test_voice";
      label?: string;
    }
  | {
      type: "manage_module";
      operation:
        | "rename"
        | "set_exam_date"
        | "toggle_pin"
        | "delete"
        | "export_backup";
      moduleQuery?: string;
      newTitle?: string;
      examDate?: string;
      label?: string;
    }
  | {
      type: "interact_screen";
      operation: "click_button" | "fill_input" | "scroll";
      targetText?: string;
      value?: string;
      direction?: "down" | "up" | "top" | "bottom";
      label?: string;
    }
  | {
      type: "control_pomodoro";
      command: "start" | "pause" | "reset";
      minutes?: 15 | 25 | 50;
      label?: string;
    };

export interface AgentActionReceipt {
  id: string;
  type: AgentAction["type"];
  ok: boolean;
  label: string;
  detail: string;
  followUpTarget?: AgentNavigationTarget;
}

export interface AppAgentBridge {
  navigate: (target: AgentNavigationTarget) => void;
  selectModule: (moduleId: string, openWorkspace?: boolean) => void;
  refreshData: (preferredModuleId?: string) => Promise<void>;
  getActiveModuleId: () => string | null;
  resizeCompanion?: (scalePercent?: number, delta?: number) => number;
  controlCompanion?: (
    cmd: Extract<AgentAction, { type: "control_companion" }>
  ) => string;
}

let registeredAppAgentBridge: AppAgentBridge | null = null;

export function registerAppAgentBridge(bridge: AppAgentBridge | null) {
  registeredAppAgentBridge = bridge;
}

export const AGENT_NAV_LABELS: Record<AgentNavigationTarget, string> = {
  home: "Beranda",
  upload: "Materi & Upload",
  analytics: "Progres & Analitik",
  "ai-studio": "Makima AI Studio",
  settings: "Pengaturan",
  settings_voice: "Pengaturan Suara & Makima",
  settings_study: "Pengaturan Belajar",
  rank_ladder: "Papan Rank RPG",
  command_palette: "Pencarian Cepat",
  tutor_sidebar: "Panel Tutor AI",
  graph: "Peta Konsep",
  guided: "Belajar Bertahap",
  notes: "Catatan Terstruktur",
  recall: "Flashcard Duel",
  quiz: "Kuis Adaptif",
  boss: "Arena Boss Bab",
  blitz: "Blitz 60 Detik",
  revenge: "Balas Dendam Miskonsepsi",
  podcast: "Podcast Audio",
  blurting: "Latihan Blurting",
  feynman: "Sidang Feynman",
  cram: "Mode H-1 Kilat",
  source: "Sumber Asli",
  capture: "Tempel Cepat",
};

export const VALID_AGENT_NAV_TARGETS = new Set<AgentNavigationTarget>([
  "home",
  "upload",
  "analytics",
  "ai-studio",
  "settings",
  "settings_voice",
  "settings_study",
  "rank_ladder",
  "command_palette",
  "tutor_sidebar",
  "boss",
  "blitz",
  "revenge",
  "guided",
  "graph",
  "notes",
  "recall",
  "quiz",
  "podcast",
  "blurting",
  "feynman",
  "cram",
  "source",
  "capture",
]);

export const VALID_AGENT_SETTINGS = new Set<
  Extract<AgentAction, { type: "update_setting" }>["setting"]
>([
  "theme",
  "zenMode",
  "quizQuestionCount",
  "quizDifficulty",
  "masteryGating",
  "soundEnabled",
  "reducedMotion",
  "dailyGoalMinutes",
  "language",
  "depth",
  "tutorStyle",
]);

/**
 * Validates and normalizes any raw action object emitted by either `/api/ai/companion`
 * (structured JSON) or `/api/ai/companion/stream` (`[ACTION:{...}]` real-time lines).
 */
export function sanitizeSingleAgentAction(raw: unknown): AgentAction | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const label =
    typeof item.label === "string" ? item.label.trim().slice(0, 120) : undefined;

  switch (item.type) {
    case "navigate": {
      const target = typeof item.target === "string" ? item.target.trim() : "";
      if (VALID_AGENT_NAV_TARGETS.has(target as AgentNavigationTarget)) {
        return {
          type: "navigate",
          target: target as AgentNavigationTarget,
          label,
        };
      }
      return null;
    }
    case "select_module": {
      const moduleQuery =
        typeof item.moduleQuery === "string" ? item.moduleQuery.trim() : "";
      if (!moduleQuery) return null;
      return {
        type: "select_module",
        moduleQuery,
        openWorkspace: Boolean(item.openWorkspace),
        label,
      };
    }
    case "create_flashcards": {
      if (!Array.isArray(item.cards) || item.cards.length === 0) return null;
      const cards = item.cards
        .filter(
          (c): c is { front: string; back: string; hint?: string; nodeTitle?: string } =>
            Boolean(
              c &&
                typeof c === "object" &&
                typeof (c as { front?: unknown }).front === "string" &&
                typeof (c as { back?: unknown }).back === "string"
            )
        )
        .slice(0, 12);
      return cards.length > 0 ? { type: "create_flashcards", cards, label } : null;
    }
    case "create_quizzes": {
      if (!Array.isArray(item.questions) || item.questions.length === 0) return null;
      const questions = item.questions
        .filter(
          (q): q is Record<string, unknown> =>
            Boolean(
              q &&
                typeof q === "object" &&
                typeof (q as { question?: unknown }).question === "string" &&
                typeof (q as { correctAnswer?: unknown }).correctAnswer === "string"
            )
        )
        .slice(0, 10)
        .map((q) => ({
          question: String(q.question),
          options: Array.isArray(q.options)
            ? q.options.map((o) => String(o)).slice(0, 5)
            : undefined,
          correctAnswer: String(q.correctAnswer),
          explanation:
            typeof q.explanation === "string" && q.explanation.trim()
              ? q.explanation
              : `Jawaban benar: ${String(q.correctAnswer)}`,
          difficulty:
            q.difficulty === "easy" ||
            q.difficulty === "medium" ||
            q.difficulty === "hard"
              ? (q.difficulty as QuizDifficulty)
              : undefined,
          nodeTitle: typeof q.nodeTitle === "string" ? q.nodeTitle : undefined,
        }));
      return questions.length > 0
        ? { type: "create_quizzes", questions, label }
        : null;
    }
    case "create_concept_node": {
      const title = typeof item.title === "string" ? item.title.trim() : "";
      const microLesson =
        typeof item.microLesson === "string" ? item.microLesson.trim() : "";
      if (!title || !microLesson) return null;
      return {
        type: "create_concept_node",
        title,
        microLesson,
        workedExample:
          typeof item.workedExample === "string" ? item.workedExample : undefined,
        examWeight:
          typeof item.examWeight === "number" ? item.examWeight : undefined,
        label,
      };
    }
    case "append_note": {
      const heading = typeof item.heading === "string" ? item.heading.trim() : "";
      const markdown =
        typeof item.markdown === "string" ? item.markdown.trim() : "";
      if (!heading || !markdown) return null;
      return { type: "append_note", heading, markdown, label };
    }
    case "mark_node_mastered": {
      const nodeQuery =
        typeof item.nodeQuery === "string" ? item.nodeQuery.trim() : "";
      if (!nodeQuery) return null;
      return { type: "mark_node_mastered", nodeQuery, label };
    }
    case "update_setting": {
      const setting = typeof item.setting === "string" ? item.setting.trim() : "";
      const val = item.value;
      if (
        VALID_AGENT_SETTINGS.has(
          setting as Extract<AgentAction, { type: "update_setting" }>["setting"]
        ) &&
        (typeof val === "string" ||
          typeof val === "number" ||
          typeof val === "boolean")
      ) {
        return {
          type: "update_setting",
          setting: setting as Extract<
            AgentAction,
            { type: "update_setting" }
          >["setting"],
          value: val,
          label,
        };
      }
      return null;
    }
    case "create_module": {
      const title = typeof item.title === "string" ? item.title.trim() : "";
      const textContent =
        typeof item.textContent === "string" ? item.textContent.trim() : "";
      if (!title || !textContent) return null;
      return { type: "create_module", title, textContent, label };
    }
    case "resize_companion": {
      return {
        type: "resize_companion",
        scalePercent:
          typeof item.scalePercent === "number" ? item.scalePercent : undefined,
        delta: typeof item.delta === "number" ? item.delta : undefined,
        label,
      };
    }
    case "control_companion": {
      const voiceSource =
        item.voiceSource === "gemini" ||
        item.voiceSource === "neural" ||
        item.voiceSource === "elevenlabs" ||
        item.voiceSource === "browser" ||
        item.voiceSource === "mute"
          ? item.voiceSource
          : undefined;
      const geminiVoice =
        item.geminiVoice === "auto" ||
        item.geminiVoice === "Leda" ||
        item.geminiVoice === "Achernar" ||
        item.geminiVoice === "Despina" ||
        item.geminiVoice === "Aoede" ||
        item.geminiVoice === "Kore"
          ? item.geminiVoice
          : undefined;
      const edgeVoice =
        item.edgeVoice === "id-ID-GadisNeural" ||
        item.edgeVoice === "ms-MY-YasminNeural"
          ? item.edgeVoice
          : undefined;
      const voicePreset =
        item.voicePreset === "sweet" ||
        item.voicePreset === "alluring" ||
        item.voicePreset === "natural"
          ? item.voicePreset
          : undefined;
      const chatCommand =
        item.chatCommand === "clear" ||
        item.chatCommand === "new_tab" ||
        item.chatCommand === "test_voice"
          ? item.chatCommand
          : undefined;
      return {
        type: "control_companion",
        voiceSource,
        geminiVoice,
        edgeVoice,
        voicePreset,
        voiceVolume:
          typeof item.voiceVolume === "number" ? item.voiceVolume : undefined,
        pose: typeof item.pose === "string" ? item.pose.slice(0, 40) : undefined,
        chatCommand,
        label,
      };
    }
    case "manage_module": {
      if (
        item.operation === "rename" ||
        item.operation === "set_exam_date" ||
        item.operation === "toggle_pin" ||
        item.operation === "delete" ||
        item.operation === "export_backup"
      ) {
        return {
          type: "manage_module",
          operation: item.operation,
          moduleQuery:
            typeof item.moduleQuery === "string" ? item.moduleQuery : undefined,
          newTitle: typeof item.newTitle === "string" ? item.newTitle : undefined,
          examDate: typeof item.examDate === "string" ? item.examDate : undefined,
          label,
        };
      }
      return null;
    }
    case "interact_screen": {
      if (
        item.operation === "click_button" ||
        item.operation === "fill_input" ||
        item.operation === "scroll"
      ) {
        const direction =
          item.direction === "down" ||
          item.direction === "up" ||
          item.direction === "top" ||
          item.direction === "bottom"
            ? item.direction
            : undefined;
        return {
          type: "interact_screen",
          operation: item.operation,
          targetText:
            typeof item.targetText === "string" ? item.targetText : undefined,
          value: typeof item.value === "string" ? item.value : undefined,
          direction,
          label,
        };
      }
      return null;
    }
    case "control_pomodoro": {
      if (
        item.command === "start" ||
        item.command === "pause" ||
        item.command === "reset"
      ) {
        const mins =
          item.minutes === 15 || item.minutes === 25 || item.minutes === 50
            ? item.minutes
            : undefined;
        return {
          type: "control_pomodoro",
          command: item.command,
          minutes: mins,
          label,
        };
      }
      return null;
    }
    default:
      return null;
  }
}

export function sanitizeAgentActionList(rawList: unknown): AgentAction[] | undefined {
  if (!Array.isArray(rawList) || rawList.length === 0) return undefined;
  const clean: AgentAction[] = [];
  for (const item of rawList) {
    const valid = sanitizeSingleAgentAction(item);
    if (valid) clean.push(valid);
    if (clean.length >= 5) break;
  }
  return clean.length > 0 ? clean : undefined;
}

/** Human-friendly label shown live in the Real-Time Agent HUD while an action runs */
export function describeAgentAction(action: AgentAction): string {
  if (action.label?.trim()) return action.label.trim();
  switch (action.type) {
    case "navigate":
      return `Buka ${AGENT_NAV_LABELS[action.target]}`;
    case "select_module":
      return `Pilih Modul "${action.moduleQuery}"`;
    case "create_flashcards":
      return `Buat ${action.cards.length} Flashcard`;
    case "create_quizzes":
      return `Buat ${action.questions.length} Soal Kuis`;
    case "create_concept_node":
      return `Tambah Konsep "${action.title}"`;
    case "append_note":
      return `Simpan Catatan "${action.heading}"`;
    case "mark_node_mastered":
      return `Tandai Dikuasai "${action.nodeQuery}"`;
    case "update_setting":
      return `Ubah Pengaturan (${action.setting})`;
    case "create_module":
      return `Buat Modul "${action.title}"`;
    case "resize_companion":
      return "Atur Ukuran Makima";
    case "control_companion":
      return "Atur Suara/Karakter Makima";
    case "manage_module":
      return `Kelola Modul (${action.operation})`;
    case "interact_screen":
      return action.operation === "scroll"
        ? `Scroll ${action.direction ?? "down"}`
        : action.operation === "fill_input"
        ? "Isi Input Layar"
        : `Klik "${action.targetText ?? "tombol"}"`;
    case "control_pomodoro":
      return action.command === "start"
        ? `Mulai Pomodoro${action.minutes ? ` ${action.minutes} mnt` : ""}`
        : action.command === "pause"
        ? "Jeda Pomodoro"
        : "Reset Pomodoro";
  }
}

/** Stable signature used to prevent duplicate execution when fast-path + LLM emit the same action */
export function agentActionSignature(action: AgentAction): string {
  switch (action.type) {
    case "navigate":
      return `navigate:${action.target}`;
    case "select_module":
      return `select_module:${action.moduleQuery.trim().toLowerCase()}`;
    case "update_setting":
      return `update_setting:${action.setting}:${String(action.value)}`;
    case "control_pomodoro":
      return `control_pomodoro:${action.command}:${action.minutes ?? ""}`;
    case "resize_companion":
      return `resize_companion:${action.scalePercent ?? ""}:${action.delta ?? ""}`;
    case "control_companion":
      return `control_companion:${action.voiceSource ?? ""}:${action.geminiVoice ?? ""}:${action.edgeVoice ?? ""}:${action.voiceVolume ?? ""}:${action.chatCommand ?? ""}:${action.pose ?? ""}`;
    case "interact_screen":
      return `interact_screen:${action.operation}:${(action.targetText ?? "").trim().toLowerCase()}:${action.direction ?? ""}`;
    case "manage_module":
      return `manage_module:${action.operation}:${(action.moduleQuery ?? "").trim().toLowerCase()}`;
    default:
      return `${action.type}:${action.label ?? ""}`;
  }
}

/**
 * Detects if a user message requests heavy content generation into AlbetLearnDB
 * (flashcards, quiz items, concept nodes, notes, or new modules) that requires
 * the structured `/api/ai/companion` endpoint instead of fast real-time streaming.
 */
export function needsHeavyStructuredAgent(message: string): boolean {
  const m = message.trim().toLowerCase();
  if (!m) return false;
  return /\b(buatkan|bikinkan|bikin|buat|tambah(?:kan)?|simpan ke|masukkan ke)\s+(?:\d+\s+)?(flashcard|kartu|soal|kuis|quiz|konsep|pulau konsep|catatan|rangkuman|ringkasan|modul)\b/.test(
    m
  );
}

/**
 * Detects if a user message likely requests ANY in-app tool/action (even complex
 * multi-step ones that the LLM should plan via structured `actions` or real-time `[ACTION:]`).
 */
export function hasAppAgentIntent(message: string): boolean {
  const m = message.trim().toLowerCase();
  if (!m) return false;
  if (detectDirectUserAgentAction(m)) return true;
  if (needsHeavyStructuredAgent(m)) return true;
  return /\b(buatkan|bikinkan|tambahkan|simpan ke|masukkan ke|tandai|hapus modul|ganti nama|rename|ubah judul|jadwal ujian|pin modul|sematkan|ekspor|backup|klik|tekan tombol|pilih opsi|pilih jawaban|isi kolom|tulis di|scroll|gulir|pomodoro|timer fokus|ganti suara|ubah suara|volume|bisukan|unmute|nyalakan suara|tab baru|bersihkan chat|besarkan|kecilkan|buka|pindah ke|masuk ke|ubah tema|ganti tema|mode zen|pengaturan|target harian)\b/.test(
    m
  );
}

/**
 * Lightweight client-side intent detector for instant 0ms real-time direct commands
 * (and offline fallback when the LLM is unavailable).
 */
export function detectDirectUserAgentAction(
  message: string
): AgentAction | null {
  const m = message.trim().toLowerCase();
  if (!m) return null;

  // Volume percentage control (e.g. "volume 70%", "atur volume 50")
  const volMatch = m.match(/\bvolume\s+(?:suara\s+)?(?:ke\s+|jadi\s+)?(\d{1,3})\s*%?\b/);
  if (volMatch?.[1]) {
    const vol = Math.max(0, Math.min(100, Number(volMatch[1])));
    return {
      type: "control_companion",
      voiceVolume: vol,
      label: `Atur Volume ${vol}%`,
    };
  }

  // Quiz answer / option selection (e.g. "pilih jawaban B", "pilih opsi C")
  const optMatch = m.match(/\b(?:pilih|klik|jawab)\s+(?:jawaban|opsi|pilihan)\s+([a-e])\b/);
  if (optMatch?.[1]) {
    const letter = optMatch[1].toUpperCase();
    return {
      type: "interact_screen",
      operation: "click_button",
      targetText: optMatch[1],
      label: `Pilih Opsi ${letter}`,
    };
  }

  // Pomodoro timer control
  if (/\b(pomodoro|timer fokus)\b/.test(m)) {
    const minsMatch = m.match(/\b(15|25|50)\b/);
    const minutes = minsMatch
      ? (Number(minsMatch[1]) as 15 | 25 | 50)
      : undefined;
    if (/(jeda|pause|hentikan|stop)\b/.test(m)) {
      return {
        type: "control_pomodoro",
        command: "pause",
        label: "Jeda Pomodoro",
      };
    }
    if (/(reset|ulang)\b/.test(m)) {
      return {
        type: "control_pomodoro",
        command: "reset",
        minutes,
        label: "Reset Pomodoro",
      };
    }
    return {
      type: "control_pomodoro",
      command: "start",
      minutes,
      label: `Mulai Pomodoro${minutes ? ` ${minutes} mnt` : ""}`,
    };
  }

  // Backup export
  if (/(ekspor|export|unduh|download)\s+(backup|cadangan|data)\b/.test(m)) {
    return {
      type: "manage_module",
      operation: "export_backup",
      label: "Unduh Backup AlbetLearnDB",
    };
  }

  // Voice & companion quick controls
  if (/\b(bisukan|mute|matikan suara)\b/.test(m)) {
    return {
      type: "control_companion",
      voiceSource: "mute",
      label: "Bisukan Suara Makima",
    };
  }
  if (/\b(nyalakan suara|unmute|aktifkan suara)\b/.test(m)) {
    return {
      type: "control_companion",
      voiceSource: "gemini",
      label: "Nyalakan Suara Makima",
    };
  }
  if (/(ganti|ubah|pakai)\s+suara.*\b(yasmin)\b/.test(m)) {
    return {
      type: "control_companion",
      voiceSource: "neural",
      edgeVoice: "ms-MY-YasminNeural",
      label: "Ganti Suara ke Yasmin (Lembut)",
    };
  }
  if (/(ganti|ubah|pakai)\s+suara.*\b(gadis)\b/.test(m)) {
    return {
      type: "control_companion",
      voiceSource: "neural",
      edgeVoice: "id-ID-GadisNeural",
      label: "Ganti Suara ke Gadis (Indonesia)",
    };
  }
  if (/(ganti|ubah|pakai)\s+suara.*\b(leda|achernar|despina|aoede|kore)\b/.test(m)) {
    const match = m.match(/\b(leda|achernar|despina|aoede|kore)\b/);
    const v = match
      ? ((match[1][0].toUpperCase() + match[1].slice(1)) as
          | "Leda"
          | "Achernar"
          | "Despina"
          | "Aoede"
          | "Kore")
      : "Leda";
    return {
      type: "control_companion",
      voiceSource: "gemini",
      geminiVoice: v,
      label: `Ganti Suara Gemini ke ${v}`,
    };
  }
  if (/(tes suara|cek suara|uji suara)\b/.test(m)) {
    return {
      type: "control_companion",
      chatCommand: "test_voice",
      label: "Tes Suara Makima",
    };
  }
  if (/(bersihkan|hapus)\s+(chat|obrolan)\b/.test(m)) {
    return {
      type: "control_companion",
      chatCommand: "clear",
      label: "Bersihkan Obrolan",
    };
  }
  if (/(buat|buka)\s+(tab\s+chat\s+baru|tab\s+baru|obrolan\s+baru)\b/.test(m)) {
    return {
      type: "control_companion",
      chatCommand: "new_tab",
      label: "Buat Tab Chat Baru",
    };
  }

  // Screen scroll & click direct intents
  if (/(scroll|gulir)\s+(ke\s+)?(bawah|down)\b/.test(m)) {
    return {
      type: "interact_screen",
      operation: "scroll",
      direction: "down",
      label: "Scroll ke Bawah",
    };
  }
  if (/(scroll|gulir)\s+(ke\s+)?(atas|up)\b/.test(m)) {
    return {
      type: "interact_screen",
      operation: "scroll",
      direction: "up",
      label: "Scroll ke Atas",
    };
  }
  const clickMatch = message.trim().match(
    /^(?:tolong\s+)?(?:klik|tekan|pencet)\s+(?:tombol\s+|pilihan\s+|opsi\s+)?["“]?([^"”\n]{1,50})["”]?$/i
  );
  if (clickMatch?.[1]) {
    return {
      type: "interact_screen",
      operation: "click_button",
      targetText: clickMatch[1].trim(),
      label: `Klik "${clickMatch[1].trim()}"`,
    };
  }

  // Character resize intents (besarkan / kecilkan / reset ukuran)
  if (
    /(besarkan|perbesar|gedein|pergede|zoom in|lebih besar)\b/.test(m) &&
    /(karakter|makima|avatar|ukuran|kamu|dirimu)?/.test(m)
  ) {
    const pctMatch = m.match(/(\d{2,3})\s*%/);
    return {
      type: "resize_companion",
      scalePercent: pctMatch ? Number(pctMatch[1]) : undefined,
      delta: pctMatch ? undefined : 20,
      label: "Perbesar Karakter Makima",
    };
  }
  if (
    /(kecilkan|perkecil|kecilin|zoom out|lebih kecil)\b/.test(m) &&
    /(karakter|makima|avatar|ukuran|kamu|dirimu)?/.test(m)
  ) {
    const pctMatch = m.match(/(\d{2,3})\s*%/);
    return {
      type: "resize_companion",
      scalePercent: pctMatch ? Number(pctMatch[1]) : undefined,
      delta: pctMatch ? undefined : -20,
      label: "Perkecil Karakter Makima",
    };
  }
  if (/(reset ukuran|ukuran normal|ukuran default)\b/.test(m)) {
    return {
      type: "resize_companion",
      scalePercent: 100,
      label: "Reset Ukuran Karakter (100%)",
    };
  }

  // Navigation intents (explicit command phrasing)
  if (/(buka|masuk|pindah|mulai|tantang|ajak|pergi ke|tampilkan|ke halaman|akses)\b/.test(m)) {
    if (/\b(pengaturan suara|setting suara|ganti suara|atur suara|model suara)\b/.test(m)) {
      return { type: "navigate", target: "settings_voice", label: "Buka Pengaturan Suara" };
    }
    if (/\b(pengaturan belajar|setting belajar)\b/.test(m)) {
      return { type: "navigate", target: "settings_study", label: "Buka Pengaturan Belajar" };
    }
    if (/\b(studio|makima studio|ai studio)\b/.test(m)) {
      return { type: "navigate", target: "ai-studio", label: "Buka Makima AI Studio" };
    }
    if (/\b(tutor ai|panel tutor|sidebar tutor)\b/.test(m)) {
      return { type: "navigate", target: "tutor_sidebar", label: "Buka Panel Tutor AI" };
    }
    if (/\b(pencarian|cari cepat|command palette)\b/.test(m)) {
      return { type: "navigate", target: "command_palette", label: "Buka Pencarian Cepat" };
    }
    if (/\b(balas dendam|revenge|miskonsepsi)\b/.test(m)) {
      return { type: "navigate", target: "revenge", label: "Buka Kuis Balas Dendam" };
    }
    if (/\b(boss|bos bab|arena boss)\b/.test(m)) {
      return { type: "navigate", target: "boss", label: "Buka Arena Boss Bab" };
    }
    if (/\b(blitz|60 detik|speedrun)\b/.test(m)) {
      return { type: "navigate", target: "blitz", label: "Mulai Blitz 60 Detik" };
    }
    if (/\b(flashcard|kartu|active recall|duel)\b/.test(m)) {
      return { type: "navigate", target: "recall", label: "Buka Flashcard" };
    }
    if (/\b(kuis|quiz|latihan soal)\b/.test(m) && !/(buat|bikin|tambah)/.test(m)) {
      return { type: "navigate", target: "quiz", label: "Buka Kuis Adaptif" };
    }
    if (/\b(belajar bertahap|guided|bertahap)\b/.test(m)) {
      return { type: "navigate", target: "guided", label: "Buka Belajar Bertahap" };
    }
    if (/\b(peta konsep|peta dunia|archipelago|graph)\b/.test(m)) {
      return { type: "navigate", target: "graph", label: "Buka Peta Konsep" };
    }
    if (/\b(catatan|notes|ringkasan)\b/.test(m) && !/(simpan|tambah|buat)/.test(m)) {
      return { type: "navigate", target: "notes", label: "Buka Catatan" };
    }
    if (/\b(sumber asli|teks asli|dokumen asli|source)\b/.test(m)) {
      return { type: "navigate", target: "source", label: "Buka Sumber Asli" };
    }
    if (/\b(tempel cepat|quick capture|tempel)\b/.test(m)) {
      return { type: "navigate", target: "capture", label: "Buka Tempel Cepat" };
    }
    if (/\b(podcast|audio lore|api unggun)\b/.test(m)) {
      return { type: "navigate", target: "podcast", label: "Buka Podcast Audio" };
    }
    if (/\b(blurting|kertas kosong)\b/.test(m)) {
      return { type: "navigate", target: "blurting", label: "Buka Latihan Blurting" };
    }
    if (/\b(feynman|sidang konsep)\b/.test(m)) {
      return { type: "navigate", target: "feynman", label: "Buka Sidang Feynman" };
    }
    if (/\b(h-1|cram|contekan kilat)\b/.test(m)) {
      return { type: "navigate", target: "cram", label: "Buka Mode H-1" };
    }
    if (/\b(progres|analitik|statistik|analytics)\b/.test(m)) {
      return { type: "navigate", target: "analytics", label: "Buka Progres & Analitik" };
    }
    if (/\b(materi|upload|unggah)\b/.test(m) && !/(file ini|di chat)/.test(m)) {
      return { type: "navigate", target: "upload", label: "Buka Halaman Materi" };
    }
    if (/\b(pengaturan|settings|setelan)\b/.test(m)) {
      return { type: "navigate", target: "settings", label: "Buka Pengaturan" };
    }
    if (/\b(beranda|home|dashboard)\b/.test(m)) {
      return { type: "navigate", target: "home", label: "Kembali ke Beranda" };
    }
    if (/\b(rank|peringkat|tier)\b/.test(m)) {
      return { type: "navigate", target: "rank_ladder", label: "Buka Papan Rank" };
    }
  }

  // Theme & Zen Mode control
  if (/(tema|theme|mode)\s+(terang|light)\b/.test(m)) {
    return {
      type: "update_setting",
      setting: "theme",
      value: "light",
      label: "Ubah ke Tema Terang",
    };
  }
  if (/(tema|theme|mode)\s+(gelap|dark)\b/.test(m)) {
    return {
      type: "update_setting",
      setting: "theme",
      value: "dark",
      label: "Ubah ke Tema Gelap",
    };
  }
  if (/(tema|theme|mode)\s+amoled\b/.test(m)) {
    return {
      type: "update_setting",
      setting: "theme",
      value: "amoled",
      label: "Ubah ke Tema AMOLED",
    };
  }
  if (/(nyalakan|aktifkan|masuk)\s+(mode\s+)?zen\b/.test(m)) {
    return {
      type: "update_setting",
      setting: "zenMode",
      value: true,
      label: "Aktifkan Mode Zen",
    };
  }
  if (/(matikan|keluar|nonaktifkan)\s+(mode\s+)?zen\b/.test(m)) {
    return {
      type: "update_setting",
      setting: "zenMode",
      value: false,
      label: "Keluar Mode Zen",
    };
  }

  return null;
}

async function resolveTargetModule(
  preferredModuleId?: string | null
): Promise<StudyModule | null> {
  const id = preferredModuleId ?? registeredAppAgentBridge?.getActiveModuleId() ?? null;
  if (id) {
    const found = await db.modules.get(id);
    if (found) return found;
  }
  const latest = await db.modules.orderBy("updatedAt").reverse().first();
  return latest ?? null;
}

function findMatchingNode(
  nodes: ConceptNode[],
  query?: string
): ConceptNode | undefined {
  if (nodes.length === 0) return undefined;
  if (!query?.trim()) return nodes[0];
  const q = query.trim().toLowerCase();
  return (
    nodes.find((n) => n.title.toLowerCase() === q) ??
    nodes.find((n) => n.title.toLowerCase().includes(q) || q.includes(n.title.toLowerCase())) ??
    nodes[0]
  );
}

/**
 * Executes a structured AI Agent action directly against AlbetLearnDB, SettingsStore,
 * and the live AppShell navigation bridge.
 */
export async function executeAgentAction(
  action: AgentAction,
  options?: { activeModuleId?: string | null }
): Promise<AgentActionReceipt> {
  const id = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const bridge = registeredAppAgentBridge;

  try {
    switch (action.type) {
      case "navigate": {
        if (!bridge) {
          return {
            id,
            type: action.type,
            ok: false,
            label: action.label || AGENT_NAV_LABELS[action.target],
            detail: "Navigasi belum terhubung.",
          };
        }
        playTick();
        bridge.navigate(action.target);
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || `Buka ${AGENT_NAV_LABELS[action.target]}`,
          detail: `Berpindah ke ${AGENT_NAV_LABELS[action.target]}.`,
          followUpTarget: action.target,
        };
      }

      case "select_module": {
        const allMods = await db.modules.toArray();
        const q = action.moduleQuery.trim().toLowerCase();
        const matched =
          allMods.find((m) => m.id === action.moduleQuery) ??
          allMods.find((m) => m.title.toLowerCase() === q) ??
          allMods.find((m) => m.title.toLowerCase().includes(q));
        if (!matched) {
          return {
            id,
            type: action.type,
            ok: false,
            label: action.label || "Pindah Modul",
            detail: `Modul "${action.moduleQuery}" tidak ditemukan di pustaka.`,
          };
        }
        playTick();
        bridge?.selectModule(matched.id, Boolean(action.openWorkspace));
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || `Modul: ${matched.title}`,
          detail: `Konteks modul aktif diubah ke "${matched.title}".`,
        };
      }

      case "create_flashcards": {
        const mod = await resolveTargetModule(options?.activeModuleId);
        if (!mod) {
          return {
            id,
            type: action.type,
            ok: false,
            label: "Tambah Flashcard",
            detail: "Belum ada modul aktif. Buat atau pilih modul terlebih dahulu.",
          };
        }
        const nodes = await db.nodes.where("moduleId").equals(mod.id).toArray();
        const now = new Date();
        const nowMs = now.getTime();
        const cardsToPut: Flashcard[] = action.cards
          .filter((c) => c.front.trim().length >= 3 && c.back.trim().length >= 3)
          .slice(0, 12)
          .map((c, idx) => {
            const empty = createEmptyCard(now);
            const node = findMatchingNode(nodes, c.nodeTitle);
            return {
              id: `${mod.id}__agent_card_${nowMs}_${idx + 1}`,
              moduleId: mod.id,
              nodeId: node?.id ?? `${mod.id}__node-1`,
              front: c.front.trim(),
              back: c.back.trim(),
              hint: c.hint?.trim() || undefined,
              tags: ["guru-ai"],
              due: empty.due,
              stability: empty.stability,
              difficulty: empty.difficulty,
              scheduled_days: empty.scheduled_days,
              learning_steps: empty.learning_steps,
              reps: empty.reps,
              lapses: empty.lapses,
              state: empty.state,
              last_review: empty.last_review,
              createdAt: nowMs + idx,
              updatedAt: nowMs + idx,
            };
          });

        if (cardsToPut.length === 0) {
          return {
            id,
            type: action.type,
            ok: false,
            label: "Tambah Flashcard",
            detail: "Tidak ada kartu valid yang dapat ditambahkan.",
          };
        }

        await db.transaction("rw", [db.flashcards, db.modules], async () => {
          await db.flashcards.bulkPut(cardsToPut);
          const total = await db.flashcards.where("moduleId").equals(mod.id).count();
          await db.modules.update(mod.id, { flashcardCount: total, updatedAt: nowMs });
        });
        playCorrect(1);
        useSettingsStore.getState().awardXp(5, "Agent Guru membuat Flashcard");
        await bridge?.refreshData(mod.id);
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || `+${cardsToPut.length} Flashcard Tersimpan`,
          detail: `${cardsToPut.length} kartu FSRS ditambahkan ke "${mod.title}".`,
          followUpTarget: "recall",
        };
      }

      case "create_quizzes": {
        const mod = await resolveTargetModule(options?.activeModuleId);
        if (!mod) {
          return {
            id,
            type: action.type,
            ok: false,
            label: "Tambah Soal Kuis",
            detail: "Belum ada modul aktif untuk menyimpan soal.",
          };
        }
        const nodes = await db.nodes.where("moduleId").equals(mod.id).toArray();
        const nowMs = Date.now();
        const items: QuizItem[] = action.questions
          .filter((q) => q.question.trim().length >= 5 && q.correctAnswer.trim().length >= 1)
          .slice(0, 10)
          .map((q, idx) => {
            const node = findMatchingNode(nodes, q.nodeTitle);
            const hasOpts = Array.isArray(q.options) && q.options.length >= 2;
            const normalizedOpts = hasOpts
              ? q.options!.some(
                  (o) => o.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase()
                )
                ? q.options!
                : [q.correctAnswer.trim(), ...q.options!.slice(0, 3)]
              : undefined;
            return {
              id: `${mod.id}__agent_quiz_${nowMs}_${idx + 1}`,
              moduleId: mod.id,
              nodeId: node?.id ?? `${mod.id}__node-1`,
              format: hasOpts ? "pilihan_ganda" : "esai",
              difficulty: q.difficulty ?? "medium",
              question: q.question.trim(),
              options: normalizedOpts,
              correctAnswer: q.correctAnswer.trim(),
              explanation: q.explanation.trim() || `Jawaban benar: ${q.correctAnswer.trim()}`,
              attempts: 0,
              correctCount: 0,
              misconceptionCount: 0,
              createdAt: nowMs + idx,
              updatedAt: nowMs + idx,
            };
          });

        if (items.length === 0) {
          return {
            id,
            type: action.type,
            ok: false,
            label: "Tambah Soal Kuis",
            detail: "Tidak ada soal valid yang dapat disimpan.",
          };
        }

        await db.transaction("rw", [db.quizzes, db.modules], async () => {
          await db.quizzes.bulkPut(items);
          const total = await db.quizzes.where("moduleId").equals(mod.id).count();
          await db.modules.update(mod.id, { quizCount: total, updatedAt: nowMs });
        });
        playCorrect(1);
        await bridge?.refreshData(mod.id);
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || `+${items.length} Soal Kuis Tersimpan`,
          detail: `${items.length} soal baru masuk ke Bank Soal "${mod.title}".`,
          followUpTarget: "quiz",
        };
      }

      case "create_concept_node": {
        const mod = await resolveTargetModule(options?.activeModuleId);
        if (!mod) {
          return {
            id,
            type: action.type,
            ok: false,
            label: "Tambah Pulau Konsep",
            detail: "Belum ada modul aktif.",
          };
        }
        const existingNodes = await db.nodes.where("moduleId").equals(mod.id).toArray();
        const nowMs = Date.now();
        const maxY = existingNodes.reduce((acc, n) => Math.max(acc, n.position?.y ?? 0), 0);
        const weight = Math.min(5, Math.max(1, Math.round(action.examWeight ?? 4))) as
          | 1
          | 2
          | 3
          | 4
          | 5;
        const created: ConceptNode = {
          id: `${mod.id}__agent_node_${nowMs}`,
          moduleId: mod.id,
          title: action.title.trim().slice(0, 72),
          summary: action.microLesson.trim().slice(0, 260),
          microLesson: action.microLesson.trim(),
          workedExample: action.workedExample?.trim() || undefined,
          examWeight: weight,
          keyPoints: action.workedExample ? [action.workedExample.trim()] : [],
          difficulty: weight,
          masteryScore: 0,
          unlocked: true,
          fireCredit: 0,
          position: { x: (existingNodes.length % 3) * 310, y: maxY + 185 },
          createdAt: nowMs,
          updatedAt: nowMs,
        };
        await db.transaction("rw", [db.nodes, db.modules], async () => {
          await db.nodes.put(created);
          const total = await db.nodes.where("moduleId").equals(mod.id).count();
          await db.modules.update(mod.id, { nodeCount: total, updatedAt: nowMs });
        });
        playNodeUnlock();
        await bridge?.refreshData(mod.id);
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || `Pulau Konsep: ${created.title}`,
          detail: `Konsep "${created.title}" ditambahkan ke Peta Konsep "${mod.title}".`,
          followUpTarget: "graph",
        };
      }

      case "append_note": {
        const mod = await resolveTargetModule(options?.activeModuleId);
        if (!mod) {
          return {
            id,
            type: action.type,
            ok: false,
            label: "Simpan ke Catatan",
            detail: "Belum ada modul aktif.",
          };
        }
        const noteId = `${mod.id}__note`;
        const existing = await db.moduleNotes.get(noteId);
        const nowMs = Date.now();
        const sectionBlock = `\n\n## ${action.heading.trim()}\n\n${action.markdown.trim()}`;
        const nextContent = existing?.content
          ? `${existing.content.trim()}${sectionBlock}`
          : `# ${mod.title}${sectionBlock}`;
        await db.moduleNotes.put({
          id: noteId,
          moduleId: mod.id,
          title: mod.title,
          content: nextContent,
          xpClaimed: existing?.xpClaimed ?? false,
          createdAt: existing?.createdAt ?? nowMs,
          updatedAt: nowMs,
        });
        playCorrect(1);
        await bridge?.refreshData(mod.id);
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || "Tersimpan ke Catatan",
          detail: `Bagian "${action.heading}" ditambahkan ke Catatan "${mod.title}".`,
          followUpTarget: "notes",
        };
      }

      case "mark_node_mastered": {
        const mod = await resolveTargetModule(options?.activeModuleId);
        if (!mod) {
          return {
            id,
            type: action.type,
            ok: false,
            label: "Tandai Dikuasai",
            detail: "Belum ada modul aktif.",
          };
        }
        const nodes = await db.nodes.where("moduleId").equals(mod.id).toArray();
        const target = findMatchingNode(nodes, action.nodeQuery);
        if (!target) {
          return {
            id,
            type: action.type,
            ok: false,
            label: "Tandai Dikuasai",
            detail: `Konsep "${action.nodeQuery}" tidak ditemukan.`,
          };
        }
        const nowMs = Date.now();
        await db.nodes.update(target.id, {
          masteryScore: Math.max(target.masteryScore, 0.92),
          hasMisconception: false,
          lastReviewedAt: nowMs,
          updatedAt: nowMs,
        });
        playNodeUnlock();
        useSettingsStore.getState().awardXp(20, `Kuasai ${target.title}`);
        await bridge?.refreshData(mod.id);
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || `Dikuasai: ${target.title}`,
          detail: `Konsep "${target.title}" ditandai Mastered (+20 XP).`,
          followUpTarget: "graph",
        };
      }

      case "update_setting": {
        const store = useSettingsStore.getState();
        playTick();
        if (
          action.setting === "theme" &&
          (action.value === "dark" ||
            action.value === "light" ||
            action.value === "amoled")
        ) {
          store.updateAppearance({ theme: action.value });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || `Tema: ${action.value}`,
            detail: `Tampilan diubah ke tema ${action.value}.`,
          };
        }
        if (action.setting === "zenMode") {
          const on = Boolean(action.value);
          store.updateAppearance({ zenMode: on });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || (on ? "Mode Zen Aktif" : "Mode Zen Mati"),
            detail: on ? "Mode Fokus Zen diaktifkan." : "Keluar dari Mode Fokus Zen.",
          };
        }
        if (action.setting === "quizQuestionCount") {
          const count = Math.max(3, Math.min(30, Math.round(Number(action.value) || 10)));
          store.updateSession({ quizQuestionCount: count });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || `Jumlah Kuis: ${count} Soal`,
            detail: `Jumlah soal default kuis diubah menjadi ${count} soal.`,
          };
        }
        if (
          action.setting === "quizDifficulty" &&
          (action.value === "easy" ||
            action.value === "medium" ||
            action.value === "hard" ||
            action.value === "adaptive")
        ) {
          store.updateSession({ quizDifficulty: action.value });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || `Kesulitan Kuis: ${action.value}`,
            detail: `Tingkat kesulitan kuis diatur ke ${action.value}.`,
          };
        }
        if (action.setting === "masteryGating") {
          store.updateCognitive({ masteryGating: Boolean(action.value) });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || "Prasyarat Peta Diperbarui",
            detail: Boolean(action.value)
              ? "Kunci prasyarat Peta Konsep diaktifkan."
              : "Mode bebas prasyarat diaktifkan.",
          };
        }
        if (action.setting === "soundEnabled") {
          store.updateAppearance({ soundEnabled: Boolean(action.value) });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || "Audio UI Diperbarui",
            detail: Boolean(action.value) ? "Efek suara UI dinyalakan." : "Efek suara UI dimatikan.",
          };
        }
        if (action.setting === "reducedMotion") {
          store.updateAppearance({ reducedMotion: Boolean(action.value) });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || "Mode Hemat Gerak Diperbarui",
            detail: Boolean(action.value)
              ? "Animasi disederhanakan (Hemat Gerak)."
              : "Animasi penuh diaktifkan kembali.",
          };
        }
        if (action.setting === "dailyGoalMinutes") {
          const v = Number(action.value);
          const safe: 5 | 15 | 30 = v <= 9 ? 5 : v <= 22 ? 15 : 30;
          store.updateAppearance({ dailyGoalMinutes: safe });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || `Target Harian: ${safe} menit`,
            detail: `Target belajar harian diatur ke ${safe} menit.`,
          };
        }
        if (
          action.setting === "language" &&
          (action.value === "id" ||
            action.value === "en" ||
            action.value === "bilingual")
        ) {
          store.updateExtraction({ language: action.value });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || `Bahasa Materi: ${action.value}`,
            detail: `Bahasa ekstraksi & tutor diatur ke "${action.value}".`,
          };
        }
        if (
          action.setting === "depth" &&
          (action.value === "ringkas" ||
            action.value === "seimbang" ||
            action.value === "mendalam")
        ) {
          store.updateExtraction({ depth: action.value });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || `Kedalaman Materi: ${action.value}`,
            detail: `Kedalaman materi AI diatur ke "${action.value}".`,
          };
        }
        if (
          action.setting === "tutorStyle" &&
          (action.value === "socratic" ||
            action.value === "langsung" ||
            action.value === "analogi")
        ) {
          store.updateExtraction({ tutorStyle: action.value });
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || `Gaya Tutor: ${action.value}`,
            detail: `Gaya Tutor Feynman diubah ke "${action.value}".`,
          };
        }
        return {
          id,
          type: action.type,
          ok: false,
          label: "Pengaturan",
          detail: "Parameter pengaturan tidak dikenali.",
        };
      }

      case "create_module": {
        const settingsState = useSettingsStore.getState();
        const generated = generateOfflineModuleOutput({
          textContent: action.textContent,
          sourceName: action.title,
          settings: {
            learningModes: settingsState.learningModes,
            extraction: settingsState.extraction,
            cognitive: settingsState.cognitive,
            session: {
              quizQuestionCount: settingsState.session.quizQuestionCount,
              quizDifficulty: settingsState.session.quizDifficulty,
              quizFocus: settingsState.session.quizFocus,
            },
          },
        });
        const saved = await saveModuleOutputToDb(
          { ...generated, title: action.title.trim() || generated.title },
          {
            sourceType: "text",
            sourceName: action.title.trim(),
            sourceText: action.textContent,
            subjectDomain: "conceptual",
            aiProvider: "makima-agent",
            language: settingsState.extraction.language,
            depth: settingsState.extraction.depth,
            rawContentLength: action.textContent.length,
            masteryGating: settingsState.cognitive.masteryGating,
          }
        );
        playNodeUnlock();
        useSettingsStore.getState().awardXp(25, "Modul baru dari Agent Guru");
        await bridge?.refreshData(saved.id);
        bridge?.selectModule(saved.id, false);
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || `Modul Baru: ${saved.title}`,
          detail: `Modul "${saved.title}" (${saved.nodeCount} konsep, ${saved.flashcardCount} kartu, ${saved.quizCount} soal) siap dipelajari!`,
          followUpTarget: "graph",
        };
      }

      case "resize_companion": {
        if (!bridge?.resizeCompanion) {
          return {
            id,
            type: action.type,
            ok: false,
            label: "Ukuran Karakter",
            detail: "Kontrol ukuran karakter belum aktif.",
          };
        }
        const nextScale = bridge.resizeCompanion(
          action.scalePercent,
          action.delta
        );
        playTick();
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || `Ukuran Makima: ${nextScale}%`,
          detail: `Ukuran karakter Makima diubah menjadi ${nextScale}%.`,
        };
      }

      case "control_companion": {
        if (!bridge?.controlCompanion) {
          return {
            id,
            type: action.type,
            ok: false,
            label: action.label || "Kontrol Makima",
            detail: "Kontrol karakter/suara belum aktif.",
          };
        }
        const summary = bridge.controlCompanion(action);
        playTick();
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || "Pengaturan Makima Diperbarui",
          detail: summary,
        };
      }

      case "manage_module": {
        if (action.operation === "export_backup") {
          const result = await exportAlbetLearnBackup();
          playCorrect(1);
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || "Backup Diunduh",
            detail: `File backup "${result.filename}" (${result.counts.modules} modul) berhasil diunduh.`,
          };
        }

        const allMods = await db.modules.toArray();
        let targetMod: StudyModule | null = null;
        if (action.moduleQuery?.trim()) {
          const q = action.moduleQuery.trim().toLowerCase();
          targetMod =
            allMods.find((m) => m.title.toLowerCase() === q) ??
            allMods.find((m) => m.title.toLowerCase().includes(q)) ??
            null;
        }
        if (!targetMod) {
          targetMod = await resolveTargetModule(options?.activeModuleId);
        }
        if (!targetMod) {
          return {
            id,
            type: action.type,
            ok: false,
            label: action.label || "Kelola Modul",
            detail: "Modul target tidak ditemukan.",
          };
        }

        if (action.operation === "rename" && action.newTitle?.trim()) {
          const cleanTitle = action.newTitle.trim().slice(0, 160);
          await updateModuleMetadata(targetMod.id, { title: cleanTitle });
          await bridge?.refreshData(targetMod.id);
          playCorrect(1);
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || "Judul Modul Diperbarui",
            detail: `Judul modul diubah menjadi "${cleanTitle}".`,
          };
        }

        if (action.operation === "set_exam_date") {
          const examDate = action.examDate?.trim() || "";
          await updateModuleMetadata(targetMod.id, { examDate });
          await bridge?.refreshData(targetMod.id);
          playCorrect(1);
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || "Jadwal Ujian Diperbarui",
            detail: examDate
              ? `Tanggal ujian "${targetMod.title}" diatur ke ${examDate}.`
              : `Tanggal ujian "${targetMod.title}" dihapus.`,
          };
        }

        if (action.operation === "toggle_pin") {
          const nextPin = !targetMod.pinned;
          await updateModuleMetadata(targetMod.id, { pinned: nextPin });
          await bridge?.refreshData(targetMod.id);
          playTick();
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || (nextPin ? "Modul Disematkan" : "Sematan Dilepas"),
            detail: nextPin
              ? `Modul "${targetMod.title}" disematkan di urutan teratas.`
              : `Sematan pada "${targetMod.title}" dilepas.`,
          };
        }

        if (action.operation === "delete") {
          await deleteModuleCascade(targetMod.id);
          await bridge?.refreshData();
          playTick();
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || "Modul Dihapus",
            detail: `Modul "${targetMod.title}" berhasil dihapus dari AlbetLearnDB.`,
          };
        }

        return {
          id,
          type: action.type,
          ok: false,
          label: action.label || "Kelola Modul",
          detail: "Operasi modul membutuhkan parameter yang lengkap.",
        };
      }

      case "control_pomodoro": {
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("albetlearn:pomodoro", {
              detail: {
                command: action.command,
                minutes: action.minutes,
              },
            })
          );
        }
        playTick();
        const desc =
          action.command === "start"
            ? `Timer fokus Pomodoro${action.minutes ? ` ${action.minutes} menit` : ""} dijalankan.`
            : action.command === "pause"
            ? "Timer Pomodoro dijeda."
            : "Timer Pomodoro direset.";
        return {
          id,
          type: action.type,
          ok: true,
          label: action.label || "Pomodoro",
          detail: desc,
        };
      }

      case "interact_screen": {
        if (typeof window === "undefined" || typeof document === "undefined") {
          return {
            id,
            type: action.type,
            ok: false,
            label: "Interaksi Layar",
            detail: "Tidak tersedia di luar browser.",
          };
        }
        const ignored =
          '[data-testid="makima-companion-layer"], [data-testid="tutor-chat-sidebar"], [aria-label="Sidebar Tutor AI"]';

        if (action.operation === "scroll") {
          const dir = action.direction ?? "down";
          if (dir === "top") {
            window.scrollTo({ top: 0, behavior: "smooth" });
          } else if (dir === "bottom") {
            window.scrollTo({
              top: document.documentElement.scrollHeight,
              behavior: "smooth",
            });
          } else {
            window.scrollBy({
              top: dir === "up" ? -480 : 480,
              behavior: "smooth",
            });
          }
          playTick();
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || "Scroll Layar",
            detail: `Layar digulir ke arah ${dir}.`,
          };
        }

        const openDialogs = Array.from(
          document.querySelectorAll('[role="dialog"]')
        ).filter((d) => !d.closest(ignored));
        const rootEl: Element =
          openDialogs[openDialogs.length - 1] ??
          document.querySelector("main") ??
          document.body;

        if (action.operation === "click_button" && action.targetText?.trim()) {
          const q = action.targetText.trim().toLowerCase();
          const buttons = Array.from(
            rootEl.querySelectorAll("button, a[href]")
          ).filter((el): el is HTMLElement => {
            if (!(el instanceof HTMLElement)) return false;
            if (el.closest(ignored)) return false;
            if ("disabled" in el && (el as HTMLButtonElement).disabled) {
              return false;
            }
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          });

          const matchBtn =
            buttons.find((b) => {
              const txt = (b.textContent || b.getAttribute("aria-label") || "")
                .replace(/\s+/g, " ")
                .trim()
                .toLowerCase();
              return txt === q;
            }) ??
            buttons.find((b) => {
              const txt = (b.textContent || b.getAttribute("aria-label") || "")
                .replace(/\s+/g, " ")
                .trim()
                .toLowerCase();
              // Support single option letters like "a", "b", "c", "d" matching quiz option button prefix
              if (/^[a-e]$/.test(q)) {
                return txt.startsWith(`${q} `) || txt === q;
              }
              return txt.includes(q);
            });

          if (!matchBtn) {
            return {
              id,
              type: action.type,
              ok: false,
              label: action.label || `Klik "${action.targetText}"`,
              detail: `Tombol atau pilihan "${action.targetText}" tidak ditemukan di layar aktif.`,
            };
          }

          matchBtn.scrollIntoView({ behavior: "smooth", block: "center" });
          highlightAgentElement(matchBtn);
          matchBtn.click();
          playTick();
          const labelHit = (
            matchBtn.textContent ||
            matchBtn.getAttribute("aria-label") ||
            action.targetText
          )
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 60);
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || `Klik "${labelHit}"`,
            detail: `Berhasil mengklik "${labelHit}" di layar.`,
          };
        }

        if (action.operation === "fill_input" && typeof action.value === "string") {
          const inputs = Array.from(
            rootEl.querySelectorAll(
              'textarea, input[type="text"], input[type="url"], input[type="search"], input:not([type])'
            )
          ).filter((el): el is HTMLInputElement | HTMLTextAreaElement => {
            if (
              !(
                el instanceof HTMLInputElement ||
                el instanceof HTMLTextAreaElement
              )
            ) {
              return false;
            }
            if (el.closest(ignored) || el.disabled || el.readOnly) return false;
            if (el instanceof HTMLInputElement && el.type === "password") {
              return false;
            }
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          });

          const q = (action.targetText ?? "").trim().toLowerCase();
          const targetInput =
            (q
              ? inputs.find((inp) => {
                  const hint = `${inp.placeholder} ${inp.getAttribute("aria-label") ?? ""} ${inp.id}`.toLowerCase();
                  return hint.includes(q);
                })
              : null) ?? inputs[0];

          if (!targetInput) {
            return {
              id,
              type: action.type,
              ok: false,
              label: action.label || "Isi Kolom Teks",
              detail: "Tidak ada kolom teks yang aktif di layar saat ini.",
            };
          }

          const proto =
            targetInput instanceof HTMLTextAreaElement
              ? HTMLTextAreaElement.prototype
              : HTMLInputElement.prototype;
          const nativeSetter = Object.getOwnPropertyDescriptor(
            proto,
            "value"
          )?.set;
          if (nativeSetter) {
            nativeSetter.call(targetInput, action.value);
          } else {
            targetInput.value = action.value;
          }
          targetInput.dispatchEvent(new Event("input", { bubbles: true }));
          targetInput.focus();
          highlightAgentElement(targetInput);
          playTick();
          return {
            id,
            type: action.type,
            ok: true,
            label: action.label || "Kolom Diisi",
            detail: `Berhasil menuliskan teks ke kolom input di layar.`,
          };
        }

        return {
          id,
          type: action.type,
          ok: false,
          label: "Interaksi Layar",
          detail: "Parameter interaksi layar belum lengkap.",
        };
      }
    }
  } catch (err) {
    return {
      id,
      type: action.type,
      ok: false,
      label: action.label || "Aksi Agent",
      detail: err instanceof Error ? err.message : "Aksi gagal dijalankan.",
    };
  }
}

/** Briefly illuminates the UI element operated by the live AI Agent */
function highlightAgentElement(el: HTMLElement) {
  if (typeof window === "undefined") return;
  const prevOutline = el.style.outline;
  const prevOutlineOffset = el.style.outlineOffset;
  const prevBoxShadow = el.style.boxShadow;
  const prevTransition = el.style.transition;

  el.style.transition = "box-shadow 180ms ease, outline 180ms ease";
  el.style.outline = "2px solid #38BDF8";
  el.style.outlineOffset = "3px";
  el.style.boxShadow = "0 0 0 6px rgba(56, 189, 248, 0.28), 0 0 20px rgba(37, 99, 235, 0.45)";

  window.setTimeout(() => {
    el.style.outline = prevOutline;
    el.style.outlineOffset = prevOutlineOffset;
    el.style.boxShadow = prevBoxShadow;
    el.style.transition = prevTransition;
  }, 780);
}

/**
 * Executes a sequence of AgentActions in real time with automatic DOM-settle delays
 * between navigation/module switches and subsequent screen interactions, reporting
 * step-by-step live status to the UI HUD.
 */
export async function executeAgentActionSequence(
  actions: AgentAction[],
  options?: {
    activeModuleId?: string | null;
    onStepStart?: (stepId: string, action: AgentAction, label: string) => void;
    onStepDone?: (stepId: string, receipt: AgentActionReceipt) => void;
  }
): Promise<AgentActionReceipt[]> {
  const receipts: AgentActionReceipt[] = [];
  let prevWasViewSwitch = false;

  for (const act of actions.slice(0, 5)) {
    // Allow React to mount the newly opened page/module before clicking/filling elements on it
    if (
      prevWasViewSwitch &&
      (act.type === "interact_screen" || act.type === "navigate")
    ) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 340));
    }

    const stepId = `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const label = describeAgentAction(act);
    options?.onStepStart?.(stepId, act, label);

    const receipt = await executeAgentAction(act, {
      activeModuleId: options?.activeModuleId,
    });
    receipts.push(receipt);
    options?.onStepDone?.(stepId, receipt);

    prevWasViewSwitch =
      act.type === "navigate" || act.type === "select_module";
  }

  return receipts;
}
