"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createEmptyCard } from "ts-fsrs";
import {
  BookOpen,
  Check,
  Columns2,
  Eye,
  FileText,
  Globe2,
  GraduationCap,
  Layers,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wrench,
  X,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type StudyModule,
  type TutorMessage,
  type WorkspaceTabId,
} from "@/lib/db/dexie";
import { RichContent } from "@/components/common/RichContent";
import { StepSolverModal } from "@/components/common/StepSolverModal";
import {
  buildSegmentsFromText,
  MAKIMA_NAME,
} from "@/lib/companion/makimaPersona";
import {
  CHAT_ATTACHMENT_ACCEPT,
  prepareChatAttachment,
  type PreparedChatAttachment,
} from "@/lib/companion/chatAttachment";
import {
  detectDirectUserAgentAction,
  executeAgentAction,
  type AgentAction,
} from "@/lib/companion/agentActions";
import { captureLiveScreenContext } from "@/lib/companion/screenContext";
import { useCompanionStore } from "@/store/useCompanionStore";
import { useSettingsStore } from "@/store/useSettingsStore";
import { playCorrect, playTick } from "@/lib/audio/soundEngine";

const GLOBAL_CHAT_SCOPE_ID = "__global__";
const TUTOR_TABS_STORAGE_KEY = "albetlearn_tutor_chat_tabs_v1";

type TutorChatScope = "module" | "global";

interface TutorChatTabMeta {
  id: string;
  title: string;
  createdAt: number;
}

function getDefaultTutorTab(): TutorChatTabMeta {
  return { id: "default", title: "Tab 1", createdAt: 0 };
}

function loadTutorTabsForScope(baseScopeId: string): TutorChatTabMeta[] {
  if (typeof window === "undefined") return [getDefaultTutorTab()];
  try {
    const raw = window.localStorage.getItem(TUTOR_TABS_STORAGE_KEY);
    if (!raw) return [getDefaultTutorTab()];
    const parsed = JSON.parse(raw) as Record<string, TutorChatTabMeta[]>;
    const list = parsed?.[baseScopeId];
    if (Array.isArray(list) && list.length > 0) {
      return list.slice(0, 6);
    }
  } catch {}
  return [getDefaultTutorTab()];
}

function saveTutorTabsForScope(baseScopeId: string, tabs: TutorChatTabMeta[]) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(TUTOR_TABS_STORAGE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as Record<string, TutorChatTabMeta[]>)
      : {};
    parsed[baseScopeId] = tabs.slice(0, 6);
    window.localStorage.setItem(TUTOR_TABS_STORAGE_KEY, JSON.stringify(parsed));
  } catch {}
}

function buildTutorDbScopeId(baseScopeId: string, tabId: string): string {
  return tabId === "default" ? baseScopeId : `${baseScopeId}::${tabId}`;
}

const MODE_DISPLAY_LABELS: Record<WorkspaceTabId, string> = {
  graph: "Belajar",
  notes: "Catatan",
  quiz: "Kuis",
  recall: "Flashcard",
  podcast: "Podcast",
  blurting: "Blurting",
  feynman: "Feynman",
  cram: "Mode H-1",
  source: "Sumber",
  capture: "Tempel",
};

function getContextualQuickPrompts(
  scope: TutorChatScope,
  activeMode: WorkspaceTabId | null | undefined,
  topicLabel: string
): string[] {
  if (scope === "global") {
    return [
      "Siapa pencipta AlbetLearn.ai?",
      "Bantu susun rencana belajar 30 menit hari ini",
      "Kasih tips cepat melawan rasa malas belajar",
    ];
  }
  const shortTopic =
    topicLabel.length > 36 ? `${topicLabel.slice(0, 36)}…` : topicLabel;

  switch (activeMode) {
    case "notes":
      return [
        `Buat ringkasan 5 baris dari ${shortTopic}`,
        `Apa jebakan ujian paling sering di ${shortTopic}?`,
        `Beri analogi sederhana untuk ${shortTopic}`,
      ];
    case "recall":
      return [
        `Beri jembatan keledai (mnemonic) untuk ${shortTopic}`,
        `Jelaskan inti ${shortTopic} dalam 2 kalimat`,
        `Kenapa konsep ${shortTopic} sering tertukar?`,
      ];
    case "quiz":
      return [
        `Bantu pahami konsep ${shortTopic} tanpa bocorkan jawaban`,
        `Beri 1 contoh soal & langkah penyelesaian ${shortTopic}`,
        `Apa kesalahan konsep paling umum di ${shortTopic}?`,
      ];
    case "graph":
      return [
        `Bagaimana keterkaitan ${shortTopic} dengan konsep lain?`,
        `Jelaskan ${shortTopic} secara bertahap dari dasar`,
        `Beri contoh penerapan nyata ${shortTopic}`,
      ];
    case "blurting":
      return [
        `Apa 4 kata kunci wajib diingat dari ${shortTopic}?`,
        `Buat kerangka cepat untuk menghafal ${shortTopic}`,
        `Jelaskan poin inti ${shortTopic} yang sering terlewat`,
      ];
    case "feynman":
      return [
        `Uji pemahamanku tentang ${shortTopic} dengan 1 pertanyaan`,
        `Bagaimana menjelaskan ${shortTopic} ke pemula?`,
        `Beri analogi sehari-hari untuk ${shortTopic}`,
      ];
    default:
      return [
        `Jelaskan konsep utama ${shortTopic} secara ringkas`,
        `Buat ringkasan 5 baris biar gampang kuingat`,
        `Beri 1 contoh soal beserta langkah penyelesaiannya`,
      ];
  }
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " potongan kode, ")
    .replace(/\$\$[\s\S]*?\$\$/g, " rumus matematika, ")
    .replace(/\$[^$]+\$/g, " rumus, ")
    .replace(/[#>*_`~[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function createTutorFlashcardRecord(params: {
  moduleId: string;
  nodeId: string;
  front: string;
  back: string;
}) {
  const now = new Date();
  const nowMs = now.getTime();
  const empty = createEmptyCard(now);
  return {
    id: `${params.moduleId}__tutor_${nowMs}_${Math.random().toString(36).slice(2, 5)}`,
    moduleId: params.moduleId,
    nodeId: params.nodeId,
    front: params.front,
    back: params.back,
    tags: ["tutor-ai"],
    due: empty.due,
    stability: empty.stability,
    difficulty: empty.difficulty,
    scheduled_days: empty.scheduled_days,
    learning_steps: empty.learning_steps,
    reps: empty.reps,
    lapses: empty.lapses,
    state: empty.state,
    last_review: empty.last_review,
    createdAt: nowMs,
    updatedAt: nowMs,
  };
}

interface TutorChatSidebarProps {
  open: boolean;
  onClose: () => void;
  activeModule: StudyModule | null;
  activeMode?: WorkspaceTabId | null;
  activeNodeTitle?: string | null;
  pendingPrompt?: { id: number; text: string } | null;
  onPendingPromptConsumed?: () => void;
  onVerifyInSource?: (keyword: string) => void;
  onDataUpdated?: () => Promise<void>;
}

export function TutorChatSidebar({
  open,
  onClose,
  activeModule,
  activeMode = null,
  activeNodeTitle = null,
  pendingPrompt,
  onPendingPromptConsumed,
  onVerifyInSource,
  onDataUpdated,
}: TutorChatSidebarProps) {
  const { extraction, appearance, awardXp } = useSettingsStore();
  const isCompanionSpeaking = useCompanionStore((s) => s.isSpeaking);
  const companionEmotion = useCompanionStore((s) => s.emotion);
  const companionPersonaTone = useCompanionStore((s) => s.personaTone);
  const companionBondLevel = useCompanionStore((s) => s.bondLevel);
  const companionAngerStage = useCompanionStore((s) => s.angerStage);
  const companionVisualPose = useCompanionStore((s) => s.visualPoseOverride);

  const tutorAvatarSrc =
    companionAngerStage >= 3 || companionEmotion === "angry" || companionVisualPose === "angry"
      ? "/companion/makima/angry.webp"
      : companionAngerStage === 2 || companionVisualPose === "annoyed"
      ? "/companion/makima/annoyed.webp"
      : companionVisualPose === "smug"
      ? "/companion/makima/smug.webp"
      : companionVisualPose === "flustered"
      ? "/companion/makima/flustered.webp"
      : companionVisualPose === "heart_hands" || companionEmotion === "joy"
      ? "/companion/makima/heart_hands.webp"
      : companionEmotion === "happy" || companionEmotion === "proud"
      ? "/companion/makima/idle_mouth_smile.webp"
      : "/companion/makima/idle_open_closed.webp";

  const [chatScope, setChatScope] = useState<TutorChatScope>(
    activeModule ? "module" : "global"
  );
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [customFollowUps, setCustomFollowUps] = useState<string[] | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [agentNotice, setAgentNotice] = useState<string | null>(null);
  const [teacherMode, setTeacherMode] = useState(true);
  const [pendingAttachment, setPendingAttachment] =
    useState<PreparedChatAttachment | null>(null);
  const [attachmentLoadingMsg, setAttachmentLoadingMsg] = useState<string | null>(
    null
  );
  const tutorFileInputRef = useRef<HTMLInputElement>(null);
  const [solverOpen, setSolverOpen] = useState(false);
  const [wideDesktop, setWideDesktop] = useState(false);
  const [savedCardMsgIds, setSavedCardMsgIds] = useState<Set<string>>(new Set());
  const [typingMsgId, setTypingMsgId] = useState<string | null>(null);
  const [typingCharCount, setTypingCharCount] = useState<number>(0);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);

  const listEndRef = useRef<HTMLDivElement>(null);
  const consumedPromptIdRef = useRef<number | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const moduleId = activeModule?.id ?? null;

  const effectiveScope: TutorChatScope = activeModule ? chatScope : "global";
  const baseScopeId =
    effectiveScope === "global"
      ? GLOBAL_CHAT_SCOPE_ID
      : moduleId ?? GLOBAL_CHAT_SCOPE_ID;

  const [chatTabs, setChatTabs] = useState<TutorChatTabMeta[]>(() =>
    loadTutorTabsForScope(baseScopeId)
  );
  const [activeTabId, setActiveTabId] = useState<string>("default");

  const storageScopeId = buildTutorDbScopeId(baseScopeId, activeTabId);

  // Reload tab list whenever switching between modules or module <-> global scope
  useEffect(() => {
    const loaded = loadTutorTabsForScope(baseScopeId);
    const t = window.setTimeout(() => {
      setChatTabs(loaded);
      setActiveTabId(loaded[0]?.id ?? "default");
    }, 0);
    return () => window.clearTimeout(t);
  }, [baseScopeId]);

  const contextTopicLabel =
    effectiveScope === "global"
      ? "Obrolan Umum & Tanya Bebas"
      : activeNodeTitle || activeModule?.title || "Modul Aktif";

  const contextChipLabel =
    effectiveScope === "global"
      ? "Global · Obrolan Umum"
      : `${activeMode ? MODE_DISPLAY_LABELS[activeMode] : "Materi"} · ${contextTopicLabel}`;

  const defaultQuickPrompts = getContextualQuickPrompts(
    effectiveScope,
    activeMode,
    contextTopicLabel
  );
  const followUps = customFollowUps ?? defaultQuickPrompts;

  const wasOpenRef = useRef(open);
  const speakingMsgIdRef = useRef<string | null>(null);

  const stopSpeaking = useCallback(() => {
    speakingMsgIdRef.current = null;
    useCompanionStore.getState().stopVoice();
    setSpeakingMsgId(null);
  }, []);

  const speakReply = useCallback(
    (msgId: string, rawText: string) => {
      const cleaned = stripMarkdownForSpeech(rawText);
      if (!cleaned) return;
      speakingMsgIdRef.current = msgId;
      setSpeakingMsgId(msgId);
      const store = useCompanionStore.getState();
      const job =
        cleaned.length > 280
          ? store.speakSegments(
              buildSegmentsFromText(cleaned, {
                mode: "explain",
                defaultPose: "encourage",
                defaultTone: "calm",
              }),
              "explain",
              0
            )
          : store.speakText(cleaned, "calm", { priority: "critical" });
      void job.finally(() => {
        if (speakingMsgIdRef.current === msgId) {
          speakingMsgIdRef.current = null;
        }
        setSpeakingMsgId((curr) => (curr === msgId ? null : curr));
      });
    },
    []
  );

  // Only stop speech when sidebar transitions from OPEN -> CLOSED (or when sidebar itself was speaking)
  // Prevents silent closed sidebar mounts/re-renders from killing Makima's long explanations!
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (wasOpen && !open) {
      if (speakingMsgIdRef.current) {
        speakingMsgIdRef.current = null;
        setSpeakingMsgId(null);
        useCompanionStore.getState().stopVoice();
      }
      try {
        recognitionRef.current?.stop();
      } catch {}
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (speakingMsgIdRef.current) {
        speakingMsgIdRef.current = null;
        useCompanionStore.getState().stopVoice();
      }
      try {
        recognitionRef.current?.stop();
      } catch {}
    };
  }, []);

  // Automatically switch back to module scope when switching active modules so general chat never leaks
  useEffect(() => {
    if (!moduleId) return;
    const t = window.setTimeout(() => {
      setChatScope("module");
      setCustomFollowUps(null);
    }, 0);
    return () => window.clearTimeout(t);
  }, [moduleId]);

  // Reset custom follow-ups whenever mode/node context changes so 3 auto quick prompts reflect active screen
  useEffect(() => {
    const t = window.setTimeout(() => {
      setCustomFollowUps(null);
    }, 0);
    return () => window.clearTimeout(t);
  }, [activeMode, activeNodeTitle, effectiveScope]);

  useEffect(() => {
    let active = true;
    Promise.all([
      db.tutorMessages
        .where("moduleId")
        .equals(storageScopeId)
        .sortBy("createdAt"),
      moduleId
        ? db.nodes.where("moduleId").equals(moduleId).toArray()
        : Promise.resolve([] as ConceptNode[]),
    ])
      .then(([savedMsgs, savedNodes]) => {
        if (!active) return;
        setMessages(savedMsgs);
        setNodes(savedNodes);
        setErrorMsg(null);
      })
      .catch(() => {
        if (active) {
          setMessages([]);
          setNodes([]);
        }
      });

    return () => {
      active = false;
    };
  }, [storageScopeId, moduleId]);

  useEffect(() => {
    if (!open) return;
    listEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, open]);

  const handleAttachFile = useCallback(async (file: File | null | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setAttachmentLoadingMsg(`Membaca "${file.name}"...`);
    try {
      const prepared = await prepareChatAttachment(file, (detail) =>
        setAttachmentLoadingMsg(detail)
      );
      setPendingAttachment(prepared);
      setTeacherMode(true);
      playTick();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal membaca file lampiran."
      );
    } finally {
      setAttachmentLoadingMsg(null);
    }
  }, []);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const attachmentToSend = pendingAttachment ?? undefined;
      const trimmed =
        rawText.trim() ||
        (attachmentToSend
          ? `Tolong jelaskan isi materi dari file "${attachmentToSend.name}" secara runtut seperti guru profesional.`
          : "");
      if (!trimmed || sending) return;
      if (effectiveScope === "module" && !activeModule && !attachmentToSend) return;

      setSending(true);
      setErrorMsg(null);
      setInput("");
      setPendingAttachment(null);

      const now = Date.now();
      const scopeId = storageScopeId;
      const displayContent = attachmentToSend
        ? `📎 [${attachmentToSend.name}] ${trimmed}`
        : trimmed;
      const userMsg: TutorMessage = {
        id: `tmsg_${now}_u_${Math.random().toString(36).slice(2, 6)}`,
        moduleId: scopeId,
        role: "user",
        content: displayContent,
        createdAt: now,
      };

      const nextHistory = [...messages, userMsg];
      setMessages(nextHistory);
      await db.tutorMessages.put(userMsg);

      // Auto-title default tab from first user message
      setChatTabs((prev) => {
        const updated = prev.map((t) => {
          if (t.id !== activeTabId) return t;
          if (!/^Tab\s+\d+$/i.test(t.title.trim())) return t;
          const clean = trimmed.replace(/\s+/g, " ").trim();
          return {
            ...t,
            title: clean.length > 22 ? `${clean.slice(0, 22)}…` : clean,
          };
        });
        saveTutorTabsForScope(baseScopeId, updated);
        return updated;
      });

      // Capture live screen snapshot & track direct command fallback
      const screenSnapshot = captureLiveScreenContext(contextChipLabel);
      const directAction = detectDirectUserAgentAction(trimmed);

      try {
        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            effectiveScope === "global" || !activeModule
              ? {
                  moduleTitle: attachmentToSend
                    ? attachmentToSend.name.replace(/\.[^.]+$/, "")
                    : "AlbetLearn.ai · Obrolan Umum",
                  moduleSummary:
                    "Ruang obrolan umum bersama Makima di AlbetLearn.ai untuk diskusi strategi belajar, motivasi, pembacaan layar aktif, dan penjelasan materi layaknya guru profesional.",
                  nodeSummaries: [],
                  history: nextHistory.slice(-12).map((m) => ({
                    role: m.role,
                    content: m.content.slice(0, 1400),
                  })),
                  message: trimmed,
                  subjectDomain: "auto",
                  language: extraction.language,
                  personaTone: companionPersonaTone,
                  teacherMode,
                  attachment: attachmentToSend,
                  bondLevel: companionBondLevel,
                  angerStage: companionAngerStage,
                  screenSnapshot,
                }
              : {
                  moduleTitle: activeModule.title,
                  moduleSummary: (activeModule.summary || "").slice(0, 3800),
                  sourceExcerpt: activeModule.sourceText?.slice(0, 4000),
                  nodeSummaries: nodes.slice(0, 20).map((n) => ({
                    title: n.title.slice(0, 160),
                    summary: (n.microLesson || n.summary || n.title).slice(0, 750),
                  })),
                  history: nextHistory.slice(-12).map((m) => ({
                    role: m.role,
                    content: m.content.slice(0, 1400),
                  })),
                  message: activeNodeTitle
                    ? `[Konteks ${activeMode ? MODE_DISPLAY_LABELS[activeMode] : "Materi"} · ${activeNodeTitle}] ${trimmed}`
                    : trimmed,
                  subjectDomain: activeModule.subjectDomain ?? "auto",
                  language: extraction.language,
                  personaTone: companionPersonaTone,
                  teacherMode,
                  attachment: attachmentToSend,
                  bondLevel: companionBondLevel,
                  angerStage: companionAngerStage,
                  screenSnapshot,
                }
          ),
        });

        const data = (await res.json()) as {
          reply?: string;
          suggestedFollowUps?: string[];
          actions?: AgentAction[];
          meta?: { engineLabel?: string };
          error?: string;
        };

        if (!res.ok || !data.reply) {
          throw new Error(
            data.error || "Tutor AI sedang tidak dapat dihubungi."
          );
        }

        const actionsToExecute: AgentAction[] =
          Array.isArray(data.actions) && data.actions.length > 0
            ? data.actions
            : directAction
            ? [directAction]
            : [];
        if (actionsToExecute.length > 0) {
          const doneDetails: string[] = [];
          for (const act of actionsToExecute.slice(0, 5)) {
            const rc = await executeAgentAction(act, {
              activeModuleId: activeModule?.id ?? null,
            });
            if (rc.detail) doneDetails.push(rc.detail);
          }
          if (doneDetails.length > 0) {
            setAgentNotice(doneDetails.join(" · "));
            window.setTimeout(() => setAgentNotice(null), 4500);
          }
        }

        const assistantMsg: TutorMessage = {
          id: `tmsg_${Date.now()}_a_${Math.random().toString(36).slice(2, 6)}`,
          moduleId: scopeId,
          role: "assistant",
          content: data.reply,
          createdAt: Date.now(),
        };

        await db.tutorMessages.put(assistantMsg);
        setMessages((prev) => [...prev, assistantMsg]);
        if (!appearance.reducedMotion) {
          setTypingMsgId(assistantMsg.id);
          setTypingCharCount(24);
        }
        if (data.meta?.engineLabel) {
          setEngineLabel(data.meta.engineLabel);
        }
        if (
          Array.isArray(data.suggestedFollowUps) &&
          data.suggestedFollowUps.length > 0
        ) {
          setCustomFollowUps(data.suggestedFollowUps.slice(0, 3));
        }
        if (onDataUpdated) await onDataUpdated();
      } catch (err) {
        if (directAction) {
          const rc = await executeAgentAction(directAction, {
            activeModuleId: activeModule?.id ?? null,
          });
          setAgentNotice(rc.detail);
          window.setTimeout(() => setAgentNotice(null), 4000);
        }
        const fallbackMsg: TutorMessage = {
          id: `tmsg_${Date.now()}_a_fb`,
          moduleId: scopeId,
          role: "assistant",
          content:
            effectiveScope === "global"
              ? `Aku ${MAKIMA_NAME}. Koneksi sedang offline, tetapi kita tetap bisa membedah modul lokalmu dengan tenang kapan saja.`
              : `> **Inti (${activeModule?.title}):** ${activeModule?.summary}\n\n_(Mode cadangan offline aktif karena koneksi terputus.)_`,
          createdAt: Date.now(),
        };
        await db.tutorMessages.put(fallbackMsg);
        setMessages((prev) => [...prev, fallbackMsg]);
        setErrorMsg(
          err instanceof Error ? err.message : "Menggunakan balasan offline."
        );
      } finally {
        setSending(false);
      }
    },
    [
      activeMode,
      activeModule,
      activeNodeTitle,
      activeTabId,
      appearance.reducedMotion,
      baseScopeId,
      companionAngerStage,
      companionBondLevel,
      companionPersonaTone,
      contextChipLabel,
      effectiveScope,
      extraction.language,
      messages,
      nodes,
      onDataUpdated,
      pendingAttachment,
      sending,
      storageScopeId,
      teacherMode,
    ]
  );

  const handleToggleMic = () => {
    if (typeof window === "undefined") return;
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      setIsListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecCtor) {
      setErrorMsg(
        "Browser ini belum mendukung input mikrofon suara. Gunakan Chrome/Edge atau ketik langsung di bawah."
      );
      return;
    }

    stopSpeaking();
    setErrorMsg(null);
    const rec = new SpeechRecCtor();
    rec.lang = extraction.language === "en" ? "en-US" : "id-ID";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim() ?? "";
      if (transcript) {
        setInput(transcript);
        void sendMessage(transcript);
      }
    };
    rec.onerror = () => {
      setIsListening(false);
    };
    rec.onend = () => {
      setIsListening(false);
    };
    recognitionRef.current = rec;
    try {
      rec.start();
      setIsListening(true);
      playTick();
    } catch {
      setIsListening(false);
    }
  };

  // Smooth streaming-like typing reveal for the newest AI reply
  useEffect(() => {
    if (!typingMsgId) return;
    const target = messages.find((m) => m.id === typingMsgId);
    if (!target || typingCharCount >= target.content.length) {
      const doneTimer = window.setTimeout(() => setTypingMsgId(null), 10);
      return () => window.clearTimeout(doneTimer);
    }
    const timer = window.setTimeout(() => {
      setTypingCharCount((c) => Math.min(target.content.length, c + 18));
    }, 14);
    return () => window.clearTimeout(timer);
  }, [typingMsgId, typingCharCount, messages]);

  const handleSaveReplyAsFlashcard = async (msg: TutorMessage, msgIndex: number) => {
    if (!activeModule || savedCardMsgIds.has(msg.id)) return;
    const prevUserMsg = [...messages.slice(0, msgIndex)]
      .reverse()
      .find((m) => m.role === "user");
    const front = prevUserMsg
      ? prevUserMsg.content.slice(0, 180)
      : `Poin inti dari Tutor AI (${activeModule.title})`;
    const targetNodeId = nodes[0]?.id ?? `${activeModule.id}__general`;
    const record = createTutorFlashcardRecord({
      moduleId: activeModule.id,
      nodeId: targetNodeId,
      front,
      back: msg.content.slice(0, 900),
    });

    await db.transaction("rw", [db.flashcards, db.modules], async () => {
      await db.flashcards.put(record);
      await db.modules.update(activeModule.id, {
        flashcardCount: (activeModule.flashcardCount ?? 0) + 1,
        updatedAt: record.updatedAt,
      });
    });

    setSavedCardMsgIds((prev) => new Set(prev).add(msg.id));
    playCorrect(1);
    awardXp(5, "Flashcard dari Tutor AI", 1);
    if (onDataUpdated) await onDataUpdated();
  };

  // Trigger external injected prompt (e.g., from Tempel "Jelaskan AI" or Sumber)
  useEffect(() => {
    if (!open || !pendingPrompt || !activeModule || sending) return;
    if (consumedPromptIdRef.current === pendingPrompt.id) return;
    consumedPromptIdRef.current = pendingPrompt.id;
    void sendMessage(pendingPrompt.text);
    onPendingPromptConsumed?.();
  }, [open, pendingPrompt, activeModule, sending, sendMessage, onPendingPromptConsumed]);

  const handleClearHistory = async () => {
    playTick();
    await db.tutorMessages.where("moduleId").equals(storageScopeId).delete();
    setMessages([]);
    setCustomFollowUps(null);
    setErrorMsg(null);
    if (onDataUpdated) await onDataUpdated();
  };

  const handleCreateNewTab = () => {
    playTick();
    stopSpeaking();
    const newId = `t_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 5)}`;
    const nextNum = chatTabs.length + 1;
    const newTab: TutorChatTabMeta = {
      id: newId,
      title: `Tab ${nextNum}`,
      createdAt: Date.now(),
    };
    const nextTabs = [...chatTabs, newTab].slice(-6);
    setChatTabs(nextTabs);
    saveTutorTabsForScope(baseScopeId, nextTabs);
    setActiveTabId(newId);
    setMessages([]);
    setCustomFollowUps(null);
    setErrorMsg(null);
  };

  const handleCloseTab = async (tabId: string) => {
    playTick();
    const targetDbScope = buildTutorDbScopeId(baseScopeId, tabId);
    await db.tutorMessages.where("moduleId").equals(targetDbScope).delete();
    const remaining = chatTabs.filter((t) => t.id !== tabId);
    if (remaining.length === 0) {
      const fresh = [getDefaultTutorTab()];
      setChatTabs(fresh);
      saveTutorTabsForScope(baseScopeId, fresh);
      setActiveTabId("default");
      setMessages([]);
      setCustomFollowUps(null);
      return;
    }
    setChatTabs(remaining);
    saveTutorTabsForScope(baseScopeId, remaining);
    if (activeTabId === tabId) {
      setActiveTabId(remaining[remaining.length - 1].id);
    }
  };

  if (!open) return null;

  const panelBody = (
    <div
      aria-label="Sidebar Tutor AI"
      data-testid="tutor-chat-sidebar"
      className="flex h-full flex-col bg-[var(--surface-panel)] text-[var(--text-primary)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={tutorAvatarSrc}
              alt={MAKIMA_NAME}
              data-testid="tutor-makima-avatar"
              className={`h-9 w-9 rounded-full border object-cover object-top bg-[#132347] transition-all ${
                isCompanionSpeaking || speakingMsgId
                  ? "border-[#38BDF8] ring-2 ring-[#38BDF8]/40"
                  : companionAngerStage >= 2 || companionEmotion === "angry"
                  ? "border-rose-500/80 ring-1 ring-rose-500/40"
                  : companionEmotion === "shy"
                  ? "border-rose-400/60"
                  : "border-[#38BDF8]/45"
              }`}
            />
            <span
              className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--surface-panel)] ${
                isCompanionSpeaking || speakingMsgId
                  ? "animate-pulse bg-[#38BDF8]"
                  : "bg-[#22c55e]"
              }`}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-xs font-extrabold tracking-tight text-[var(--text-primary)]">
                {MAKIMA_NAME} · Tutor Modul
              </h2>
            </div>
            <p className="truncate font-mono text-[10px] text-[var(--text-muted)]">
              {isCompanionSpeaking || speakingMsgId
                ? "Sedang berbicara…"
                : engineLabel || (activeModule ? activeModule.title : "Siap menemani")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSolverOpen(true)}
            title="Bedah Soal Step-by-Step"
            aria-label="Buka Bedah Soal Step-by-Step"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-1 text-[10px] font-bold text-[var(--highlight)] transition-colors hover:border-[var(--highlight)]"
          >
            <Wrench className="h-3 w-3" />
            <span>Bedah Soal</span>
          </button>
          <button
            type="button"
            onClick={() => {
              playTick();
              setWideDesktop((w) => !w);
            }}
            title={wideDesktop ? "Kecilkan panel Tutor" : "Lebarkan panel Tutor"}
            aria-label="Ubah lebar panel Tutor AI"
            className="hidden xl:inline-flex rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Tutor AI"
            className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scope Switcher (Modul vs Global) + Active Context Chip + "+ Chat Baru" */}
      <div className="space-y-2 border-b border-[var(--border-subtle)] bg-[var(--surface-bg)]/55 px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Scope Riwayat Chat Tutor"
            className="inline-flex items-center rounded-lg bg-[var(--surface-bg)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              data-testid="tutor-scope-module"
              aria-selected={effectiveScope === "module"}
              disabled={!activeModule}
              onClick={() => {
                playTick();
                setChatScope("module");
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors disabled:opacity-40 ${
                effectiveScope === "module"
                  ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <BookOpen className="h-3 w-3" />
              <span>Modul Ini</span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="tutor-scope-global"
              aria-selected={effectiveScope === "global"}
              onClick={() => {
                playTick();
                setChatScope("global");
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                effectiveScope === "global"
                  ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Globe2 className="h-3 w-3" />
              <span>Global</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="tutor-new-chat-btn"
              onClick={handleCreateNewTab}
              title="Buka tab obrolan baru tanpa menghapus riwayat tab sebelumnya"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#38BDF8]/40 bg-[#2563EB]/15 px-2 py-1 text-[10px] font-bold text-[#38BDF8] transition-colors hover:bg-[#2563EB]/25"
            >
              <Plus className="h-3 w-3" />
              <span>Tab Baru</span>
            </button>
            <button
              type="button"
              data-testid="tutor-clear-chat-btn"
              disabled={messages.length === 0}
              onClick={() => void handleClearHistory()}
              title="Bersihkan isi pesan di tab obrolan ini"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 text-[10px] font-bold text-[var(--text-secondary)] transition-colors hover:border-rose-400/50 hover:text-rose-300 disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
              <span>Bersihkan</span>
            </button>
          </div>
        </div>

        {/* Multi-Tab Chat Strip */}
        <div
          data-testid="tutor-chat-tabs"
          className="albet-no-scrollbar flex items-center gap-1 overflow-x-auto"
        >
          {chatTabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                className={`inline-flex max-w-[140px] shrink-0 items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                  isActive
                    ? "border-[#38BDF8] bg-[#2563EB]/20 text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[#38BDF8]/50 hover:text-[var(--text-primary)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    setActiveTabId(tab.id);
                    setCustomFollowUps(null);
                  }}
                  className="truncate text-left"
                  title={tab.title}
                >
                  {tab.title}
                </button>
                {chatTabs.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void handleCloseTab(tab.id)}
                    aria-label={`Tutup ${tab.title}`}
                    className="rounded p-0.5 text-[var(--text-muted)] hover:text-rose-300"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div
          data-testid="tutor-context-chip"
          className="flex items-center gap-1.5 rounded-lg bg-[var(--surface-bg)] px-2.5 py-1 text-[11px]"
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--highlight)]" />
          <span className="truncate font-semibold text-[var(--text-primary)]">
            {contextChipLabel}
          </span>
        </div>
      </div>

      {/* Chat Messages */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
        {effectiveScope === "module" && !activeModule ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 text-center text-xs text-[var(--text-secondary)]">
            Pilih atau muat modul terlebih dahulu agar Tutor AI memahami konteks
            materi Anda, atau beralih ke tab <strong>Global</strong> untuk tanya
            bebas.
          </div>
        ) : messages.length === 0 ? (
          <div className="space-y-3">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {effectiveScope === "global"
                    ? "Ruang Obrolan Global"
                    : "Konteks Materi Terisolasi"}
                </span>
              </div>
              {effectiveScope === "global" ? (
                <span>
                  Santai saja di sini… kamu bebas cerita atau tanya strategi belajar apa pun ke aku tanpa mencampur catatan modulmu.
                </span>
              ) : (
                <span>
                  Aku sudah baca ringkasan dan{" "}
                  <strong className="text-[var(--text-primary)]">
                    {nodes.length} konsep
                  </strong>{" "}
                  dari{" "}
                  <strong className="text-[var(--text-primary)]">
                    {activeModule?.title}
                  </strong>
                  . Duduk dekat sini ya… bagian mana yang mau kita bedah dulu?
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Saran Cepat ({effectiveScope === "global" ? "Global" : activeMode ? MODE_DISPLAY_LABELS[activeMode] : "Modul"})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {defaultQuickPrompts.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendMessage(chip)}
                    className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-left text-xs font-semibold text-[var(--highlight)] transition-colors hover:border-[var(--highlight)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg, msgIndex) => {
            const isTyping = msg.role === "assistant" && msg.id === typingMsgId;
            const visibleContent = isTyping
              ? msg.content.slice(0, typingCharCount)
              : msg.content;
            const savedAsCard = savedCardMsgIds.has(msg.id);

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`min-w-0 max-w-[94%] overflow-hidden break-words rounded-2xl px-3.5 py-2.5 text-xs ${
                    msg.role === "user"
                      ? "bg-[var(--accent-bg)] text-[var(--accent-fg)] font-medium"
                      : "border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)]"
                  }`}
                >
                  {msg.role === "user" ? (
                    <p className="whitespace-pre-wrap leading-relaxed">
                      {msg.content}
                    </p>
                  ) : (
                    <>
                      <RichContent content={visibleContent} className="text-xs" />
                      {isTyping && (
                        <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-[var(--highlight)] align-middle" />
                      )}
                    </>
                  )}
                </div>

                {/* Action Chips under every AI reply */}
                {msg.role === "assistant" && !isTyping && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (speakingMsgId === msg.id) {
                          stopSpeaking();
                        } else {
                          speakReply(msg.id, msg.content);
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                        speakingMsgId === msg.id
                          ? "border-[var(--highlight)] bg-[var(--accent-soft)] text-[var(--highlight)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {speakingMsgId === msg.id ? (
                        <>
                          <Square className="h-2.5 w-2.5 fill-current" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-2.5 w-2.5 text-[var(--highlight)]" />
                          <span>Dengarkan</span>
                        </>
                      )}
                    </button>
                    {activeModule && (
                      <button
                        type="button"
                        disabled={savedAsCard}
                        onClick={() =>
                          void handleSaveReplyAsFlashcard(msg, msgIndex)
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                          savedAsCard
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                            : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {savedAsCard ? (
                          <>
                            <Check className="h-2.5 w-2.5" />
                            <span>Tersimpan</span>
                          </>
                        ) : (
                          <>
                            <Layers className="h-2.5 w-2.5 text-emerald-400" />
                            <span>+ Flashcard</span>
                          </>
                        )}
                      </button>
                    )}
                    {activeModule && onVerifyInSource && (
                      <button
                        type="button"
                        onClick={() => {
                          const keyword =
                            nodes[0]?.title.split(/[&(–—]/)[0].trim() ||
                            activeModule.title.split(/\s+/)[0];
                          onVerifyInSource(keyword);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--highlight)] hover:border-[var(--highlight)]"
                      >
                        <BookOpen className="h-2.5 w-2.5" />
                        <span>Cek Sumber</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--highlight)]" />
            <span>Tutor AI sedang menyusun jawaban...</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
            {errorMsg}
          </div>
        )}
        <div ref={listEndRef} />
      </div>

      {/* Quick Chips Bar when conversation started */}
      {(effectiveScope === "global" || activeModule) && messages.length > 0 && (
        <div className="albet-no-scrollbar flex gap-1.5 overflow-x-auto border-t border-[var(--border-subtle)] px-3.5 py-2">
          {followUps.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={sending}
              onClick={() => void sendMessage(chip)}
              className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--highlight)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              {chip}
            </button>
          ))}
        </div>
      )}

      {/* Input Composer (Mode Guru + Upload File + 2-Way Voice Mic + Text) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="border-t border-[var(--border-subtle)] p-3 space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="tutor-teacher-mode-toggle"
              aria-pressed={teacherMode}
              onClick={() => {
                playTick();
                setTeacherMode((v) => !v);
              }}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                teacherMode
                  ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-300"
                  : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <GraduationCap className="h-3 w-3" />
              <span>Mode Guru {teacherMode ? "Aktif" : "Mati"}</span>
            </button>
            <button
              type="button"
              data-testid="tutor-read-screen-btn"
              disabled={sending}
              onClick={() => {
                playTick();
                void sendMessage(
                  "Baca layar yang sedang terbuka sekarang, lalu jelaskan isi atau bantu aku menyelesaikan hal yang tampil di layar ini."
                );
              }}
              title="Baca konten yang sedang tampil di layar saat ini"
              className="inline-flex items-center gap-1 rounded-lg border border-[#38BDF8]/40 bg-[#2563EB]/15 px-2 py-0.5 text-[10px] font-bold text-[#38BDF8] transition-colors hover:bg-[#2563EB]/25 disabled:opacity-40"
            >
              <Eye className="h-3 w-3" />
              <span>Baca Layar</span>
            </button>
          </div>
          {attachmentLoadingMsg && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--highlight)]">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span className="truncate max-w-[140px]">{attachmentLoadingMsg}</span>
            </span>
          )}
        </div>

        {agentNotice && (
          <div className="rounded-lg border border-emerald-400/40 bg-emerald-500/12 px-2.5 py-1 text-[10px] font-semibold text-emerald-200">
            ✓ {agentNotice}
          </div>
        )}

        {pendingAttachment && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#38BDF8]/40 bg-[var(--surface-bg)] px-2.5 py-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
              <span className="truncate text-[11px] font-bold text-[var(--text-primary)]">
                {pendingAttachment.name}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPendingAttachment(null)}
              aria-label="Hapus lampiran tutor"
              className="rounded p-0.5 text-[var(--text-muted)] hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <input
            ref={tutorFileInputRef}
            type="file"
            accept={CHAT_ATTACHMENT_ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleAttachFile(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            data-testid="tutor-upload-btn"
            disabled={Boolean(attachmentLoadingMsg) || sending}
            onClick={() => tutorFileInputRef.current?.click()}
            aria-label="Unggah file materi ke Tutor AI"
            title="Unggah PDF, PPTX, DOCX, TXT, atau Foto"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] text-[var(--text-secondary)] transition-colors hover:border-[var(--highlight)] hover:text-[var(--highlight)] disabled:opacity-40"
          >
            <Paperclip className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="tutor-mic-btn"
            disabled={(effectiveScope === "module" && !activeModule && !pendingAttachment) || sending}
            onClick={handleToggleMic}
            aria-label={isListening ? "Hentikan mikrofon" : "Ngobrol pakai suara (Mic)"}
            title={isListening ? "Klik untuk berhenti" : "Ngobrol pakai suara (Mic)"}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-all disabled:opacity-40 ${
              isListening
                ? "animate-pulse border-rose-500 bg-rose-500/20 text-rose-400"
                : "border-[var(--border-strong)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--highlight)]"
            }`}
          >
            {isListening ? (
              <MicOff className="h-4 w-4" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={(e) => {
              const imgFile = Array.from(e.clipboardData.files || []).find((f) =>
                f.type.startsWith("image/")
              );
              if (imgFile) {
                e.preventDefault();
                void handleAttachFile(imgFile);
              }
            }}
            disabled={(effectiveScope === "module" && !activeModule && !pendingAttachment) || sending}
            placeholder={
              isListening
                ? "Mendengarkan suaramu..."
                : pendingAttachment
                ? `Tanya soal "${pendingAttachment.name}" atau kirim...`
                : effectiveScope === "global"
                ? `Tanya atau unggah file ke ${MAKIMA_NAME}...`
                : activeModule
                ? `Tanya ${MAKIMA_NAME} atau unggah file...`
                : "Muat modul atau unggah file..."
            }
            aria-label="Tanya Tutor AI"
            className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={
              (effectiveScope === "module" && !activeModule && !pendingAttachment) ||
              sending ||
              (!input.trim() && !pendingAttachment)
            }
            aria-label="Kirim pesan ke Tutor AI"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  );

  return (
    <>
      {/* Mobile & Tablet Backdrop */}
      <div
        className="no-print fixed inset-0 z-40 bg-black/60 backdrop-blur-xs xl:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Single Responsive Container: Persistent Right Split-Screen on xl+, Slide-Over Drawer on <xl */}
      <aside
        aria-label="Panel Tutor AI"
        className={`no-print fixed inset-y-0 right-0 z-50 flex h-dvh w-full max-w-sm shrink-0 flex-col border-l border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl transition-[width] duration-200 xl:sticky xl:inset-auto xl:top-[49px] xl:z-auto xl:h-[calc(100dvh-49px)] xl:max-w-none xl:border-[var(--border-subtle)] xl:shadow-none ${
          wideDesktop ? "xl:w-[440px]" : "xl:w-[340px]"
        }`}
      >
        {panelBody}
      </aside>

      <StepSolverModal
        open={solverOpen}
        onClose={() => setSolverOpen(false)}
        moduleTitle={activeModule?.title}
        subjectDomain={activeModule?.subjectDomain}
      />
    </>
  );
}

export function TutorToggleButton({
  open,
  onClick,
}: {
  open: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={open}
      className={`no-print inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
        open
          ? "border-[var(--highlight)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
          : "border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--highlight)]"
      }`}
    >
      <MessageSquare className="h-3.5 w-3.5" />
      <span>Tutor AI</span>
    </button>
  );
}
