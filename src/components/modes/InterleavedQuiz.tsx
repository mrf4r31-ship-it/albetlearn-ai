"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { createEmptyCard } from "ts-fsrs";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Crown,
  Flame,
  Layers,
  ListChecks,
  Loader2,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Timer,
  Trash2,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import {
  db,
  normalizeQuizDifficulty,
  type ConceptNode,
  type QuizDifficulty,
  type QuizDifficultySetting,
  type QuizFocusSetting,
  type QuizItem,
  type StudyModule,
} from "@/lib/db/dexie";
import { syncModuleMasteryGating, updateBktMastery } from "@/lib/cognitive/bkt";
import { propagateFireCredit } from "@/lib/cognitive/fire";
import { getSubjectPromptInstruction } from "@/lib/ai/subjectProfiles";
import {
  generateOfflineQuizBatch,
  type OfflineEssayRubricResult,
  type SubjectDomainHint,
} from "@/lib/ai/offlineFallback";
import { RichContent } from "@/components/common/RichContent";
import { ContextualExplain } from "@/components/common/ContextualExplain";
import {
  AnimatedProgressBar,
  ComboBadge,
  XpFloater,
  triggerMinimalConfetti,
  type XpFloatItem,
} from "@/components/common/MotionPrimitives";
import { SessionRecapCard } from "@/components/common/SessionRecapCard";
import { NextStepBar } from "@/components/common/NextStepBar";
import {
  playCorrect,
  playCriticalHit,
  playLevelUp,
  playTick,
  playTimerTick,
  playWrong,
} from "@/lib/audio/soundEngine";
import { useCompanionStore } from "@/store/useCompanionStore";
import {
  getComboMultiplier,
  useSettingsStore,
  type QuizFormatSetting,
} from "@/store/useSettingsStore";

type QuizPhase = "setup" | "active" | "finished";
type QuizPracticeMode = "standard" | "essay_case" | "boss" | "blitz";

interface QuizAnswerRecord {
  quiz: QuizItem;
  userAnswer: string;
  isCorrect: boolean;
  timedOut: boolean;
  durationMs: number;
  rubricGrade?: OfflineEssayRubricResult;
}

interface QuizAiStatus {
  connected: boolean;
  modeLabel: string;
  activeProvider: string;
  quotaRemaining: number;
  quotaLimit: number;
}

interface GeneratedQuizApiResponse {
  quizzes?: {
    id: string;
    nodeId: string;
    type: QuizItem["format"];
    difficulty?: QuizDifficulty;
    question: string;
    options: string[];
    correctAnswer: string;
    explanation: string;
  }[];
  meta?: {
    engineUsed: string;
    engineLabel?: string;
    cached?: boolean;
    generatedCount?: number;
    quotaRemaining?: number;
    quotaLimit?: number;
    isGuest?: boolean;
  };
  error?: string;
}

interface InterleavedQuizProps {
  activeModule: StudyModule;
  initialPracticeMode?: "standard" | "boss" | "blitz" | "revenge";
  onOpenFlashcards?: () => void;
  onAskTutor?: (prompt: string) => void;
  onActiveNodeChange?: (nodeTitle: string | null) => void;
  onVerifyInSource?: (keyword: string) => void;
  onDataUpdated: () => Promise<void>;
}

const QUICK_COUNTS = [5, 10, 20, 50, 100] as const;

const QUIZ_TYPE_PILLS: {
  id: QuizFormatSetting;
  label: string;
  shortLabel: string;
  hint: string;
}[] = [
  { id: "campuran", label: "Campuran", shortLabel: "Campuran", hint: "Semua tipe seimbang" },
  { id: "pilihan_ganda", label: "Pilihan Ganda", shortLabel: "Pilihan Ganda", hint: "4 opsi A–D" },
  { id: "benar_salah", label: "Benar / Salah", shortLabel: "Benar/Salah", hint: "Cek pernyataan cepat" },
  { id: "esai", label: "Esai Singkat", shortLabel: "Esai", hint: "Uraian + Rubrik AI" },
  { id: "studi_kasus", label: "Studi Kasus", shortLabel: "Studi Kasus", hint: "Skenario HOTS" },
];

const DIFFICULTY_PILLS: {
  id: QuizDifficultySetting;
  label: string;
  hint: string;
}[] = [
  { id: "easy", label: "Mudah", hint: "Definisi & konsep inti" },
  { id: "medium", label: "Sedang", hint: "Penerapan & analisis" },
  { id: "hard", label: "Sulit (HOTS)", hint: "Multi-langkah & studi kasus" },
  { id: "adaptive", label: "Adaptif", hint: "Sesuai mastery BKT" },
];

const FOCUS_PILLS: { id: QuizFocusSetting; label: string }[] = [
  { id: "all", label: "Semua Topik" },
  { id: "weak", label: "Topik Lemah Saja" },
];

function DifficultyBadge({
  difficulty,
}: {
  difficulty?: QuizItem["difficulty"];
}) {
  const normalized = normalizeQuizDifficulty(difficulty);
  const styleMap: Record<
    QuizDifficulty,
    { label: string; color: string; bg: string; border: string }
  > = {
    easy: {
      label: "Mudah",
      color: "#22c55e",
      bg: "rgba(34, 197, 94, 0.14)",
      border: "rgba(34, 197, 94, 0.45)",
    },
    medium: {
      label: "Sedang",
      color: "#eab308",
      bg: "rgba(234, 179, 8, 0.14)",
      border: "rgba(234, 179, 8, 0.45)",
    },
    hard: {
      label: "Sulit",
      color: "#ef4444",
      bg: "rgba(239, 68, 68, 0.14)",
      border: "rgba(239, 68, 68, 0.45)",
    },
  };
  const cfg = styleMap[normalized];
  return (
    <span
      className="inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase"
      style={{
        color: cfg.color,
        backgroundColor: cfg.bg,
        borderColor: cfg.border,
      }}
    >
      {cfg.label}
    </span>
  );
}

function buildOrderedQuizzes(
  quizzes: QuizItem[],
  nodes: ConceptNode[],
  order: "interleaved" | "berurutan"
): QuizItem[] {
  if (order === "berurutan") {
    const nodeIndex = new Map(nodes.map((n, i) => [n.id, i]));
    return [...quizzes].sort((a, b) => {
      const ia = nodeIndex.get(a.nodeId) ?? 999;
      const ib = nodeIndex.get(b.nodeId) ?? 999;
      if (ia !== ib) return ia - ib;
      return a.createdAt - b.createdAt;
    });
  }

  // Interleaved: group by nodeId, shuffle within groups, then round-robin across nodes
  const groups = new Map<string, QuizItem[]>();
  for (const q of quizzes) {
    const list = groups.get(q.nodeId) ?? [];
    list.push(q);
    groups.set(q.nodeId, list);
  }

  const buckets = Array.from(groups.values()).map((bucket) => {
    const copy = [...bucket];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  });

  for (let i = buckets.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [buckets[i], buckets[j]] = [buckets[j], buckets[i]];
  }

  const interleaved: QuizItem[] = [];
  let added = true;
  while (added) {
    added = false;
    for (const bucket of buckets) {
      const next = bucket.shift();
      if (next) {
        interleaved.push(next);
        added = true;
      }
    }
  }
  return interleaved;
}

function estimateEssayCorrect(userText: string, expectedAnswer: string): boolean {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4);

  const expectedWords = Array.from(new Set(clean(expectedAnswer)));
  if (expectedWords.length === 0) return userText.trim().length >= 15;
  const userSet = new Set(clean(userText));
  const matches = expectedWords.filter((w) => userSet.has(w)).length;
  return matches / expectedWords.length >= 0.3 || userText.trim().length >= 80;
}

function formatTypeLabel(type: QuizItem["format"]): string {
  switch (type) {
    case "pilihan_ganda":
      return "Pilihan Ganda";
    case "benar_salah":
      return "Benar / Salah";
    case "esai":
      return "Esai Singkat";
    case "studi_kasus":
      return "Studi Kasus";
  }
}

function selectTargetNodesForConfig(
  nodes: ConceptNode[],
  focus: QuizFocusSetting,
  bktThreshold: number,
  sessionWeakNodes: ConceptNode[] = []
): ConceptNode[] {
  if (nodes.length === 0) return [];
  if (focus === "all") return nodes;

  const weakSet = new Map<string, ConceptNode>();
  for (const n of sessionWeakNodes) {
    weakSet.set(n.id, n);
  }
  const byLowMastery = [...nodes].sort((a, b) => {
    const aWeak = a.hasMisconception ? 0 : 1;
    const bWeak = b.hasMisconception ? 0 : 1;
    if (aWeak !== bWeak) return aWeak - bWeak;
    return a.masteryScore - b.masteryScore;
  });

  for (const n of byLowMastery) {
    if (n.hasMisconception || n.masteryScore < bktThreshold) {
      weakSet.set(n.id, n);
    }
  }

  if (weakSet.size === 0) {
    const half = Math.max(1, Math.ceil(byLowMastery.length / 2));
    for (const n of byLowMastery.slice(0, half)) {
      weakSet.set(n.id, n);
    }
  }

  return Array.from(weakSet.values());
}

function filterSavedQuizzesForConfig(
  quizzes: QuizItem[],
  nodes: ConceptNode[],
  focus: QuizFocusSetting,
  difficulty: QuizDifficultySetting,
  bktThreshold: number,
  quizFormat: QuizFormatSetting = "campuran"
): QuizItem[] {
  const focusNodes = selectTargetNodesForConfig(nodes, focus, bktThreshold);
  const focusNodeIds = new Set(focusNodes.map((n) => n.id));

  const topicMatched =
    focus === "weak" && focusNodeIds.size > 0
      ? quizzes.filter((q) => focusNodeIds.has(q.nodeId))
      : quizzes;

  const formatMatched =
    quizFormat === "campuran"
      ? topicMatched
      : topicMatched.filter((q) => q.format === quizFormat);

  if (difficulty === "adaptive") {
    return formatMatched;
  }

  const exactDiff = formatMatched.filter(
    (q) => normalizeQuizDifficulty(q.difficulty) === difficulty
  );
  return exactDiff;
}

export function InterleavedQuiz({
  activeModule,
  initialPracticeMode,
  onOpenFlashcards,
  onAskTutor,
  onActiveNodeChange,
  onVerifyInSource,
  onDataUpdated,
}: InterleavedQuizProps) {
  const {
    session,
    extraction,
    cognitive,
    appearance,
    updateSession,
    updateExtraction,
  } = useSettingsStore();

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [allQuizzes, setAllQuizzes] = useState<QuizItem[]>([]);
  const [deck, setDeck] = useState<QuizItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [phase, setPhase] = useState<QuizPhase>("setup");
  const [manualConfigOpen, setManualConfigOpen] = useState<boolean>(
    initialPracticeMode === "boss" || initialPracticeMode === "blitz"
  );

  // AI status badge
  const [aiStatus, setAiStatus] = useState<QuizAiStatus | null>(null);

  // Per-question interaction state
  const [practiceMode, setPracticeMode] = useState<QuizPracticeMode>(
    initialPracticeMode === "boss" || initialPracticeMode === "blitz"
      ? initialPracticeMode
      : "standard"
  );
  const [essayCaseCount, setEssayCaseCount] = useState<2 | 3 | 4 | 5>(3);
  const [bossQuestionCount, setBossQuestionCount] = useState<8 | 10>(8);
  const [isBossSession, setIsBossSession] = useState(false);
  const [isBlitzSession, setIsBlitzSession] = useState(false);
  const [isRevengeSession, setIsRevengeSession] = useState(false);
  const [blitzSecondsLeft, setBlitzSecondsLeft] = useState(60);
  const [blitzScore, setBlitzScore] = useState(0);
  const [blitzNewBest, setBlitzNewBest] = useState(false);
  const [blitzBestAfterRun, setBlitzBestAfterRun] = useState(0);
  const [blitzXpAllowed, setBlitzXpAllowed] = useState(true);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [scratchpadText, setScratchpadText] = useState("");
  const [revengeClearedCount, setRevengeClearedCount] = useState(0);
  const [sessionXpEarned, setSessionXpEarned] = useState(0);
  const blitzScoreRef = useRef(0);
  const [bossMaxHp, setBossMaxHp] = useState(800);
  const [bossHp, setBossHp] = useState(800);
  const [bossHitKey, setBossHitKey] = useState(0);
  const [bossHitFlash, setBossHitFlash] = useState(false);
  const [bossDamageFloater, setBossDamageFloater] = useState<{
    id: number;
    label: string;
    isCrit: boolean;
  } | null>(null);
  const bossEnragedNotifiedRef = useRef(false);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [xpFloaters, setXpFloaters] = useState<XpFloatItem[]>([]);
  const floaterSeqRef = useRef(0);
  const scoreTrackerRef = useRef<{ correct: number; total: number }>({
    correct: 0,
    total: 0,
  });

  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [essayInput, setEssayInput] = useState("");
  const [essayRevealed, setEssayRevealed] = useState(false);
  const [gradingEssay, setGradingEssay] = useState(false);
  const [essayGradeError, setEssayGradeError] = useState<string | null>(null);
  const [instantFeedback, setInstantFeedback] =
    useState<QuizAnswerRecord | null>(null);
  const [fireNotice, setFireNotice] = useState<string | null>(null);

  // Timer state
  const [secondsLeft, setSecondsLeft] = useState<number>(
    session.questionTimerSeconds
  );
  const questionStartRef = useRef<number>(0);

  // Completed session records
  const [answers, setAnswers] = useState<QuizAnswerRecord[]>([]);

  // AI generation state
  const [generating, setGenerating] = useState(false);
  const [generatingLabel, setGeneratingLabel] = useState("");
  const [genError, setGenError] = useState<string | null>(null);
  const [genSuccessMsg, setGenSuccessMsg] = useState<string | null>(null);

  // Review screen CRUD edit/delete state
  const [editingQuizId, setEditingQuizId] = useState<string | null>(null);
  const [editQuestion, setEditQuestion] = useState("");
  const [editOptionsText, setEditOptionsText] = useState("");
  const [editCorrectAnswer, setEditCorrectAnswer] = useState("");
  const [editExplanation, setEditExplanation] = useState("");
  const [editDifficulty, setEditDifficulty] = useState<QuizDifficulty>("medium");
  const [savingQuizEdit, setSavingQuizEdit] = useState(false);
  const [confirmDeleteQuizId, setConfirmDeleteQuizId] = useState<string | null>(
    null
  );
  const [savedMistakeCardIds, setSavedMistakeCardIds] = useState<Set<string>>(
    new Set()
  );

  const handleSaveQuizToFlashcard = useCallback(
    async (quiz: QuizItem) => {
      if (savedMistakeCardIds.has(quiz.id)) return;
      const now = new Date();
      const nowMs = now.getTime();
      const empty = createEmptyCard(now);
      await db.transaction("rw", [db.flashcards, db.modules], async () => {
        await db.flashcards.put({
          id: `${activeModule.id}__qmistake_${quiz.id}_${nowMs}`,
          moduleId: activeModule.id,
          nodeId: quiz.nodeId,
          front: quiz.question,
          back: `${quiz.correctAnswer}\n\n${quiz.explanation}`,
          hint: "Pengingat dari soal kuis yang sempat meleset",
          tags: ["dari-kuis-salah"],
          due: empty.due,
          stability: empty.stability,
          difficulty: empty.difficulty,
          scheduled_days: empty.scheduled_days,
          learning_steps: empty.learning_steps,
          reps: empty.reps,
          lapses: empty.lapses,
          state: empty.state,
          createdAt: nowMs,
          updatedAt: nowMs,
        });
        const count = await db.flashcards
          .where("moduleId")
          .equals(activeModule.id)
          .count();
        await db.modules.update(activeModule.id, {
          flashcardCount: count,
          updatedAt: nowMs,
        });
      });
      setSavedMistakeCardIds((prev) => new Set(prev).add(quiz.id));
      useSettingsStore
        .getState()
        .awardXp(5, "Simpan Soal Salah ke Flashcard", 1);
      playCorrect(1);
      await onDataUpdated();
    },
    [activeModule.id, onDataUpdated, savedMistakeCardIds]
  );

  // Setup Bank Soal Manager (collapsible to keep Setup clean & uncluttered)
  const [bankOpen, setBankOpen] = useState(false);
  const [bankSearch, setBankSearch] = useState("");
  const [showAddQuizForm, setShowAddQuizForm] = useState(false);
  const [newQuizNodeId, setNewQuizNodeId] = useState("");
  const [newQuizDifficulty, setNewQuizDifficulty] =
    useState<QuizDifficulty>("medium");
  const [newQuizQuestion, setNewQuizQuestion] = useState("");
  const [newQuizOptionsText, setNewQuizOptionsText] = useState("");
  const [newQuizCorrectAnswer, setNewQuizCorrectAnswer] = useState("");
  const [newQuizExplanation, setNewQuizExplanation] = useState("");
  const [savingNewQuiz, setSavingNewQuiz] = useState(false);

  const moduleId = activeModule.id;

  const spawnXpFloater = useCallback((amount: number, label?: string) => {
    const id = ++floaterSeqRef.current;
    setXpFloaters((prev) => [...prev.slice(-3), { id, amount, label }]);
    window.setTimeout(() => {
      setXpFloaters((prev) => prev.filter((item) => item.id !== id));
    }, 1050);
  }, []);

  // Load nodes & quizzes only when moduleId changes (never reset active session on onDataUpdated!)
  useEffect(() => {
    let active = true;
    Promise.all([
      db.nodes.where("moduleId").equals(moduleId).toArray(),
      db.quizzes.where("moduleId").equals(moduleId).toArray(),
    ])
      .then(([modNodes, modQuizzes]) => {
        if (!active) return;
        setNodes(modNodes);
        setAllQuizzes(modQuizzes);
        setPhase("setup");
        setDeck([]);
        setCurrentIndex(0);
        setAnswers([]);
        setGenError(null);
        setGenSuccessMsg(null);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [moduleId]);

  // Fetch compact AI status
  useEffect(() => {
    let active = true;
    fetch("/api/ai/status", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<QuizAiStatus>) : null))
      .then((data) => {
        if (active && data) setAiStatus(data);
      })
      .catch(() => {
        if (active) {
          setAiStatus({
            connected: false,
            modeLabel: "Smart Engine Lokal",
            activeProvider: "smart-offline",
            quotaRemaining: 10,
            quotaLimit: 10,
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const nodeMap = useMemo(
    () => new Map<string, ConceptNode>(nodes.map((n) => [n.id, n])),
    [nodes]
  );

  const eligibleSavedQuizzes = useMemo(
    () =>
      filterSavedQuizzesForConfig(
        allQuizzes,
        nodes,
        session.quizFocus,
        session.quizDifficulty,
        cognitive.bktThreshold,
        extraction.quizFormat
      ),
    [
      allQuizzes,
      nodes,
      session.quizFocus,
      session.quizDifficulty,
      cognitive.bktThreshold,
      extraction.quizFormat,
    ]
  );

  const timedOutQuestionKeyRef = useRef<string>("");
  const answeredQuestionKeyRef = useRef<string>("");

  const startRoundWithQuizzes = useCallback(
    (
      sourceQuizzes: QuizItem[],
      sourceNodes: ConceptNode[],
      options?: { bossMode?: boolean; blitzMode?: boolean; revengeMode?: boolean }
    ) => {
      const bossMode = Boolean(options?.bossMode);
      const blitzMode = Boolean(options?.blitzMode);
      const revengeMode = Boolean(options?.revengeMode);
      const ordered = buildOrderedQuizzes(
        sourceQuizzes,
        sourceNodes,
        session.quizOrder
      );
      setDeck(ordered);
      setCurrentIndex(0);
      setAnswers([]);
      setPhase("active");
      setIsBossSession(bossMode);
      setIsBlitzSession(blitzMode);
      setIsRevengeSession(revengeMode);
      setBlitzSecondsLeft(60);
      setBlitzScore(0);
      blitzScoreRef.current = 0;
      setBlitzNewBest(false);
      setRevengeClearedCount(0);
      setSessionXpEarned(0);
      setBossMaxHp(ordered.length * 100);
      setBossHp(ordered.length * 100);
      setBossHitKey(0);
      setBossHitFlash(false);
      setBossDamageFloater(null);
      bossEnragedNotifiedRef.current = false;
      setCombo(0);
      setMaxCombo(0);
      scoreTrackerRef.current = { correct: 0, total: 0 };
      setSelectedOption(null);
      setEssayInput("");
      setEssayRevealed(false);
      setInstantFeedback(null);
      setFireNotice(null);
      timedOutQuestionKeyRef.current = "";
      answeredQuestionKeyRef.current = "";
      setSecondsLeft(session.questionTimerSeconds);
      questionStartRef.current = new Date().getTime();
      if (bossMode) {
        void useCompanionStore.getState().triggerReaction(
          "boss_start",
          { moduleTitle: activeModule.title },
          { force: true }
        );
      }
    },
    [activeModule.title, session.quizOrder, session.questionTimerSeconds]
  );

  const startRoundWithQuizzesRef = useRef(startRoundWithQuizzes);
  useEffect(() => {
    startRoundWithQuizzesRef.current = startRoundWithQuizzes;
  }, [startRoundWithQuizzes]);

  const appliedLaunchKeyRef = useRef<string>("");
  const submittingOutcomeRef = useRef<boolean>(false);
  const blitzFinishedRef = useRef<boolean>(false);

  // Sync external initialPracticeMode request ONLY on real mode/module change (never aborts active round on settings tweak)
  useEffect(() => {
    if (!initialPracticeMode) return;
    const launchKey = `${moduleId}__${initialPracticeMode}`;
    if (appliedLaunchKeyRef.current === launchKey) return;
    appliedLaunchKeyRef.current = launchKey;

    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      if (initialPracticeMode === "revenge") {
        const allWrong = await db.quizzes
          .where("misconceptionCount")
          .above(0)
          .toArray();
        const modWrong = allWrong.filter((q) => q.moduleId === moduleId);
        const targetPool = modWrong.length > 0 ? modWrong : allWrong;
        if (targetPool.length > 0 && active) {
          const allModNodes = await db.nodes.toArray();
          setNodes(allModNodes);
          startRoundWithQuizzesRef.current(targetPool, allModNodes, {
            revengeMode: true,
          });
          return;
        }
      }
      if (initialPracticeMode === "boss" || initialPracticeMode === "blitz") {
        setPracticeMode(initialPracticeMode);
      } else {
        setPracticeMode("standard");
      }
      setPhase("setup");
    });
    return () => {
      active = false;
    };
  }, [initialPracticeMode, moduleId]);

  // Global 60-second Blitz Speedrun timer (pure state updater)
  useEffect(() => {
    if (phase !== "active" || !isBlitzSession) return;
    blitzFinishedRef.current = false;
    const id = window.setInterval(() => {
      setBlitzSecondsLeft((prev) => {
        if (prev <= 1) return 0;
        if (prev <= 6) {
          playTimerTick();
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, isBlitzSession]);

  // Handle Blitz 60s completion once cleanly outside state updater
  useEffect(() => {
    if (
      phase !== "active" ||
      !isBlitzSession ||
      blitzSecondsLeft > 0 ||
      blitzFinishedRef.current
    ) {
      return;
    }
    blitzFinishedRef.current = true;
    const store = useSettingsStore.getState();
    const finalScore = blitzScoreRef.current;
    const pbRes = store.recordBlitzScore(moduleId, finalScore);
    if (blitzXpAllowed) {
      const finishXp = pbRes.isNewBest ? 35 : 20;
      store.awardXp(
        finishXp,
        pbRes.isNewBest ? "Rekor Pribadi Blitz 60s!" : "Selesai Blitz 60s"
      );
    }
    if (pbRes.isNewBest && finalScore > 0) {
      store.unlockBadge("blitz-champion");
      playLevelUp();
      triggerMinimalConfetti();
    }
    const t = window.setTimeout(() => {
      setBlitzNewBest(pbRes.isNewBest);
      setBlitzBestAfterRun(pbRes.bestScore);
      if (blitzXpAllowed) {
        setSessionXpEarned((x) => x + (pbRes.isNewBest ? 35 : 20));
      }
      setPhase("finished");
      setInstantFeedback(null);
    }, 0);
    return () => window.clearTimeout(t);
  }, [phase, isBlitzSession, blitzSecondsLeft, moduleId, blitzXpAllowed]);

  const currentQuiz = phase === "active" ? deck[currentIndex] ?? null : null;
  const currentNode = currentQuiz ? nodeMap.get(currentQuiz.nodeId) ?? null : null;
  const isChoiceType =
    currentQuiz !== null &&
    (currentQuiz.format === "pilihan_ganda" ||
      currentQuiz.format === "benar_salah") &&
    Array.isArray(currentQuiz.options) &&
    currentQuiz.options.length > 0;

  const advanceOrFinish = useCallback(
    (nextIndex: number) => {
      if (nextIndex >= deck.length) {
        setPhase("finished");
        setInstantFeedback(null);
        const { correct, total } = scoreTrackerRef.current;
        const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
        const store = useSettingsStore.getState();
        if (isBossSession) {
          if (pct >= 60) {
            store.unlockBadge("first-boss");
            store.awardXp(pct >= 90 ? 60 : 40, "Boss Fight Menang!");
            useCompanionStore.getState().awardBondXp(20, "boss");
            playLevelUp();
            triggerMinimalConfetti();
            void useCompanionStore.getState().triggerReaction(
              "boss_win",
              { scorePct: pct, moduleTitle: activeModule.title },
              { force: true }
            );
          } else {
            store.awardXp(20, "Selesai Tantangan Boss");
            useCompanionStore.getState().awardBondXp(10, "boss");
          }
        } else if (isRevengeSession) {
          store.awardXp(20, "Klinik Salah Tuntas");
          useCompanionStore.getState().awardBondXp(10, "quiz");
          void useCompanionStore.getState().triggerReaction(
            "revenge_clear",
            { scorePct: pct, moduleTitle: activeModule.title },
            { force: true }
          );
        } else {
          store.awardXp(20, "Selesai Sesi Kuis");
          useCompanionStore.getState().awardBondXp(10, "quiz");
          if (pct >= 80) {
            triggerMinimalConfetti();
          }
        }
      } else {
        setCurrentIndex(nextIndex);
        setSelectedOption(null);
        setEssayInput("");
        setEssayRevealed(false);
        setInstantFeedback(null);
        setSecondsLeft(session.questionTimerSeconds);
        questionStartRef.current = new Date().getTime();
      }
    },
    [activeModule.title, deck.length, isBossSession, isRevengeSession, session.questionTimerSeconds]
  );

  const persistQuizOutcome = useCallback(
    async (
      quiz: QuizItem,
      userAnswer: string,
      isCorrect: boolean,
      timedOut: boolean,
      rubricGrade?: OfflineEssayRubricResult
    ) => {
      if (submittingOutcomeRef.current) return;
      submittingOutcomeRef.current = true;
      try {
      const targetModuleId = quiz.moduleId || moduleId;
      const nowMs = new Date().getTime();
      const durationMs = Math.max(
        0,
        nowMs - (questionStartRef.current || nowMs)
      );

      // 1. Update quiz attempt & misconception stats (Revenge Mode clears misconception on correct!)
      await db.quizzes.update(quiz.id, {
        attempts: (quiz.attempts ?? 0) + 1,
        correctCount: (quiz.correctCount ?? 0) + (isCorrect ? 1 : 0),
        misconceptionCount:
          isRevengeSession && isCorrect
            ? 0
            : (quiz.misconceptionCount ?? 0) + (isCorrect ? 0 : 1),
        lastMisconception: isCorrect ? quiz.lastMisconception : userAnswer,
        updatedAt: nowMs,
      });

      // 2. Update BKT Mastery & FIRe on ConceptNode (scoped to quiz's true moduleId)
      const latestNode = await db.nodes.get(quiz.nodeId);
      let bktBefore = latestNode?.masteryScore ?? 0;
      let bktAfter = bktBefore;
      let fireCreditApplied = 0;

      if (latestNode) {
        bktBefore = latestNode.masteryScore;
        bktAfter = updateBktMastery(bktBefore, isCorrect, {
          confidence: isCorrect ? "ragu" : "yakin",
        });

        const nextHasMisconception =
          !isCorrect && cognitive.misconceptionLoop
            ? true
            : isCorrect && bktAfter >= cognitive.bktThreshold
              ? false
              : latestNode.hasMisconception;

        await db.nodes.update(latestNode.id, {
          masteryScore: bktAfter,
          hasMisconception: nextHasMisconception,
          misconceptionCount:
            (latestNode.misconceptionCount ?? 0) + (isCorrect ? 0 : 1),
          lastReviewedAt: nowMs,
          updatedAt: nowMs,
        });

        if (isCorrect && bktAfter > bktBefore) {
          const fireRes = await propagateFireCredit({
            moduleId: targetModuleId,
            completedNodeId: latestNode.id,
            baseDelta: bktAfter - bktBefore,
            fireEnabled: cognitive.fireEnabled,
            fireCreditWeightPercent: cognitive.fireCreditWeight,
            bktThreshold: cognitive.bktThreshold,
            masteryGating: cognitive.masteryGating,
          });
          fireCreditApplied = fireRes.totalCredit;
          if (fireRes.applied) {
            setFireNotice(
              `FIRe +${Math.round(fireRes.totalCredit * 100)}% mengalir ke ${fireRes.affectedNodes.length} prasyarat`
            );
          } else {
            await syncModuleMasteryGating(targetModuleId, {
              masteryGating: cognitive.masteryGating,
              bktThreshold: cognitive.bktThreshold,
            });
          }
        } else {
          await syncModuleMasteryGating(targetModuleId, {
            masteryGating: cognitive.masteryGating,
            bktThreshold: cognitive.bktThreshold,
          });
        }
      }

      // 3. Log study interaction under the question's actual moduleId
      await db.studyLogs.put({
        id: `log_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
        moduleId: targetModuleId,
        nodeId: quiz.nodeId,
        itemId: quiz.id,
        mode: "quiz",
        isCorrect,
        bktBefore,
        bktAfter,
        fireCreditApplied,
        durationMs,
        notes: timedOut ? "Waktu habis" : quiz.format,
        createdAt: nowMs,
      });

      const record: QuizAnswerRecord = {
        quiz,
        userAnswer,
        isCorrect,
        timedOut,
        durationMs,
        rubricGrade,
      };
      setAnswers((prev) => [...prev, record]);
      scoreTrackerRef.current = {
        correct: scoreTrackerRef.current.correct + (isCorrect ? 1 : 0),
        total: scoreTrackerRef.current.total + 1,
      };

      const settingsState = useSettingsStore.getState();
      settingsState.recordQuestProgress("quiz");

      if (isCorrect) {
        const nextCombo = combo + 1;
        setCombo(nextCombo);
        setMaxCombo((prev) => Math.max(prev, nextCombo));
        const mult = getComboMultiplier(nextCombo);
        playCorrect(nextCombo);
        void useCompanionStore
          .getState()
          .triggerReaction(
            nextCombo >= 3 ? "quiz_combo" : "quiz_correct",
            { combo: nextCombo, moduleTitle: activeModule.title }
          );
        const baseXp = isRevengeSession ? 15 : 10;
        if (!isBlitzSession || blitzXpAllowed) {
          const xpRes = settingsState.awardXp(
            baseXp,
            isBossSession
              ? "Serangan Boss Tepat"
              : isBlitzSession
                ? "Blitz Tepat!"
                : isRevengeSession
                  ? "Klinik Salah Lunas!"
                  : "Jawaban Kuis Benar",
            mult
          );
          setSessionXpEarned((x) => x + xpRes.awardedAmount);
          spawnXpFloater(
            xpRes.awardedAmount,
            isRevengeSession
              ? "Lunas!"
              : mult > 1
                ? `×${mult}`
                : undefined
          );
        }
        if (isBossSession) {
          const isBossCrit = nextCombo >= 3;
          const damage = isBossCrit ? 120 : 100;
          if (isBossCrit) {
            playCriticalHit();
          }
          setBossHp((hp) => {
            const nextHp = Math.max(0, hp - damage);
            const nextPct = bossMaxHp > 0 ? (nextHp / bossMaxHp) * 100 : 0;
            if (nextHp > 0 && nextPct < 40 && !bossEnragedNotifiedRef.current) {
              bossEnragedNotifiedRef.current = true;
              void useCompanionStore.getState().triggerReaction(
                "boss_critical",
                { moduleTitle: activeModule.title },
                { force: true }
              );
            }
            return nextHp;
          });
          setBossHitKey((k) => k + 1);
          setBossHitFlash(true);
          window.setTimeout(() => setBossHitFlash(false), 420);
          setBossDamageFloater({
            id: Date.now(),
            label: isBossCrit ? `-${damage} CRIT! (×${nextCombo})` : `-${damage} DMG`,
            isCrit: isBossCrit,
          });
          window.setTimeout(() => setBossDamageFloater(null), 1100);
        }
        if (isBlitzSession) {
          const pts = 10 * mult;
          blitzScoreRef.current += pts;
          setBlitzScore(blitzScoreRef.current);
        }
        if (isRevengeSession) {
          setRevengeClearedCount((c) => c + 1);
        }
      } else {
        setCombo(0);
        playWrong();
        void useCompanionStore
          .getState()
          .triggerReaction("quiz_wrong", { moduleTitle: activeModule.title });
      }

      const refreshedNodes = isRevengeSession
        ? await db.nodes.toArray()
        : await db.nodes.where("moduleId").equals(moduleId).toArray();
      setNodes(refreshedNodes);
      await onDataUpdated();

      if (isBlitzSession) {
        // Blitz 60s: ultra-snappy immediate advance, cycling reshuffled deck if needed
        const nextIdx = currentIndex + 1;
        if (nextIdx >= deck.length) {
          setDeck((prev) => buildOrderedQuizzes(prev, refreshedNodes, "interleaved"));
          setCurrentIndex(0);
        } else {
          setCurrentIndex(nextIdx);
        }
        setSelectedOption(null);
        setInstantFeedback(null);
        questionStartRef.current = new Date().getTime();
      } else if (session.feedbackTiming === "instan" || isBossSession || isRevengeSession) {
        setInstantFeedback(record);
      } else {
        advanceOrFinish(currentIndex + 1);
      }
      } finally {
        submittingOutcomeRef.current = false;
      }
    },
    [
      moduleId,
      advanceOrFinish,
      cognitive.bktThreshold,
      cognitive.fireCreditWeight,
      cognitive.fireEnabled,
      cognitive.masteryGating,
      cognitive.misconceptionLoop,
      combo,
      currentIndex,
      deck.length,
      isBlitzSession,
      blitzXpAllowed,
      isBossSession,
      bossMaxHp,
      activeModule.title,
      isRevengeSession,
      onDataUpdated,
      session.feedbackTiming,
      spawnXpFloater,
    ]
  );

  const persistQuizOutcomeRef = useRef(persistQuizOutcome);
  useEffect(() => {
    persistQuizOutcomeRef.current = persistQuizOutcome;
  }, [persistQuizOutcome]);

  // Per-question countdown timer (pure state updater; paused during AI essay grading / rubric self-check)
  useEffect(() => {
    if (
      isBlitzSession ||
      session.questionTimerSeconds <= 0 ||
      !currentQuiz ||
      phase !== "active" ||
      instantFeedback !== null ||
      gradingEssay ||
      essayRevealed
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) return 0;
        if (prev <= 6) {
          playTimerTick();
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    isBlitzSession,
    session.questionTimerSeconds,
    currentQuiz,
    phase,
    instantFeedback,
    gradingEssay,
    essayRevealed,
  ]);

  // Trigger timeout outcome once cleanly outside state updater
  useEffect(() => {
    if (
      isBlitzSession ||
      session.questionTimerSeconds <= 0 ||
      !currentQuiz ||
      phase !== "active" ||
      instantFeedback !== null ||
      gradingEssay ||
      essayRevealed ||
      secondsLeft > 0
    ) {
      return;
    }
    const qKey = `${currentIndex}_${currentQuiz.id}`;
    if (
      timedOutQuestionKeyRef.current === qKey ||
      answeredQuestionKeyRef.current === qKey
    ) {
      return;
    }
    timedOutQuestionKeyRef.current = qKey;
    answeredQuestionKeyRef.current = qKey;
    void persistQuizOutcomeRef.current(
      currentQuiz,
      "(Waktu habis — tidak terjawab)",
      false,
      true
    );
  }, [
    isBlitzSession,
    session.questionTimerSeconds,
    currentQuiz,
    currentIndex,
    phase,
    instantFeedback,
    gradingEssay,
    essayRevealed,
    secondsLeft,
  ]);

  const handleSubmitChoice = useCallback(() => {
    if (!currentQuiz || !selectedOption || instantFeedback) return;
    const isCorrect =
      selectedOption.trim().toLowerCase() ===
      currentQuiz.correctAnswer.trim().toLowerCase();
    void persistQuizOutcome(currentQuiz, selectedOption, isCorrect, false);
  }, [currentQuiz, selectedOption, instantFeedback, persistQuizOutcome]);

  // Keyboard shortcuts: A/B/C/D (or 1-4) to pick option, Enter to submit or continue
  useEffect(() => {
    if (phase !== "active" || !currentQuiz) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (instantFeedback !== null) {
        if (e.key === "Enter") {
          e.preventDefault();
          advanceOrFinish(currentIndex + 1);
        }
        return;
      }

      if (isChoiceType && currentQuiz.options) {
        const keyLower = e.key.toLowerCase();
        const letterIdx = ["a", "b", "c", "d"].indexOf(keyLower);
        const digitIdx = ["1", "2", "3", "4"].indexOf(keyLower);
        const idx = letterIdx !== -1 ? letterIdx : digitIdx;

        if (idx !== -1 && idx < currentQuiz.options.length) {
          e.preventDefault();
          const chosenOpt = currentQuiz.options[idx];
          if (isBlitzSession) {
            const ok =
              chosenOpt.trim().toLowerCase() ===
              currentQuiz.correctAnswer.trim().toLowerCase();
            void persistQuizOutcome(currentQuiz, chosenOpt, ok, false);
          } else {
            setSelectedOption(chosenOpt);
          }
          return;
        }

        if (e.key === "Enter" && selectedOption && !isBlitzSession) {
          e.preventDefault();
          handleSubmitChoice();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    phase,
    currentQuiz,
    instantFeedback,
    isChoiceType,
    isBlitzSession,
    selectedOption,
    currentIndex,
    advanceOrFinish,
    handleSubmitChoice,
    persistQuizOutcome,
  ]);

  const handleAddManualQuiz = async () => {
    const qText = newQuizQuestion.trim();
    const ansText = newQuizCorrectAnswer.trim();
    if (!qText || !ansText || savingNewQuiz) return;

    setSavingNewQuiz(true);
    try {
      const nowMs = Date.now();
      const parsedOptions = newQuizOptionsText
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const isMcq = parsedOptions.length >= 2;
      const finalOptions = isMcq
        ? parsedOptions.some(
            (o) => o.toLowerCase() === ansText.toLowerCase()
          )
          ? parsedOptions
          : [ansText, ...parsedOptions]
        : undefined;

      const created: QuizItem = {
        id: `${moduleId}__manual_quiz_${nowMs}`,
        moduleId,
        nodeId: newQuizNodeId || nodes[0]?.id || `${moduleId}__node-1`,
        format: isMcq ? "pilihan_ganda" : "esai",
        difficulty: newQuizDifficulty,
        question: qText,
        options: finalOptions,
        correctAnswer: ansText,
        explanation:
          newQuizExplanation.trim() ||
          `Kunci jawaban yang tepat adalah: ${ansText}.`,
        attempts: 0,
        correctCount: 0,
        misconceptionCount: 0,
        createdAt: nowMs,
        updatedAt: nowMs,
      };

      await db.transaction("rw", [db.quizzes, db.modules], async () => {
        await db.quizzes.put(created);
        const totalCount = await db.quizzes
          .where("moduleId")
          .equals(moduleId)
          .count();
        await db.modules.update(moduleId, {
          quizCount: totalCount,
          updatedAt: nowMs,
        });
      });

      setAllQuizzes((prev) => [created, ...prev]);
      setNewQuizQuestion("");
      setNewQuizOptionsText("");
      setNewQuizCorrectAnswer("");
      setNewQuizExplanation("");
      setShowAddQuizForm(false);
      playTick();
      await onDataUpdated();
    } finally {
      setSavingNewQuiz(false);
    }
  };

  const beginEditQuiz = (quiz: QuizItem) => {
    setEditingQuizId(quiz.id);
    setEditQuestion(quiz.question);
    setEditOptionsText((quiz.options ?? []).join("\n"));
    setEditCorrectAnswer(quiz.correctAnswer);
    setEditExplanation(quiz.explanation);
    setEditDifficulty(normalizeQuizDifficulty(quiz.difficulty));
    setConfirmDeleteQuizId(null);
  };

  const handleSaveQuizEdit = async (quiz: QuizItem) => {
    if (
      !editQuestion.trim() ||
      !editCorrectAnswer.trim() ||
      savingQuizEdit
    ) {
      return;
    }
    setSavingQuizEdit(true);
    try {
      const nowMs = new Date().getTime();
      const parsedOptions =
        quiz.format === "pilihan_ganda" || quiz.format === "benar_salah"
          ? editOptionsText
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean)
          : undefined;

      const patch: Partial<QuizItem> = {
        question: editQuestion.trim(),
        options:
          parsedOptions && parsedOptions.length > 0 ? parsedOptions : quiz.options,
        correctAnswer: editCorrectAnswer.trim(),
        explanation: editExplanation.trim(),
        difficulty: editDifficulty,
        updatedAt: nowMs,
      };

      await db.quizzes.update(quiz.id, patch);

      const applyPatch = (item: QuizItem): QuizItem =>
        item.id === quiz.id ? { ...item, ...patch } : item;

      setAllQuizzes((prev) => prev.map(applyPatch));
      setDeck((prev) => prev.map(applyPatch));
      setAnswers((prev) =>
        prev.map((rec) =>
          rec.quiz.id === quiz.id ? { ...rec, quiz: applyPatch(rec.quiz) } : rec
        )
      );
      setEditingQuizId(null);
      await onDataUpdated();
    } finally {
      setSavingQuizEdit(false);
    }
  };

  const handleDeleteQuiz = async (quizId: string) => {
    const nowMs = new Date().getTime();
    await db.transaction("rw", [db.quizzes, db.modules], async () => {
      await db.quizzes.delete(quizId);
      const total = await db.quizzes
        .where("moduleId")
        .equals(moduleId)
        .count();
      await db.modules.update(moduleId, {
        quizCount: total,
        updatedAt: nowMs,
      });
    });

    setAllQuizzes((prev) => prev.filter((q) => q.id !== quizId));
    setDeck((prev) => prev.filter((q) => q.id !== quizId));
    setAnswers((prev) => prev.filter((rec) => rec.quiz.id !== quizId));
    setConfirmDeleteQuizId(null);
    if (editingQuizId === quizId) setEditingQuizId(null);
    await onDataUpdated();
  };

  const handleEssayAction = () => {
    if (!currentQuiz || !essayInput.trim()) return;
    if (session.feedbackTiming === "instan") {
      setEssayRevealed(true);
    } else {
      const autoOk = estimateEssayCorrect(essayInput, currentQuiz.correctAnswer);
      void persistQuizOutcome(currentQuiz, essayInput.trim(), autoOk, false);
    }
  };

  // End-of-session node weakness stats
  const nodeWeaknessStats = useMemo(() => {
    const statsByNode = new Map<
      string,
      { node: ConceptNode; total: number; correct: number; wrong: number }
    >();

    for (const ans of answers) {
      const node = nodeMap.get(ans.quiz.nodeId);
      if (!node) continue;
      const entry = statsByNode.get(node.id) ?? {
        node,
        total: 0,
        correct: 0,
        wrong: 0,
      };
      entry.total += 1;
      if (ans.isCorrect) entry.correct += 1;
      else entry.wrong += 1;
      statsByNode.set(node.id, entry);
    }

    return Array.from(statsByNode.values())
      .map((item) => ({
        ...item,
        accuracy: item.total > 0 ? Math.round((item.correct / item.total) * 100) : 0,
        masteryPercent: Math.round(item.node.masteryScore * 100),
      }))
      .sort(
        (a, b) =>
          a.accuracy - b.accuracy || a.masteryPercent - b.masteryPercent
      );
  }, [answers, nodeMap]);

  const wrongRecords = useMemo(
    () => answers.filter((a) => !a.isCorrect),
    [answers]
  );

  const requestGeneratedQuizzes = useCallback(
    async (
      requestedCount: number,
      targetNodesOverride?: ConceptNode[],
      quizFormatOverride?: QuizFormatSetting,
      difficultyOverride?: QuizDifficultySetting,
      focusOverride?: QuizFocusSetting
    ): Promise<{ items: QuizItem[]; engineLabel: string }> => {
      const clampedCount = Math.max(3, Math.min(100, Math.round(requestedCount)));
      const effectiveFormat = quizFormatOverride ?? extraction.quizFormat;
      const effectiveDifficulty = difficultyOverride ?? session.quizDifficulty;
      const effectiveFocus = focusOverride ?? session.quizFocus;
      const sessionWeak = nodeWeaknessStats
        .filter((s) => s.accuracy < 80 || s.wrong > 0)
        .map((s) => s.node);

      const targetNodes =
        targetNodesOverride && targetNodesOverride.length > 0
          ? targetNodesOverride
          : selectTargetNodesForConfig(
              nodes,
              effectiveFocus,
              cognitive.bktThreshold,
              sessionWeak
            );

      // Split large requests (>25) into progressive 25-question client waves so 50–100 soal NEVER times out
      const waveSizes: number[] = [];
      let rem = clampedCount;
      while (rem > 0) {
        waveSizes.push(Math.min(25, rem));
        rem -= Math.min(25, rem);
      }

      const collectedItems: QuizItem[] = [];
      const avoidQuestions = allQuizzes.map((q) => q.question).slice(-80);
      let latestEngineLabel = aiStatus?.modeLabel ?? "Smart Engine Lokal";
      let latestMeta: GeneratedQuizApiResponse["meta"] | undefined;
      const nowBase = Date.now();

      for (let wIdx = 0; wIdx < waveSizes.length; wIdx++) {
        const waveCount = waveSizes[wIdx];
        if (waveSizes.length > 1) {
          setGeneratingLabel(
            `Menghasilkan gelombang ${wIdx + 1}/${waveSizes.length} (${collectedItems.length}/${clampedCount} soal)...`
          );
        }

        const res = await fetch("/api/ai/quiz-gen", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            moduleTitle: activeModule.title.slice(0, 200),
            moduleText: (activeModule.summary || "").slice(0, 11000),
            count: waveCount,
            difficulty: effectiveDifficulty,
            subjectDomain: activeModule.subjectDomain ?? "auto",
            subjectInstruction: getSubjectPromptInstruction(
              activeModule.subjectDomain ?? "auto",
              "quiz"
            ),
            language: extraction.language,
            quizFormat: effectiveFormat,
            focusNodes: targetNodes.map((n) => ({
              id: n.id,
              title: n.title,
              microLesson: n.microLesson || n.summary,
              workedExample: n.workedExample,
              masteryScore: n.masteryScore,
              misconceptionCount: n.misconceptionCount ?? 0,
            })),
            existingQuestions: avoidQuestions.slice(-120),
            settings: {
              language: extraction.language,
              quizFormat: effectiveFormat,
              depth: extraction.depth,
              tutorStyle: extraction.tutorStyle,
            },
          }),
        });

        const data = (await res.json()) as GeneratedQuizApiResponse;
        if (!res.ok || !data.quizzes || data.quizzes.length === 0) {
          if (collectedItems.length > 0) break;
          throw new Error(
            data.error ?? "Soal baru belum dapat dibuat saat ini. Silakan coba lagi."
          );
        }

        if (data.meta) {
          latestMeta = data.meta;
          latestEngineLabel = data.meta.engineLabel ?? latestEngineLabel;
        }

        for (let idx = 0; idx < data.quizzes.length; idx++) {
          const q = data.quizzes[idx];
          const seq = collectedItems.length + 1;
          avoidQuestions.push(q.question);
          collectedItems.push({
            id: `${moduleId}__aiq_${nowBase}_${wIdx}_${seq}`,
            moduleId,
            nodeId: q.nodeId,
            format: q.type,
            difficulty: normalizeQuizDifficulty(
              q.difficulty ??
                (effectiveDifficulty === "adaptive"
                  ? "medium"
                  : effectiveDifficulty)
            ),
            question: q.question,
            options: q.options.length > 0 ? q.options : undefined,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            attempts: 0,
            correctCount: 0,
            misconceptionCount: 0,
            createdAt: nowBase + seq,
            updatedAt: nowBase + seq,
          });
        }
      }

      if (collectedItems.length === 0) {
        throw new Error(
          "Soal baru belum dapat dibuat saat ini. Silakan coba lagi."
        );
      }

      await db.transaction("rw", [db.quizzes, db.modules], async () => {
        await db.quizzes.bulkPut(collectedItems);
        const totalQuizzes = await db.quizzes
          .where("moduleId")
          .equals(moduleId)
          .count();
        await db.modules.update(moduleId, {
          quizCount: totalQuizzes,
          updatedAt: nowBase,
        });
      });

      const updatedQuizzes = [...allQuizzes, ...collectedItems];
      setAllQuizzes(updatedQuizzes);

      if (latestMeta) {
        setAiStatus((prev) => ({
          connected:
            latestMeta?.engineUsed !== "smart-offline" &&
            (prev?.connected ?? true),
          modeLabel:
            latestMeta?.engineLabel ?? prev?.modeLabel ?? "Smart Engine Lokal",
          activeProvider:
            latestMeta?.engineUsed ?? prev?.activeProvider ?? "smart-offline",
          quotaRemaining:
            typeof latestMeta?.quotaRemaining === "number"
              ? latestMeta.quotaRemaining
              : prev?.quotaRemaining ?? 10,
          quotaLimit:
            typeof latestMeta?.quotaLimit === "number"
              ? latestMeta.quotaLimit
              : prev?.quotaLimit ?? 10,
        }));
      }

      await onDataUpdated();

      return {
        items: collectedItems.slice(0, clampedCount),
        engineLabel: latestEngineLabel,
      };
    },
    [
      activeModule.subjectDomain,
      activeModule.summary,
      activeModule.title,
      aiStatus?.modeLabel,
      allQuizzes,
      cognitive.bktThreshold,
      extraction.depth,
      extraction.language,
      extraction.quizFormat,
      extraction.tutorStyle,
      moduleId,
      nodeWeaknessStats,
      nodes,
      onDataUpdated,
      session.quizDifficulty,
      session.quizFocus,
    ]
  );

  // Action 1: "Mulai Kuis" — use saved quizzes matching filter & auto top-up shortage via AI if needed
  const handleStartConfiguredQuiz = async () => {
    if (generating || nodes.length === 0) return;
    setGenError(null);
    setGenSuccessMsg(null);

    const targetCount = Math.max(3, Math.min(100, session.quizQuestionCount));

    // If bank already has enough filtered questions, start immediately!
    if (eligibleSavedQuizzes.length >= targetCount) {
      const picked = buildOrderedQuizzes(
        eligibleSavedQuizzes,
        nodes,
        session.quizOrder
      ).slice(0, targetCount);
      startRoundWithQuizzes(picked, nodes);
      return;
    }

    // Otherwise, auto top-up the missing questions cleanly via /api/ai/quiz-gen
    const shortage = targetCount - eligibleSavedQuizzes.length;
    setGenerating(true);
    setGeneratingLabel(
      `Melengkapi ${shortage} soal tambahan (${aiStatus?.modeLabel ?? "AI Otomatis"})...`
    );

    try {
      const { items, engineLabel } = await requestGeneratedQuizzes(
        Math.max(3, shortage)
      );
      const combined = [...eligibleSavedQuizzes, ...items].slice(0, targetCount);
      setGenSuccessMsg(
        `Bank soal dilengkapi dengan ${items.length} soal baru melalui ${engineLabel}.`
      );
      startRoundWithQuizzes(combined, nodes);
    } catch (err) {
      // Fallback: if generation fails unexpectedly but we still have saved quizzes, let user play saved pool
      if (eligibleSavedQuizzes.length > 0) {
        startRoundWithQuizzes(eligibleSavedQuizzes, nodes);
      } else if (allQuizzes.length > 0) {
        startRoundWithQuizzes(allQuizzes.slice(0, targetCount), nodes);
      } else {
        setGenError(
          err instanceof Error
            ? err.message
            : "Gagal melengkapi soal tambahan."
        );
      }
    } finally {
      setGenerating(false);
      setGeneratingLabel("");
    }
  };

  // Action 2: "Generate Soal Baru (AI)" — directly generate fresh batch matching exact active config
  const handleGenerateFreshQuiz = async () => {
    if (generating || nodes.length === 0) return;
    setGenError(null);
    setGenSuccessMsg(null);

    const targetCount = Math.max(3, Math.min(100, session.quizQuestionCount));
    setGenerating(true);
    setGeneratingLabel(
      `Menghasilkan ${targetCount} soal baru (${aiStatus?.modeLabel ?? "AI Otomatis"})...`
    );

    try {
      const { items, engineLabel } = await requestGeneratedQuizzes(targetCount);
      setGenSuccessMsg(
        `${items.length} soal baru dibuat menggunakan ${engineLabel} & disimpan ke AlbetLearnDB.`
      );
      startRoundWithQuizzes(items, nodes);
    } catch (err) {
      setGenError(
        err instanceof Error
          ? err.message
          : "Gagal menghasilkan soal baru saat ini."
      );
    } finally {
      setGenerating(false);
      setGeneratingLabel("");
    }
  };

  const handleStartEssayCaseMode = async () => {
    if (generating || nodes.length === 0) return;
    setGenError(null);
    setGenSuccessMsg(null);
    setEssayGradeError(null);

    const savedEssays = allQuizzes.filter(
      (q) => q.format === "esai" || q.format === "studi_kasus"
    );

    if (savedEssays.length >= essayCaseCount) {
      const picked = buildOrderedQuizzes(
        savedEssays,
        nodes,
        session.quizOrder
      ).slice(0, essayCaseCount);
      startRoundWithQuizzes(picked, nodes);
      return;
    }

    const shortage = Math.max(3, essayCaseCount - savedEssays.length);
    setGenerating(true);
    setGeneratingLabel(
      `Menyiapkan ${essayCaseCount} soal Uraian & Studi Kasus...`
    );

    try {
      const { items, engineLabel } = await requestGeneratedQuizzes(
        shortage,
        undefined,
        "esai"
      );
      const combined = [...savedEssays, ...items].slice(0, essayCaseCount);
      setGenSuccessMsg(
        `Sesi Esai & Studi Kasus (${combined.length} soal) siap dinilai dengan Rubrik AI (${engineLabel}).`
      );
      startRoundWithQuizzes(combined, nodes);
    } catch (err) {
      if (savedEssays.length > 0) {
        startRoundWithQuizzes(savedEssays.slice(0, essayCaseCount), nodes);
      } else {
        setGenError(
          err instanceof Error
            ? err.message
            : "Gagal menyiapkan soal Esai & Studi Kasus."
        );
      }
    } finally {
      setGenerating(false);
      setGeneratingLabel("");
    }
  };

  const handleGradeEssayWithAI = async () => {
    if (!currentQuiz || essayInput.trim().length < 5 || gradingEssay) return;
    setGradingEssay(true);
    setEssayGradeError(null);

    try {
      const res = await fetch("/api/ai/essay-grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topicTitle: currentNode?.title ?? activeModule.title,
          question: currentQuiz.question,
          expectedAnswer: currentQuiz.correctAnswer,
          explanation: currentQuiz.explanation,
          userAnswer: essayInput.trim(),
          language: extraction.language,
        }),
      });

      const data = (await res.json()) as {
        grade?: OfflineEssayRubricResult;
        error?: string;
      };

      if (!res.ok || !data.grade) {
        throw new Error(
          data.error || "Penilaian rubrik AI gagal diproses."
        );
      }

      await persistQuizOutcome(
        currentQuiz,
        essayInput.trim(),
        data.grade.passed,
        false,
        data.grade
      );
    } catch (err) {
      setEssayGradeError(
        err instanceof Error
          ? err.message
          : "Gagal menilai jawaban dengan Rubrik AI."
      );
    } finally {
      setGradingEssay(false);
    }
  };

  const handleStartBossFight = async () => {
    if (generating || nodes.length === 0) return;
    setGenError(null);
    setGenSuccessMsg(null);
    playTick();

    const targetCount = bossQuestionCount;
    const weakNodes = selectTargetNodesForConfig(
      nodes,
      "weak",
      cognitive.bktThreshold
    );
    const weakIds = new Set(weakNodes.map((n) => n.id));

    // Prioritize choice/interactive quizzes from weakest nodes, then remaining module quizzes
    const choicePool = allQuizzes.filter(
      (q) =>
        (q.format === "pilihan_ganda" || q.format === "benar_salah") &&
        Array.isArray(q.options) &&
        q.options.length > 0
    );
    const basePool = choicePool.length > 0 ? choicePool : allQuizzes;
    const weakQuizzes = basePool.filter((q) => weakIds.has(q.nodeId));
    const otherQuizzes = basePool.filter((q) => !weakIds.has(q.nodeId));
    const prioritized = [...weakQuizzes, ...otherQuizzes];

    if (prioritized.length >= targetCount) {
      startRoundWithQuizzes(prioritized.slice(0, targetCount), nodes, {
        bossMode: true,
      });
      return;
    }

    // Top-up missing questions from weakest nodes via AI (with fast 6s timeout) or instant local fallback
    const shortage = Math.max(3, targetCount - prioritized.length);
    setGenerating(true);
    setGeneratingLabel(
      `Menyiapkan arena Boss Fight (${targetCount} soal dari node terlemah)...`
    );

    try {
      const { items } = await Promise.race([
        requestGeneratedQuizzes(
          shortage,
          weakNodes.length > 0 ? weakNodes : nodes,
          "pilihan_ganda"
        ),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error("BOSS_TOPUP_TIMEOUT")), 6000)
        ),
      ]);
      const combined = [...prioritized, ...items].slice(0, targetCount);
      startRoundWithQuizzes(combined, nodes, { bossMode: true });
    } catch {
      const targetWeak = weakNodes.length > 0 ? weakNodes : nodes;
      const localFill = generateOfflineQuizBatch({
        weakNodes: targetWeak.map((n) => ({
          id: n.id,
          title: n.title,
          microLesson: n.microLesson || n.summary,
          workedExample: n.workedExample,
          masteryScore: n.masteryScore,
          misconceptionCount: n.misconceptionCount ?? 0,
        })),
        count: shortage,
        difficulty: "medium",
        existingQuestions: prioritized.map((q) => q.question),
        language: extraction.language,
        quizFormat: "pilihan_ganda",
        subjectDomain: (activeModule.subjectDomain ?? "auto") as SubjectDomainHint,
      });
      const now = new Date().getTime();
      const mappedFill: QuizItem[] = localFill.map((q, idx) => ({
        id: `${moduleId}__boss_local_${now}_${idx + 1}`,
        moduleId,
        nodeId: q.nodeId,
        format: q.type,
        difficulty: normalizeQuizDifficulty(q.difficulty ?? "medium"),
        question: q.question,
        options: q.options.length > 0 ? q.options : undefined,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        attempts: 0,
        correctCount: 0,
        misconceptionCount: 0,
        createdAt: now + idx,
        updatedAt: now + idx,
      }));
      const combined = [...prioritized, ...mappedFill].slice(0, targetCount);
      if (combined.length > 0) {
        startRoundWithQuizzes(combined, nodes, { bossMode: true });
      } else {
        setGenError("Belum ada soal yang tersedia untuk Boss Fight.");
      }
    } finally {
      setGenerating(false);
      setGeneratingLabel("");
    }
  };

  const handleStartBlitz = () => {
    if (nodes.length === 0) return;
    setGenError(null);
    setGenSuccessMsg(null);
    playTick();

    // Anti-farming: cap full XP Blitz runs at 3/day while still allowing PB attempts
    const allowance = useSettingsStore.getState().consumeBlitzXpAllowance();
    setBlitzXpAllowed(allowance.xpAllowed);

    // Prioritize least-correct questions first so Blitz tests real recall rather than memorized items
    const choicePool = allQuizzes
      .filter(
        (q) =>
          (q.format === "pilihan_ganda" || q.format === "benar_salah") &&
          Array.isArray(q.options) &&
          q.options.length > 0
      )
      .sort((a, b) => (a.correctCount ?? 0) - (b.correctCount ?? 0));

    let pool = choicePool;
    if (pool.length < 6) {
      const localFill = generateOfflineQuizBatch({
        weakNodes: nodes.map((n) => ({
          id: n.id,
          title: n.title,
          microLesson: n.microLesson || n.summary,
          workedExample: n.workedExample,
          masteryScore: n.masteryScore,
          misconceptionCount: n.misconceptionCount ?? 0,
        })),
        count: Math.max(6, 10 - pool.length),
        difficulty: "medium",
        existingQuestions: pool.map((q) => q.question),
        language: extraction.language,
        quizFormat: "pilihan_ganda",
        subjectDomain: (activeModule.subjectDomain ?? "auto") as SubjectDomainHint,
      });
      const now = new Date().getTime();
      const mapped: QuizItem[] = localFill.map((q, idx) => ({
        id: `${moduleId}__blitz_${now}_${idx + 1}`,
        moduleId,
        nodeId: q.nodeId,
        format: q.type,
        difficulty: normalizeQuizDifficulty(q.difficulty ?? "medium"),
        question: q.question,
        options: q.options.length > 0 ? q.options : undefined,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        attempts: 0,
        correctCount: 0,
        misconceptionCount: 0,
        createdAt: now + idx,
        updatedAt: now + idx,
      }));
      pool = [...choicePool, ...mapped];
    }

    startRoundWithQuizzes(pool, nodes, { blitzMode: true });
  };

  const handleRetryWrong = () => {
    if (wrongRecords.length === 0) return;
    setGenError(null);
    setGenSuccessMsg(null);
    startRoundWithQuizzes(
      wrongRecords.map((r) => r.quiz),
      nodes,
      { bossMode: false }
    );
  };

  const handleCountInputChange = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(3, Math.min(100, Math.round(parsed)));
    updateSession({ quizQuestionCount: clamped });
  };

  // Autonomous AI Agent Autopilot hook: allows Makima Agent to directly configure & launch ANY quiz (3–100 soal + type + difficulty)
  const autopilotLaunchRef = useRef<
    (detail: {
      count?: number;
      quizFormat?: QuizFormatSetting;
      difficulty?: QuizDifficultySetting;
      focus?: QuizFocusSetting;
      mode?: "standard" | "boss" | "blitz" | "revenge";
      freshGenerate?: boolean;
    }) => Promise<void>
  >(async () => {});

  useEffect(() => {
    autopilotLaunchRef.current = async (detail) => {
      if (generating || nodes.length === 0) return;
      const nextCount =
        typeof detail.count === "number"
          ? Math.max(3, Math.min(100, Math.round(detail.count)))
          : Math.max(3, Math.min(100, session.quizQuestionCount));
      const nextFormat: QuizFormatSetting =
        detail.quizFormat ?? extraction.quizFormat;
      const nextDiff: QuizDifficultySetting =
        detail.difficulty ?? session.quizDifficulty;
      const nextFocus: QuizFocusSetting = detail.focus ?? session.quizFocus;

      updateSession({
        quizQuestionCount: nextCount,
        quizDifficulty: nextDiff,
        quizFocus: nextFocus,
      });
      updateExtraction({ quizFormat: nextFormat });

      if (detail.mode === "boss") {
        setPracticeMode("boss");
        await handleStartBossFight();
        return;
      }
      if (detail.mode === "blitz") {
        setPracticeMode("blitz");
        handleStartBlitz();
        return;
      }

      setPracticeMode("standard");
      setGenError(null);
      setGenSuccessMsg(null);

      const pool = filterSavedQuizzesForConfig(
        allQuizzes,
        nodes,
        nextFocus,
        nextDiff,
        cognitive.bktThreshold,
        nextFormat
      );

      if (!detail.freshGenerate && pool.length >= nextCount) {
        const picked = buildOrderedQuizzes(pool, nodes, session.quizOrder).slice(
          0,
          nextCount
        );
        startRoundWithQuizzes(picked, nodes);
        return;
      }

      const toGenerate = detail.freshGenerate
        ? nextCount
        : Math.max(3, nextCount - pool.length);
      setGenerating(true);
      setGeneratingLabel(
        `Menyiapkan ${nextCount} soal ${
          QUIZ_TYPE_PILLS.find((p) => p.id === nextFormat)?.label ?? nextFormat
        }...`
      );
      try {
        const { items, engineLabel } = await requestGeneratedQuizzes(
          toGenerate,
          undefined,
          nextFormat,
          nextDiff,
          nextFocus
        );
        const finalDeck = detail.freshGenerate
          ? items.slice(0, nextCount)
          : [...pool, ...items].slice(0, nextCount);
        setGenSuccessMsg(
          `${finalDeck.length} soal siap dikerjakan (${engineLabel}).`
        );
        startRoundWithQuizzes(finalDeck, nodes);
      } catch (err) {
        if (pool.length > 0) {
          startRoundWithQuizzes(pool.slice(0, nextCount), nodes);
        } else {
          setGenError(
            err instanceof Error
              ? err.message
              : "Gagal menyiapkan sesi kuis otomatis."
          );
        }
      } finally {
        setGenerating(false);
        setGeneratingLabel("");
      }
    };
  });

  useEffect(() => {
    const onLaunchQuiz = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          count?: number;
          quizFormat?: QuizFormatSetting;
          difficulty?: QuizDifficultySetting;
          focus?: QuizFocusSetting;
          mode?: "standard" | "boss" | "blitz" | "revenge";
          freshGenerate?: boolean;
          handled?: boolean;
        }>
      ).detail;
      if (!detail) return;
      detail.handled = true;
      void autopilotLaunchRef.current(detail);
    };
    window.addEventListener("albetlearn:launch-quiz", onLaunchQuiz);
    return () =>
      window.removeEventListener("albetlearn:launch-quiz", onLaunchQuiz);
  }, []);

  // Report current active quiz question's concept node up for Tutor Context Chip
  const activeQuizNodeTitle =
    phase === "active" && deck[currentIndex]
      ? nodeMap.get(deck[currentIndex].nodeId)?.title ?? null
      : null;

  useEffect(() => {
    onActiveNodeChange?.(activeQuizNodeTitle);
    return () => onActiveNodeChange?.(null);
  }, [activeQuizNodeTitle, onActiveNodeChange]);

  const moduleAvgMasteryPct = useMemo(() => {
    if (nodes.length === 0) return 0;
    return Math.round(
      (nodes.reduce((sum, n) => sum + n.masteryScore, 0) / nodes.length) * 100
    );
  }, [nodes]);

  const handleLaunchPreset = async (preset: "warmup" | "standard" | "boss") => {
    if (generating || nodes.length === 0) return;
    playTick();
    if (preset === "boss") {
      setPracticeMode("boss");
      await handleStartBossFight();
      return;
    }

    const targetCount = preset === "warmup" ? 5 : 10;
    const targetDifficulty: QuizDifficultySetting = "adaptive";
    updateSession({
      quizQuestionCount: targetCount,
      quizDifficulty: targetDifficulty,
      quizFocus: "all",
    });
    setPracticeMode("standard");
    setGenError(null);
    setGenSuccessMsg(null);

    const pool = filterSavedQuizzesForConfig(
      allQuizzes,
      nodes,
      "all",
      targetDifficulty,
      cognitive.bktThreshold,
      extraction.quizFormat
    );

    if (pool.length >= targetCount) {
      const picked = buildOrderedQuizzes(pool, nodes, session.quizOrder).slice(
        0,
        targetCount
      );
      startRoundWithQuizzes(picked, nodes);
      return;
    }

    const shortage = targetCount - pool.length;
    setGenerating(true);
    setGeneratingLabel(
      `Menyiapkan ${targetCount} soal (${aiStatus?.modeLabel ?? "AI Otomatis"})...`
    );
    try {
      const { items } = await requestGeneratedQuizzes(
        Math.max(3, shortage),
        undefined,
        extraction.quizFormat,
        targetDifficulty,
        "all"
      );
      const combined = [...pool, ...items].slice(0, targetCount);
      startRoundWithQuizzes(combined, nodes);
    } catch {
      if (allQuizzes.length > 0) {
        startRoundWithQuizzes(allQuizzes.slice(0, targetCount), nodes);
      } else {
        setGenError("Belum ada soal tersedia untuk memulai sesi ini.");
      }
    } finally {
      setGenerating(false);
      setGeneratingLabel("");
    }
  };

  const renderManualBankManager = () => {
    const filteredBank = bankSearch.trim()
      ? allQuizzes.filter((q) =>
          `${q.question} ${q.correctAnswer}`
            .toLowerCase()
            .includes(bankSearch.trim().toLowerCase())
        )
      : allQuizzes;

    return (
      <div className="border-t border-[var(--border-subtle)]/70 pt-4">
        <button
          type="button"
          onClick={() => {
            playTick();
            setBankOpen((v) => !v);
          }}
          aria-expanded={bankOpen}
          className="flex w-full items-center justify-between gap-3 rounded-xl bg-[var(--surface-bg)]/70 px-4 py-2.5 text-left transition-colors hover:bg-[var(--surface-elevated)]/60"
        >
          <div className="flex items-center gap-2.5">
            <ListChecks className="h-4 w-4 text-[var(--highlight)]" />
            <div>
              <div className="text-xs font-bold text-[var(--text-primary)]">
                Kelola Bank Soal ({allQuizzes.length} Soal Tersimpan)
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Tambah soal manual, cari, atau hapus soal sebelum mulai
              </div>
            </div>
          </div>
          <span className="rounded-lg bg-[var(--surface-panel)] px-2.5 py-1 font-mono text-[10px] font-bold text-[var(--highlight)]">
            {bankOpen ? "Tutup" : "Buka"}
          </span>
        </button>

        {bankOpen && (
          <div className="mt-3 space-y-3.5 rounded-xl bg-[var(--surface-bg)]/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={bankSearch}
                  onChange={(e) => setBankSearch(e.target.value)}
                  placeholder="Cari pertanyaan atau jawaban..."
                  aria-label="Cari di bank soal"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setShowAddQuizForm((v) => !v);
                  if (!newQuizNodeId && nodes[0]) setNewQuizNodeId(nodes[0].id);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-bold text-[var(--accent-fg)] hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showAddQuizForm ? "Tutup Form" : "Tambah Soal Manual"}</span>
              </button>
            </div>

            {showAddQuizForm && (
              <div className="rounded-xl border border-[var(--highlight)]/40 bg-[var(--surface-panel)] p-4 space-y-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select
                    aria-label="Konsep Soal Baru"
                    value={newQuizNodeId || nodes[0]?.id || ""}
                    onChange={(e) => setNewQuizNodeId(e.target.value)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    {nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        Konsep: {n.title}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Kesulitan Soal Baru"
                    value={newQuizDifficulty}
                    onChange={(e) =>
                      setNewQuizDifficulty(e.target.value as QuizDifficulty)
                    }
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="easy">Mudah</option>
                    <option value="medium">Sedang</option>
                    <option value="hard">Sulit</option>
                  </select>
                </div>

                <textarea
                  rows={2}
                  value={newQuizQuestion}
                  onChange={(e) => setNewQuizQuestion(e.target.value)}
                  placeholder="Tulis pertanyaan (mendukung LaTeX $...$)..."
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
                />

                <textarea
                  rows={3}
                  value={newQuizOptionsText}
                  onChange={(e) => setNewQuizOptionsText(e.target.value)}
                  placeholder="Opsi pilihan ganda (1 baris per opsi; kosongkan jika ingin soal Esai)"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
                />

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newQuizCorrectAnswer}
                    onChange={(e) => setNewQuizCorrectAnswer(e.target.value)}
                    placeholder="Kunci jawaban (persis dengan salah satu opsi jika PG)"
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newQuizExplanation}
                    onChange={(e) => setNewQuizExplanation(e.target.value)}
                    placeholder="Pembahasan singkat (opsional)"
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddQuizForm(false)}
                    className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={
                      savingNewQuiz ||
                      !newQuizQuestion.trim() ||
                      !newQuizCorrectAnswer.trim()
                    }
                    onClick={() => void handleAddManualQuiz()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-40"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Simpan ke Bank Soal</span>
                  </button>
                </div>
              </div>
            )}

            {filteredBank.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-5 text-center text-xs text-[var(--text-secondary)]">
                Tidak ada soal yang cocok.
              </div>
            ) : (
              <div className="max-h-72 divide-y divide-[var(--border-subtle)]/70 overflow-y-auto pr-1">
                {filteredBank.slice(0, 30).map((q, idx) => (
                  <div
                    key={q.id}
                    className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-[var(--text-muted)]">
                          #{idx + 1}
                        </span>
                        <DifficultyBadge difficulty={q.difficulty} />
                        <span className="rounded bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[9px] uppercase text-[var(--text-muted)]">
                          {q.format === "esai" ? "Esai" : "PG"}
                        </span>
                        {(q.misconceptionCount ?? 0) > 0 && (
                          <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-rose-300">
                            Salah {q.misconceptionCount}×
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-[var(--text-primary)] line-clamp-2">
                        <RichContent content={q.question} />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteQuiz(q.id)}
                      aria-label={`Hapus soal ${idx + 1}`}
                      className="shrink-0 rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-muted)] hover:border-[#ef4444] hover:text-[#ef4444]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderQuickConfigPanel = (compact = false) => {
    const shortage = Math.max(
      0,
      session.quizQuestionCount - eligibleSavedQuizzes.length
    );

    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-secondary)]">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>
                {compact
                  ? "Atur Sesi Berikutnya"
                  : "Pengaturan Kuis Cepat"}
              </span>
            </div>
            <h2 className="mt-1 text-base font-bold text-[var(--text-primary)] sm:text-lg">
              {compact
                ? "Ubah Jumlah, Kesulitan, atau Generate Soal Baru"
                : "Sesuaikan Jumlah Soal, Kesulitan & Fokus Topik"}
            </h2>
          </div>

          {aiStatus && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--surface-bg)] px-2.5 py-1 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: aiStatus.connected
                    ? "var(--status-ok)"
                    : "var(--status-warn)",
                }}
              />
              <span>
                {aiStatus.modeLabel} · Sisa {aiStatus.quotaRemaining}/
                {aiStatus.quotaLimit}
              </span>
            </span>
          )}
        </div>

        {/* 0. Pilih Mode Latihan: Kuis | Esai AI | Boss Fight | Blitz 60s */}
        <div
          role="tablist"
          aria-label="Mode Latihan Kuis"
          className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--surface-bg)]/90 p-1 sm:grid-cols-4"
        >
          {(
            [
              {
                id: "standard" as const,
                label: "Kuis Interaktif",
                shortLabel: "Kuis",
              },
              {
                id: "essay_case" as const,
                label: "Esai & Studi Kasus",
                shortLabel: "Esai AI",
              },
              {
                id: "boss" as const,
                label: "Boss Fight",
                shortLabel: "Boss Fight",
              },
              {
                id: "blitz" as const,
                label: "Blitz 60s",
                shortLabel: "Blitz 60s",
              },
            ] as const
          ).map((tab) => {
            const active = practiceMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  playTick();
                  setPracticeMode(tab.id);
                }}
                className={`relative rounded-lg px-2.5 py-2 text-xs font-bold transition-colors ${
                  active
                    ? "text-[var(--accent-fg)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={compact ? "quiz-mode-pill-compact" : "quiz-mode-pill"}
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className={`absolute inset-0 rounded-lg ${
                      tab.id === "boss"
                        ? "bg-gradient-to-r from-[#2563EB] to-[#0EA5E9]"
                        : tab.id === "blitz"
                          ? "bg-gradient-to-r from-[#d97706] to-[#f59e0b]"
                          : "bg-[var(--accent-bg)]"
                    }`}
                  />
                )}
                <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
                  {tab.id === "boss" && <Swords className="h-3.5 w-3.5 shrink-0" />}
                  {tab.id === "blitz" && <Timer className="h-3.5 w-3.5 shrink-0" />}
                  <span className="hidden sm:inline">{tab.label}</span>
                  <span className="sm:hidden">{tab.shortLabel}</span>
                </span>
              </button>
            );
          })}
        </div>

        {practiceMode === "blitz" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#f59e0b]/45 bg-[#f59e0b]/10 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#f59e0b]">
                  <Zap className="h-3.5 w-3.5" />
                  <span>Tantangan Kilat · Speedrun 60 Detik</span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-md border border-[#f59e0b]/40 bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-bold text-[#f59e0b]">
                  <Trophy className="h-3 w-3" />
                  <span>
                    Rekor Pribadi:{" "}
                    {useSettingsStore.getState().gamification.blitzBestScores?.[
                      moduleId
                    ] ?? 0}{" "}
                    pts
                  </span>
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Jawab sebanyak mungkin soal pilihan ganda dalam{" "}
                <strong className="text-[var(--text-primary)]">60 detik</strong>{" "}
                dengan sistem <strong>1-klik langsung lanjut</strong>! Pertahankan
                combo untuk menggandakan skor hingga{" "}
                <strong className="text-[#f59e0b]">×4</strong> dan pecahkan rekor
                pribadi Anda.
              </p>
            </div>

            <button
              type="button"
              data-testid="start-blitz-btn"
              disabled={nodes.length === 0}
              onClick={handleStartBlitz}
              className="game-btn-amber inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-black disabled:opacity-50"
            >
              <Timer className="h-4 w-4" />
              <span>Mulai Tantangan Blitz 60 Detik!</span>
            </button>
          </div>
        ) : practiceMode === "boss" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#38BDF8]/40 bg-[var(--accent-soft)] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--highlight)]">
                  <Swords className="h-3.5 w-3.5" />
                  <span>Boss Fight · Node Terlemah Modul</span>
                </div>
                <span className="rounded-md border border-[#38BDF8]/30 bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-bold text-[#38BDF8]">
                  Rank S / A / B
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Uji ketahanan konsep Anda melawan{" "}
                <strong className="text-[var(--text-primary)]">
                  {bossQuestionCount} soal prioritas terlemah
                </strong>
                . Setiap jawaban tepat mengurangi{" "}
                <strong className="text-[var(--text-primary)]">100 HP Boss</strong>{" "}
                dan membangun combo hingga{" "}
                <strong className="text-[#38BDF8]">×4 XP</strong>.
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-[var(--text-primary)]">
                Skala Tantangan Boss
              </div>
              <div className="grid grid-cols-2 gap-2">
                {([8, 10] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    disabled={generating}
                    onClick={() => {
                      playTick();
                      setBossQuestionCount(cnt);
                    }}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      bossQuestionCount === cnt
                        ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="font-mono text-xs font-bold">
                      {cnt} Soal · {cnt * 100} HP
                    </div>
                    <div
                      className={`mt-0.5 text-[10px] ${
                        bossQuestionCount === cnt
                          ? "text-[var(--accent-fg)]/80"
                          : "text-[var(--text-muted)]"
                      }`}
                    >
                      {cnt === 8
                        ? "Sesi cepat 4–6 menit"
                        : "Tantangan penuh penguasaan"}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {generating && (
              <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-3 text-xs font-semibold text-[var(--text-primary)]">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>{generatingLabel || "Menyiapkan Boss Fight..."}</span>
              </div>
            )}

            {genError && (
              <div className="flex items-start gap-2 rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.1)] p-3 text-xs text-[var(--text-primary)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
                <span>{genError}</span>
              </div>
            )}

            <button
              type="button"
              data-testid="start-boss-fight-btn"
              disabled={generating || nodes.length === 0}
              onClick={() => void handleStartBossFight()}
              className="game-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-black disabled:opacity-50"
            >
              {generating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Swords className="h-4 w-4" />
              )}
              <span>
                Mulai Boss Fight ({bossQuestionCount} Soal · {bossQuestionCount * 100} HP)
              </span>
            </button>
          </div>
        ) : practiceMode === "essay_case" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--highlight)]/40 bg-[var(--accent-soft)] p-3.5 text-xs text-[var(--text-primary)] space-y-1">
              <div className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                Penilaian Rubrik AI 3 Aspek (Skor 0–100)
              </div>
              <p className="text-[var(--text-secondary)]">
                Setiap jawaban uraian &amp; studi kasus dinilai pada{" "}
                <strong className="text-[var(--text-primary)]">
                  Ketepatan Konsep
                </strong>
                ,{" "}
                <strong className="text-[var(--text-primary)]">
                  Kelengkapan Poin
                </strong>
                , dan{" "}
                <strong className="text-[var(--text-primary)]">
                  Contoh/Penerapan
                </strong>{" "}
                disertai feedback perbaikan spesifik.
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-[var(--text-primary)]">
                Jumlah Soal Uraian / Studi Kasus (2–5 Soal)
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {([2, 3, 4, 5] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    disabled={generating}
                    onClick={() => setEssayCaseCount(cnt)}
                    className={`rounded-xl border px-3 py-2 font-mono text-xs font-bold transition-colors ${
                      essayCaseCount === cnt
                        ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    {cnt} Soal
                  </button>
                ))}
              </div>
            </div>

            {generating && (
              <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-3 text-xs font-semibold text-[var(--text-primary)]">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>{generatingLabel || "Menyiapkan soal uraian..."}</span>
              </div>
            )}

            {genError && (
              <div className="flex items-start gap-2 rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.1)] p-3 text-xs text-[var(--text-primary)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
                <span>{genError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={generating || nodes.length === 0}
              onClick={() => void handleStartEssayCaseMode()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-3 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {generating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>
                Mulai Esai &amp; Studi Kasus ({essayCaseCount} Soal · Rubrik AI)
              </span>
            </button>
          </div>
        ) : (
          <>
        {/* 1. Jumlah Soal */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={compact ? "quiz-count-input-post" : "quiz-count-input"}
              className="text-xs font-bold text-[var(--text-primary)]"
            >
              Jumlah Soal
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {QUICK_COUNTS.map((presetCount) => {
                  const active = session.quizQuestionCount === presetCount;
                  return (
                    <button
                      key={presetCount}
                      type="button"
                      disabled={generating}
                      onClick={() =>
                        updateSession({ quizQuestionCount: presetCount })
                      }
                      className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                        active
                          ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {presetCount}
                    </button>
                  );
                })}
              </div>
              <input
                id={compact ? "quiz-count-input-post" : "quiz-count-input"}
                type="number"
                min={3}
                max={100}
                disabled={generating}
                aria-label="Jumlah Soal Kuis"
                value={session.quizQuestionCount}
                onChange={(e) => handleCountInputChange(e.target.value)}
                className="w-16 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-bg)] px-2 py-1 text-center font-mono text-xs font-bold text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
              />
            </div>
          </div>

          <input
            type="range"
            min={3}
            max={100}
            step={1}
            disabled={generating}
            aria-label="Slider Jumlah Soal Kuis"
            value={session.quizQuestionCount}
            onChange={(e) => handleCountInputChange(e.target.value)}
            className="w-full cursor-pointer accent-[var(--accent-bg)]"
          />
          <div className="flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
            <span>3 soal</span>
            <span>Maks 100 soal (otomatis multi-batch jika &gt;15)</span>
          </div>
        </div>

        {/* 1b. Tipe Soal */}
        <div className="space-y-2" data-testid="quiz-type-selector">
          <div className="text-xs font-bold text-[var(--text-primary)]">
            Tipe Soal
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {QUIZ_TYPE_PILLS.map((pill) => {
              const active = extraction.quizFormat === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  data-testid={`quiz-type-${pill.id}`}
                  disabled={generating}
                  onClick={() => {
                    playTick();
                    updateExtraction({ quizFormat: pill.id });
                  }}
                  className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    active
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="text-xs font-bold">{pill.shortLabel}</div>
                  <div
                    className={`mt-0.5 text-[10px] ${
                      active
                        ? "text-[var(--accent-fg)]/80"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {pill.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Tingkat Kesulitan */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-[var(--text-primary)]">
            Tingkat Kesulitan
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {DIFFICULTY_PILLS.map((pill) => {
              const active = session.quizDifficulty === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  disabled={generating}
                  onClick={() => updateSession({ quizDifficulty: pill.id })}
                  className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                    active
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="text-xs font-bold">{pill.label}</div>
                  <div
                    className={`mt-0.5 text-[10px] ${
                      active
                        ? "text-[var(--accent-fg)]/80"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {pill.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Fokus Topik */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-[var(--text-primary)]">
            Fokus Topik
          </div>
          <div className="grid grid-cols-2 gap-2">
            {FOCUS_PILLS.map((pill) => {
              const active = session.quizFocus === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  disabled={generating}
                  onClick={() => updateSession({ quizFocus: pill.id })}
                  className={`rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                    active
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bank Soal Status (hairline divider instead of nested card) */}
        <div className="border-t border-[var(--border-subtle)]/70 pt-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          Bank soal tersimpan:{" "}
          <strong className="font-mono text-[var(--text-primary)]">
            {allQuizzes.length}
          </strong>{" "}
          soal ({eligibleSavedQuizzes.length} cocok filter aktif).
          {shortage > 0 ? (
            <span className="ml-1 text-[var(--text-primary)]">
              Kekurangan{" "}
              <strong className="font-mono">{shortage} soal</strong> akan
              dilengkapi otomatis saat Anda klik <strong>Mulai Kuis</strong>.
            </span>
          ) : (
            <span className="ml-1 text-[var(--status-ok)] font-semibold">
              Siap dimainkan langsung tanpa menunggu.
            </span>
          )}
        </div>

        {generating && (
          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-3 text-xs font-semibold text-[var(--text-primary)]">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            <span>{generatingLabel || "Sedang menyiapkan soal baru..."}</span>
          </div>
        )}

        {genError && (
          <div className="flex items-start gap-2 rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.1)] p-3 text-xs text-[var(--text-primary)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
            <span>{genError}</span>
          </div>
        )}

        {genSuccessMsg && !generating && (
          <div className="rounded-xl border border-[#22c55e] bg-[rgba(34,197,94,0.12)] p-3 text-xs font-semibold text-[var(--text-primary)]">
            {genSuccessMsg}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={generating || nodes.length === 0}
            onClick={() => void handleStartConfiguredQuiz()}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-3 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            <span>Mulai Kuis ({session.quizQuestionCount} Soal)</span>
          </button>

          <button
            type="button"
            disabled={generating || nodes.length === 0}
            onClick={() => void handleGenerateFreshQuiz()}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-3 text-xs font-bold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>Generate Soal Baru (AI)</span>
          </button>
        </div>
          </>
        )}
      </section>
    );
  };

  if (loading) {
    return (
      <div className="flex h-[420px] items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-xs text-[var(--text-secondary)]">
        Menyiapkan bank soal kuis dari AlbetLearnDB...
      </div>
    );
  }

  // PRE-QUIZ SETUP VIEW: Dedicated Adventure Boss Arena when on Boss tab, OR 3 Ready-to-Go Presets on Kuis tab
  if (phase === "setup") {
    const weakPreviewNodes = [...nodes]
      .sort(
        (a, b) =>
          (b.hasMisconception ? 1 : 0) - (a.hasMisconception ? 1 : 0) ||
          a.masteryScore - b.masteryScore
      )
      .slice(0, 3);

    if (initialPracticeMode === "boss") {
      return (
        <div className="mx-auto w-full max-w-3xl space-y-4">
          <section
            data-testid="boss-arena-setup"
            className="bento-card rpg-frame p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--status-warn)]/40 bg-[var(--status-warn-soft)] text-[var(--status-warn)]">
                  <Crown className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--status-warn)]">
                    <Swords className="h-3 w-3" aria-hidden="true" />
                    <span>Arena Boss Bab</span>
                  </div>
                  <h2 className="mt-0.5 truncate text-lg font-bold text-[var(--text-primary)]">
                    {activeModule.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Tantang konsep terlemahmu — 100 DMG per jawaban benar, kombo hingga ×4 XP.
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[var(--text-secondary)]">
                  Mastery {moduleAvgMasteryPct}%
                </span>
                <span className="rounded-lg border border-[var(--status-warn)]/40 bg-[var(--status-warn-soft)] px-2.5 py-1 font-semibold text-[var(--status-warn)]">
                  Rank S/A/B
                </span>
              </div>
            </div>

            {/* Boss HP Preview Bar */}
            <div className="volume-fill-card p-4 space-y-2">
              <div className="volume-fill-bg" style={{ width: "100%" }} />
              <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-mono font-semibold uppercase tracking-wider text-[var(--status-danger)]">
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>HP Boss Wilayah</span>
                </span>
                <span className="font-mono font-bold tabular-nums text-[var(--text-primary)]">
                  {bossQuestionCount * 100} / {bossQuestionCount * 100} HP
                </span>
              </div>

              {weakPreviewNodes.length > 0 && (
                <div className="relative z-10 flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Fokus:
                  </span>
                  {weakPreviewNodes.map((n) => (
                    <span
                      key={n.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
                    >
                      <span className="max-w-[150px] truncate">{n.title}</span>
                      <span className="font-mono text-[10px] tabular-nums text-[var(--status-warn)]">
                        {Math.round(n.masteryScore * 100)}%
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Boss Difficulty Scale */}
            <div className="grid grid-cols-2 gap-2.5">
              {([8, 10] as const).map((cnt) => {
                const selected = bossQuestionCount === cnt;
                return (
                  <button
                    key={cnt}
                    type="button"
                    disabled={generating}
                    onClick={() => {
                      playTick();
                      setBossQuestionCount(cnt);
                    }}
                    className={`rounded-2xl border p-3.5 text-left transition-colors ${
                      selected
                        ? "border-[var(--status-warn)] bg-[var(--status-warn-soft)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold tabular-nums text-[var(--status-warn)]">
                        {cnt} Soal · {cnt * 100} HP
                      </span>
                      {selected && (
                        <span className="font-mono text-[10px] font-semibold text-[var(--status-warn)]">
                          Aktif
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                      {cnt === 8 ? "Cepat (~4 mnt)" : "Penuh (~6 mnt)"}
                    </div>
                  </button>
                );
              })}
            </div>

            {generating && (
              <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 py-3 text-xs font-medium text-[var(--text-primary)]">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--status-warn)]" />
                <span>{generatingLabel || "Memanggil Boss Wilayah..."}</span>
              </div>
            )}

            {genError && (
              <div className="flex items-start gap-2 rounded-xl border border-[var(--status-danger)]/50 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--text-primary)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]" />
                <span>{genError}</span>
              </div>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                data-testid="start-boss-fight-btn"
                disabled={generating || nodes.length === 0}
                onClick={() => void handleStartBossFight()}
                className="btn-primary flex-1 text-sm disabled:opacity-50"
              >
                {generating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Swords className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  Tantang Boss ({bossQuestionCount} Soal · {bossQuestionCount * 100} HP)
                </span>
              </button>

              <button
                type="button"
                data-testid="start-blitz-btn"
                disabled={generating || nodes.length === 0}
                onClick={handleStartBlitz}
                className="btn-secondary px-4 text-xs"
              >
                <Timer className="h-4 w-4 text-[var(--highlight)]" aria-hidden="true" />
                <span>Blitz 60s</span>
              </button>
            </div>
          </section>
        </div>
      );
    }

    return (
      <div className="mx-auto w-full max-w-3xl space-y-4">
        {/* 3 Ready-to-Go Quiz Preset Cards */}
        <section
          data-testid="quiz-presets-grid"
          className="bento-card rpg-frame p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--highlight)]">
                Preset Kuis
              </div>
              <h2 className="mt-0.5 text-base font-bold text-[var(--text-primary)]">
                Pilih mode untuk mulai langsung
              </h2>
            </div>
            {aiStatus && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)]">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: aiStatus.connected
                      ? "var(--status-ok)"
                      : "var(--status-warn)",
                  }}
                />
                <span>{allQuizzes.length} soal tersimpan</span>
              </span>
            )}
          </div>

          {/* Compact 1-Click Question Type Selector right on Quiz Setup */}
          <div
            data-testid="quiz-quick-type-bar"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="mr-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Tipe:
            </span>
            {QUIZ_TYPE_PILLS.map((pill) => {
              const active = extraction.quizFormat === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  data-testid={`quiz-quick-type-${pill.id}`}
                  disabled={generating}
                  onClick={() => {
                    playTick();
                    updateExtraction({ quizFormat: pill.id });
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {pill.shortLabel}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {/* Preset 1: Cepat */}
            <button
              type="button"
              data-testid="quiz-preset-warmup"
              disabled={generating || nodes.length === 0}
              onClick={() => void handleLaunchPreset("warmup")}
              className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4 text-left transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--highlight)]">
                    <Zap className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    5 soal · ~2 mnt
                  </span>
                </div>
                <h3 className="mt-3 text-sm font-bold text-[var(--text-primary)]">
                  Cepat
                </h3>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Pemanasan singkat lintas konsep.
                </p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[var(--highlight)]">
                <span>Mulai Cepat</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </button>

            {/* Preset 2: Standar (1 Primary Accent Emphasis) */}
            <button
              type="button"
              data-testid="quiz-preset-standard"
              disabled={generating || nodes.length === 0}
              onClick={() => void handleLaunchPreset("standard")}
              className="group flex flex-col justify-between rounded-2xl border border-[var(--accent-bg)] bg-[var(--accent-soft)] p-4 text-left transition-colors hover:opacity-95 disabled:opacity-50"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                    <Play className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--highlight)]">
                    10 soal · Adaptif
                  </span>
                </div>
                <h3 className="mt-3 text-sm font-bold text-[var(--text-primary)]">
                  Standar
                </h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Menyesuaikan skor penguasaanmu.
                </p>
              </div>
              <div className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-bg)] px-3 py-2 text-xs font-semibold text-[var(--accent-fg)]">
                <span>Mulai 10 Soal</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </button>

            {/* Preset 3: Boss Bab */}
            <button
              type="button"
              data-testid="quiz-preset-boss"
              disabled={generating || nodes.length === 0}
              onClick={() => void handleLaunchPreset("boss")}
              className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4 text-left transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
                    <Swords className="h-4 w-4" />
                  </span>
                  <span className="font-mono text-[11px] text-amber-300">
                    Arena tantangan
                  </span>
                </div>
                <h3 className="mt-3 text-sm font-bold text-[var(--text-primary)]">
                  Boss Bab
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Tantangan fokus konsep terlemah untuk raih Rank S/A/B.
                </p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
                <span>Tantang Boss</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </button>
          </div>

          {generating && (
            <div className="flex items-center gap-2.5 rounded-xl bg-[var(--surface-bg)] px-4 py-3 text-xs font-semibold text-[var(--text-primary)]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--highlight)]" />
              <span>{generatingLabel || "Menyiapkan sesi kuis..."}</span>
            </div>
          )}

          {genError && (
            <div className="flex items-start gap-2 rounded-xl border border-[#ef4444]/60 bg-[#ef4444]/10 p-3 text-xs text-[var(--text-primary)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
              <span>{genError}</span>
            </div>
          )}

          {/* Collapsible "Atur Manual" Toggle (default collapsed) */}
          <div className="border-t border-[var(--border-subtle)]/70 pt-3">
            <button
              type="button"
              data-testid="quiz-manual-toggle"
              aria-expanded={manualConfigOpen}
              onClick={() => {
                playTick();
                setManualConfigOpen((v) => !v);
              }}
              className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <span className="inline-flex items-center gap-1.5">
                {manualConfigOpen ? (
                  <ChevronDown className="h-4 w-4 text-[var(--highlight)]" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-[var(--highlight)]" />
                )}
                <span>Atur Manual</span>
                <span className="rounded-md bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  3–100 Soal · Tipe Soal · Esai AI · Blitz 60s · Bank ({allQuizzes.length})
                </span>
              </span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                {manualConfigOpen ? "Lipat" : "Buka"}
              </span>
            </button>
          </div>
        </section>

        {manualConfigOpen && (
          <div data-testid="quiz-manual-panel" className="space-y-4">
            {renderQuickConfigPanel(false)}
            <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 sm:p-5">
              {renderManualBankManager()}
            </section>
          </div>
        )}
      </div>
    );
  }

  // END OF SESSION SUMMARY + NODE WEAKNESS BAR CHART + QUICK CONFIG FOR NEXT ROUND
  if (phase === "finished") {
    const total = answers.length;
    const correct = answers.filter((a) => a.isCorrect).length;
    const scorePct = total > 0 ? Math.round((correct / total) * 100) : 0;
    const bossRank =
      scorePct >= 90
        ? { grade: "S", label: "Boss Ditaklukkan Sempurna!", color: "#38BDF8" }
        : scorePct >= 75
          ? { grade: "A", label: "Boss Berhasil Dikalahkan!", color: "#22C55E" }
          : scorePct >= 60
            ? { grade: "B", label: "Boss Kalah Tipis — Mantap!", color: "#F59E0B" }
            : { grade: "C", label: "Boss Masih Bertahan — Latih Lagi!", color: "#EF4444" };

    return (
      <div className="space-y-5">
        {/* Blitz 60s & Revenge Mode Dopamine Recap Card */}
        {(isBlitzSession || isRevengeSession) && (
          <SessionRecapCard
            badgeLabel={
              isBlitzSession
                ? "Blitz 60 Detik Selesai"
                : "Klinik Salah · Revenge Selesai"
            }
            headline={
              isBlitzSession
                ? blitzNewBest
                  ? `Rekor Baru: ${blitzScore} Poin!`
                  : `Skor Blitz: ${blitzScore} Poin`
                : `${revengeClearedCount} Soal Salah Berhasil Dilunasi!`
            }
            subtitle={
              isBlitzSession
                ? `${correct} jawaban tepat dari ${total} percobaan dalam 60 detik.`
                : `Akurasi pembalasan ${scorePct}% — catatan salah yang berhasil dijawab otomatis bersih.`
            }
            xpEarned={Math.max(20, sessionXpEarned)}
            accuracyPercent={scorePct}
            maxCombo={maxCombo}
            scoreDisplay={isBlitzSession ? `${blitzScore} pts` : `${scorePct}%`}
            isNewPersonalBest={isBlitzSession && blitzNewBest}
            personalBestLabel={
              isBlitzSession ? `PB Modul: ${blitzBestAfterRun} pts` : undefined
            }
            primaryAction={{
              label: isBlitzSession
                ? "Pecahkan Rekor Lagi (60s)"
                : "Ulangi Ronde Ini",
              onClick: () => {
                if (isBlitzSession) handleStartBlitz();
                else startRoundWithQuizzes(deck, nodes, { revengeMode: isRevengeSession });
              },
            }}
            secondaryAction={{
              label: "Tantang Boss Fight",
              onClick: () => {
                setPracticeMode("boss");
                setPhase("setup");
              },
            }}
          />
        )}

        {/* Boss Fight Victory Loot Screen */}
        {isBossSession && (() => {
          const bossName = `Penjaga ${activeModule.title}`;
          const bossBonusXp = scorePct >= 90 ? 60 : scorePct >= 60 ? 40 : 20;
          const totalLootXp = sessionXpEarned + bossBonusXp;
          const lootBadge =
            scorePct >= 90
              ? "S-Rank Slayer"
              : scorePct >= 60
                ? "Penakluk Bab"
                : "Penantang Gigih";
          const weakestWrong = wrongRecords[0]
            ? nodeMap.get(wrongRecords[0].quiz.nodeId)?.title
            : null;
          const makimaDebrief =
            scorePct >= 90
              ? `Luar biasa! ${bossName} runtuh sempurna (${scorePct}%). Penguasaanmu di bab ini sudah selevel master — siap lanjut ke pulau berikutnya.`
              : scorePct >= 75
                ? `Kerja bagus, ${bossName} berhasil ditaklukkan dengan akurasi ${scorePct}%!${weakestWrong ? ` Poles sedikit lagi topik "${weakestWrong}" agar makin kebal lupa.` : ""}`
                : scorePct >= 60
                  ? `${bossName} akhirnya tumbang! Akurasi ${scorePct}% cukup untuk menang, tapi perkuat${weakestWrong ? ` "${weakestWrong}"` : " konsep terlemah"} di Flashcard sebelum tanding ulang.`
                  : `${bossName} masih bertahan dengan ${bossHp} HP. Jangan menyerah — review dulu${weakestWrong ? ` "${weakestWrong}"` : " soal yang meleset"} lalu kita hajar balik di ronde berikutnya!`;

          return (
            <motion.section
              data-testid="boss-victory-banner"
              initial={appearance.reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.25 }}
              className="rounded-2xl border-2 bg-[var(--surface-panel)] p-5 sm:p-6 shadow-sm space-y-4"
              style={{ borderColor: `${bossRank.color}70` }}
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                  <div
                    className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border-2 font-mono"
                    style={{
                      borderColor: bossRank.color,
                      backgroundColor: `${bossRank.color}18`,
                      color: bossRank.color,
                    }}
                  >
                    <span className="text-[9px] font-bold uppercase tracking-widest opacity-80">
                      Rank
                    </span>
                    <span className="text-3xl font-black leading-none">
                      {bossRank.grade}
                    </span>
                  </div>
                  <div>
                    <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-amber-300">
                      <Crown className="h-3.5 w-3.5" />
                      <span>Victory Loot · {bossName}</span>
                    </div>
                    <h2 className="mt-1 text-xl font-extrabold text-[var(--text-primary)]">
                      {bossRank.label}
                    </h2>
                    <p className="mt-0.5 font-mono text-xs text-[var(--text-secondary)]">
                      Sisa HP Boss: {bossHp}/{bossMaxHp} · Akurasi {scorePct}% · Max Combo ×
                      {Math.max(1, maxCombo)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleStartBossFight()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#2563EB] bg-[#2563EB] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#1D4ED8]"
                >
                  <Swords className="h-4 w-4" />
                  <span>Tantang Boss Lagi</span>
                </button>
              </div>

              {/* Loot Rewards Strip */}
              <div
                data-testid="boss-victory-loot"
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
              >
                <div className="flex items-center gap-2.5 rounded-xl border border-[#38BDF8]/30 bg-[var(--surface-bg)] px-3.5 py-2.5">
                  <Sparkles className="h-4 w-4 shrink-0 text-[#38BDF8]" />
                  <div>
                    <div className="font-mono text-[9px] font-bold uppercase text-[var(--text-muted)]">
                      XP Didapat
                    </div>
                    <div className="font-mono text-sm font-black text-[#38BDF8]">
                      +{totalLootXp} XP
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 rounded-xl border border-amber-400/35 bg-[var(--surface-bg)] px-3.5 py-2.5">
                  <Award className="h-4 w-4 shrink-0 text-amber-300" />
                  <div>
                    <div className="font-mono text-[9px] font-bold uppercase text-[var(--text-muted)]">
                      Badge Arena
                    </div>
                    <div className="text-xs font-extrabold text-amber-200">
                      {lootBadge}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 rounded-xl border border-pink-400/30 bg-[var(--surface-bg)] px-3.5 py-2.5">
                  <Trophy className="h-4 w-4 shrink-0 text-pink-300" />
                  <div>
                    <div className="font-mono text-[9px] font-bold uppercase text-[var(--text-muted)]">
                      Ikatan Party
                    </div>
                    <div className="font-mono text-sm font-black text-pink-200">
                      +{scorePct >= 60 ? 20 : 10} Bond XP
                    </div>
                  </div>
                </div>
              </div>

              {/* Makima Debriefing */}
              <div
                data-testid="boss-makima-debrief"
                className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]/85 p-3.5"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/companion/makima/idle_open_closed.webp"
                  alt="Makima"
                  className="h-10 w-10 shrink-0 rounded-full border border-[#38BDF8]/45 object-cover object-top bg-[#0C1730]"
                />
                <div className="min-w-0">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--highlight)]">
                    Debriefing Makima
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {makimaDebrief}
                  </p>
                </div>
              </div>
            </motion.section>
          );
        })()}

        {/* Summary Hero */}
        <section className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                <CheckCircle2 className="h-3 w-3 text-[#22c55e]" />
                <span>
                  Diagnosis Sesi Selesai ·{" "}
                  {session.feedbackTiming === "akhir_sesi"
                    ? "Mode Ujian"
                    : "Pembahasan Langsung"}
                </span>
              </div>
              <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                Skor {scorePct}%{" "}
                <span className="font-mono text-base font-normal text-[var(--text-secondary)]">
                  ({correct}/{total} benar)
                </span>
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Skor penguasaan BKT setiap node dan catatan sesi telah disimpan ke
                AlbetLearnDB.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {wrongRecords.length > 0 && (
                <button
                  type="button"
                  onClick={handleRetryWrong}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.12)] px-3.5 py-2.5 text-xs font-bold text-[#ef4444] hover:bg-[rgba(239,68,68,0.2)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Ulangi Soal Salah ({wrongRecords.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => startRoundWithQuizzes(deck, nodes)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Ulangi Set Ini</span>
              </button>
            </div>
          </div>
        </section>

        {/* Guided Next-Step Bar after finishing Quiz */}
        {wrongRecords.length >= 2 ? (
          <NextStepBar
            testId="quiz-next-step-bar"
            eyebrow={`Perbaikan Cepat · ${wrongRecords.length} Soal Salah`}
            description="Ada beberapa konsep yang belum mantap. Cicil kartu rawan lupa di Flashcard atau balas langsung di Klinik Salah."
            actionLabel={onOpenFlashcards ? "Cicil Kartu Rawan Lupa" : "Balas di Klinik Salah"}
            estimate="~3 mnt"
            accent="amber"
            onAction={() => {
              if (onOpenFlashcards) onOpenFlashcards();
              else handleRetryWrong();
            }}
            secondaryLabel={onOpenFlashcards ? "Balas di Klinik Salah" : undefined}
            onSecondaryAction={onOpenFlashcards ? handleRetryWrong : undefined}
          />
        ) : moduleAvgMasteryPct >= 60 && !isBossSession ? (
          <NextStepBar
            testId="quiz-next-step-bar"
            eyebrow="Penguasaan Modul ≥ 60%"
            description={`Penguasaan modul mencapai ${moduleAvgMasteryPct}%! Uji pemahaman penuhmu melawan Boss Bab.`}
            actionLabel="Tantang Boss Bab"
            estimate="~4 mnt"
            accent="amber"
            onAction={() => void handleStartBossFight()}
          />
        ) : onOpenFlashcards ? (
          <NextStepBar
            testId="quiz-next-step-bar"
            eyebrow="Kunci Retensi Jangka Panjang"
            description="Segarkan kartu Flashcard FSRS dari modul ini agar materi tidak cepat terlupa."
            actionLabel="Segarkan di Flashcard"
            estimate="~2 mnt"
            accent="emerald"
            onAction={onOpenFlashcards}
          />
        ) : null}

        {/* Quick Config Panel for next round or fresh AI generation */}
        {renderQuickConfigPanel(true)}

        {/* Weakness Bar Chart Per Node */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[var(--text-primary)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Grafik Kelemahan per Node Konsep (Terlemah di Atas)
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Menampilkan akurasi kuis sesi ini dibandingkan penguasaan BKT saat ini.
          </p>

          <div className="mt-4 space-y-3">
            {nodeWeaknessStats.map((stat) => {
              const barColor =
                stat.accuracy < 50
                  ? "#ef4444"
                  : stat.accuracy < 80
                    ? "#eab308"
                    : "#22c55e";
              return (
                <div
                  key={stat.node.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[var(--text-primary)]">
                      {stat.node.title}
                    </span>
                    <div className="flex items-center gap-3 font-mono text-[11px]">
                      <span style={{ color: barColor }} className="font-bold">
                        Akurasi {stat.accuracy}% ({stat.correct}/{stat.total})
                      </span>
                      <span className="text-[var(--text-muted)]">
                        BKT {stat.masteryPercent}%
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(4, stat.accuracy)}%`,
                        backgroundColor: barColor,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Full Question Review (Critical for Mode Ujian / akhir_sesi) + Edit / Delete Quiz */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Pembahasan Lengkap ({answers.length} Soal)
            </h3>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              Anda dapat mengedit typo atau menghapus soal langsung di sini
            </span>
          </div>

          {answers.map((ans, idx) => {
            const isEditing = editingQuizId === ans.quiz.id;
            const quizNode = nodeMap.get(ans.quiz.nodeId);
            return (
              <div
                key={`${ans.quiz.id}_${idx}`}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 space-y-2.5"
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
                        Edit Soal #{idx + 1}
                      </span>
                      <select
                        aria-label="Tingkat Kesulitan Soal"
                        value={editDifficulty}
                        onChange={(e) =>
                          setEditDifficulty(e.target.value as QuizDifficulty)
                        }
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)]"
                      >
                        <option value="easy">Mudah</option>
                        <option value="medium">Sedang</option>
                        <option value="hard">Sulit</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-[var(--text-primary)]">
                        Pertanyaan
                      </label>
                      <textarea
                        rows={2}
                        value={editQuestion}
                        onChange={(e) => setEditQuestion(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                      />
                    </div>

                    {(ans.quiz.format === "pilihan_ganda" ||
                      ans.quiz.format === "benar_salah") && (
                      <div>
                        <label className="text-[11px] font-bold text-[var(--text-primary)]">
                          Opsi Jawaban (1 baris per opsi)
                        </label>
                        <textarea
                          rows={4}
                          value={editOptionsText}
                          onChange={(e) => setEditOptionsText(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                        />
                      </div>
                    )}

                    <div>
                      <label className="text-[11px] font-bold text-[var(--text-primary)]">
                        Kunci Jawaban
                      </label>
                      <input
                        type="text"
                        value={editCorrectAnswer}
                        onChange={(e) => setEditCorrectAnswer(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-[var(--text-primary)]">
                        Pembahasan
                      </label>
                      <textarea
                        rows={3}
                        value={editExplanation}
                        onChange={(e) => setEditExplanation(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingQuizId(null)}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)]"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={
                          savingQuizEdit ||
                          !editQuestion.trim() ||
                          !editCorrectAnswer.trim()
                        }
                        onClick={() => void handleSaveQuizEdit(ans.quiz)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-40"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>Simpan Soal</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="text-xs font-bold text-[var(--text-primary)] flex-1 min-w-0">
                        <span className="mr-1 font-mono text-[var(--highlight)]">
                          {idx + 1}.
                        </span>
                        <RichContent content={ans.quiz.question} />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <DifficultyBadge difficulty={ans.quiz.difficulty} />
                        <span
                          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase"
                          style={{
                            backgroundColor: ans.isCorrect
                              ? "rgba(34, 197, 94, 0.16)"
                              : "rgba(239, 68, 68, 0.16)",
                            color: ans.isCorrect ? "#22c55e" : "#ef4444",
                          }}
                        >
                          {ans.isCorrect
                            ? "Benar"
                            : ans.timedOut
                              ? "Waktu Habis"
                              : "Salah"}
                        </span>
                        <button
                          type="button"
                          onClick={() => beginEditQuiz(ans.quiz)}
                          aria-label={`Edit soal ${idx + 1}`}
                          title="Edit Soal"
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        {confirmDeleteQuizId === ans.quiz.id ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#ef4444] bg-[rgba(239,68,68,0.12)] px-2 py-0.5 text-[10px] font-bold text-[#ef4444]">
                            <button
                              type="button"
                              onClick={() => void handleDeleteQuiz(ans.quiz.id)}
                              className="hover:underline"
                            >
                              Hapus?
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteQuizId(null)}
                              aria-label="Batal hapus soal"
                              className="text-[var(--text-secondary)]"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteQuizId(ans.quiz.id)}
                            aria-label={`Hapus soal ${idx + 1}`}
                            title="Hapus Soal"
                            className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-1 text-[var(--text-muted)] hover:border-[#ef4444] hover:text-[#ef4444]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      <strong>Jawaban Anda:</strong>{" "}
                      <RichContent content={ans.userAnswer} />
                    </div>
                    <div className="text-xs text-[var(--text-primary)]">
                      <strong>Kunci Jawaban:</strong>{" "}
                      <RichContent content={ans.quiz.correctAnswer} />
                    </div>
                    <div className="border-t border-[var(--border-subtle)] pt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                      <RichContent content={ans.quiz.explanation} />
                    </div>
                    {!ans.isCorrect && (
                      <div className="space-y-2 pt-1">
                        <ContextualExplain
                          key={`review_explain_${ans.quiz.id}_${idx}`}
                          topicTitle={quizNode?.title ?? activeModule.title}
                          content={`Soal: ${ans.quiz.question}\nKunci Jawaban: ${ans.quiz.correctAnswer}\nPembahasan: ${ans.quiz.explanation}`}
                          subjectDomain={activeModule.subjectDomain}
                          language={activeModule.language}
                          compact
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            data-testid={`review-save-flashcard-${idx}`}
                            disabled={savedMistakeCardIds.has(ans.quiz.id)}
                            onClick={() =>
                              void handleSaveQuizToFlashcard(ans.quiz)
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/12 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-60"
                          >
                            <Layers className="h-3 w-3" />
                            <span>
                              {savedMistakeCardIds.has(ans.quiz.id)
                                ? "Tersimpan ke Flashcard ✓"
                                : "+ Flashcard Pengingat"}
                            </span>
                          </button>
                          {onAskTutor && (
                            <button
                              type="button"
                              onClick={() => {
                                playTick();
                                onAskTutor(
                                  `Saya salah di soal kuis berikut:\nSoal: ${ans.quiz.question}\nJawaban saya: ${ans.userAnswer}\nKunci benar: ${ans.quiz.correctAnswer}\n\nTolong jelaskan kenapa jawaban saya meleset dan kasih trik cepat agar tidak terkecoh lagi!`
                                );
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#38BDF8]/45 bg-[#2563EB]/15 px-2.5 py-1.5 text-[11px] font-bold text-[#38BDF8] transition-colors hover:bg-[#2563EB]/25"
                            >
                              <MessageSquare className="h-3 w-3" />
                              <span>Tanya Tutor Kenapa Salah</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </section>
      </div>
    );
  }

  // ACTIVE QUESTION VIEW
  if (!currentQuiz) return null;

  const bossHpPct = bossMaxHp > 0 ? Math.round((bossHp / bossMaxHp) * 100) : 0;
  const isBossEnraged = bossHp > 0 && bossHpPct <= 40;
  const bossBarColor = isBossEnraged ? "var(--status-danger)" : "var(--highlight)";
  const dynamicBossName = `Penjaga ${activeModule.title}`;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      {/* Blitz 60s Live Speedrun HUD */}
      {isBlitzSession && (
        <div
          data-testid="blitz-hud"
          className="game-hud-card rounded-2xl border-2 border-[#f59e0b]/55 bg-[var(--surface-panel)] px-4 py-3.5 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#f59e0b]/20 text-[#f59e0b]">
                <Zap className="h-4 w-4" />
              </span>
              <div>
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#f59e0b]">
                  Blitz 60s · 1-Klik Langsung Lanjut
                </div>
                <div className="font-mono text-sm font-black text-[var(--text-primary)]">
                  Skor: {blitzScore} pts
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ComboBadge combo={combo} />
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 font-mono text-sm font-black ${
                  blitzSecondsLeft <= 10
                    ? "border-[#ef4444] bg-[#ef4444]/15 text-[#ef4444]"
                    : "border-[#f59e0b]/50 bg-[var(--surface-bg)] text-[#f59e0b]"
                }`}
              >
                <Timer className="h-4 w-4" />
                <span>{blitzSecondsLeft}s</span>
              </span>
            </div>
          </div>
          <AnimatedProgressBar
            percent={Math.round((blitzSecondsLeft / 60) * 100)}
            color={blitzSecondsLeft <= 10 ? "#EF4444" : "#F59E0B"}
            heightClass="h-2"
          />
        </div>
      )}

      {/* Klinik Salah (Revenge Mode) Banner */}
      {isRevengeSession && (
        <div
          data-testid="revenge-hud"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#ef4444]/45 bg-[rgba(239,68,68,0.08)] px-4 py-3"
        >
          <div className="inline-flex items-center gap-2">
            <Swords className="h-4 w-4 text-[#ef4444]" />
            <span className="text-xs font-extrabold text-[var(--text-primary)]">
              Klinik Salah · Revenge Mode ({revengeClearedCount}/{deck.length} lunas)
            </span>
          </div>
          <span className="font-mono text-[10px] font-bold text-[#22c55e]">
            +15 XP per soal lunas
          </span>
        </div>
      )}

      {/* Boss Fight Encounter HUD Frame (.volume-fill-card + .boss-rage-active at HP <= 40%) */}
      {isBossSession && (
        <motion.div
          data-testid="boss-hp-bar"
          animate={
            appearance.reducedMotion
              ? undefined
              : bossHitFlash
                ? { x: [0, -5, 5, -3, 3, 0] }
                : { x: 0 }
          }
          transition={{ duration: 0.3 }}
          className={`bento-card rpg-frame volume-fill-card relative px-4 py-4 space-y-2.5 transition-colors ${
            bossHitFlash
              ? "hit-shake !border-[var(--status-warn)]"
              : isBossEnraged
                ? "boss-rage-active !border-[var(--status-danger)]"
                : ""
          }`}
        >
          <div
            className="volume-fill-bg"
            style={{
              width: `${Math.max(0, bossHpPct)}%`,
              background: isBossEnraged
                ? "var(--status-danger-soft)"
                : "var(--accent-soft)",
              borderRightColor: isBossEnraged
                ? "var(--status-danger)"
                : "var(--highlight)",
            }}
          />
          {/* Floating Damage / Crit Callout */}
          {bossDamageFloater && (
            <motion.div
              key={bossDamageFloater.id}
              data-testid="boss-damage-floater"
              initial={
                appearance.reducedMotion
                  ? { opacity: 1 }
                  : { opacity: 0, y: 8, scale: 0.9 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              className={`pointer-events-none absolute right-4 top-2 z-20 rounded-lg border px-2 py-0.5 font-mono text-[11px] font-black shadow ${
                bossDamageFloater.isCrit
                  ? "border-[var(--status-warn)] bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
                  : "border-[var(--highlight)] bg-[var(--accent-soft)] text-[var(--highlight)]"
              }`}
            >
              {bossDamageFloater.label}
            </motion.div>
          )}

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2.5 min-w-0">
              <span
                className={`entity-idle flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                  isBossEnraged
                    ? "border-[var(--status-danger)] bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                    : "border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--highlight)]"
                }`}
              >
                {isBossEnraged ? (
                  <Flame className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Crown className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`font-mono text-[10px] font-bold uppercase tracking-wider ${
                      isBossEnraged ? "text-[var(--status-danger)]" : "text-[var(--highlight)]"
                    }`}
                  >
                    Arena Boss Bab
                  </span>
                  <span
                    data-testid={isBossEnraged ? "boss-enraged-badge" : "boss-normal-badge"}
                    className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase"
                    style={{
                      backgroundColor: isBossEnraged
                        ? "var(--status-danger-soft)"
                        : "var(--accent-soft)",
                      color: isBossEnraged ? "var(--status-danger)" : "var(--highlight)",
                    }}
                  >
                    {isBossEnraged ? "FASE MARAH!" : "Fase 1"}
                  </span>
                </div>
                <div className="text-xs font-bold text-[var(--text-primary)] line-clamp-1">
                  {dynamicBossName}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {combo >= 3 && (
                <span
                  data-testid="boss-combo-shield"
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--status-ok)]/50 bg-[var(--status-ok-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--status-ok)]"
                >
                  <Shield className="h-3 w-3" aria-hidden="true" />
                  <span>Perisai ×{combo}</span>
                </span>
              )}
              <ComboBadge combo={combo} />
              <span className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-[var(--text-primary)]">
                {bossHp} / {bossMaxHp} HP ({bossHpPct}%)
              </span>
            </div>
          </div>
          <div className="relative z-10">
            <AnimatedProgressBar
              percent={bossHpPct}
              color={bossBarColor}
              heightClass="h-2"
              shakeKey={bossHitKey}
            />
          </div>
        </motion.div>
      )}

      {/* Clean Progress & Timer Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3.5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <ListChecks className="h-3.5 w-3.5 text-[var(--highlight)]" />
            <strong className="text-[var(--text-primary)]">
              {currentIndex + 1}/{deck.length}
            </strong>
          </span>
          {!isBossSession && !isBlitzSession && <ComboBadge combo={combo} />}
          {!isBossSession && !isBlitzSession && !isRevengeSession && (
            <span className="rounded-md bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
              {session.feedbackTiming === "instan"
                ? "Bahasan Langsung"
                : "Mode Ujian"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!isBlitzSession && session.questionTimerSeconds > 0 ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${
                secondsLeft <= 10
                  ? "border-[#ef4444] bg-[rgba(239,68,68,0.16)] text-[#ef4444]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)]"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{secondsLeft}s</span>
            </span>
          ) : !isBlitzSession ? (
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              Tanpa Timer
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => setPhase("setup")}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>Ganti Mode</span>
          </button>
        </div>
      </div>

      {genSuccessMsg && (
        <div className="rounded-xl border border-[#22c55e] bg-[rgba(34,197,94,0.12)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)]">
          {genSuccessMsg}
        </div>
      )}

      {fireNotice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#f59e0b] bg-[var(--surface-panel)] px-4 py-2 text-xs font-mono text-[#f59e0b]">
          <Flame className="h-3.5 w-3.5 shrink-0" />
          <span>{fireNotice}</span>
        </div>
      )}

      {/* Question Card with crisp slide-fade entrance, micro-shake on wrong, & XP Floater */}
      <div className="relative">
        <XpFloater items={xpFloaters} className="right-5 top-3" />
        <motion.div
          key={`${currentQuiz.id}_${currentIndex}`}
          initial={
            appearance.reducedMotion
              ? { opacity: 1 }
              : { opacity: 0, x: 14 }
          }
          animate={
            instantFeedback && !instantFeedback.isCorrect && !appearance.reducedMotion
              ? { opacity: 1, x: [0, -8, 8, -5, 5, 0] }
              : { opacity: 1, x: 0 }
          }
          transition={{
            duration: appearance.reducedMotion ? 0 : 0.2,
            ease: "easeOut",
          }}
          className="bento-card p-4 sm:p-6 space-y-4"
        >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {currentNode && (
              <span className="max-w-[260px] truncate rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                {currentNode.title}
              </span>
            )}
            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--text-secondary)]">
              {formatTypeLabel(currentQuiz.format)}
            </span>
            <DifficultyBadge difficulty={currentQuiz.difficulty} />
          </div>
          {currentQuiz.misconceptionCount > 0 && (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-[#ef4444]">
              <AlertTriangle className="h-3 w-3" />
              Riwayat salah {currentQuiz.misconceptionCount}x
            </span>
          )}
        </div>

        {currentQuiz.format === "studi_kasus" && (
          <div className="rounded-lg border-l-2 border-[var(--highlight)] bg-[var(--surface-bg)]/70 px-3 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
            <strong className="font-semibold text-[var(--text-primary)]">
              Studi Kasus:
            </strong>{" "}
            Gunakan alur <strong className="text-[var(--text-primary)]">Klaim → Bukti → Penalaran</strong> sebelum menjawab.
          </div>
        )}

        <div className="max-w-[68ch] text-[15px] font-semibold leading-relaxed text-[var(--text-primary)] sm:text-base">
          <RichContent content={currentQuiz.question} />
        </div>

        {/* Inline Coretan Hitung (Scratchpad) for STEM / Coding / Reasoning */}
        {!isBlitzSession && (
          <div>
            <button
              type="button"
              data-testid="scratchpad-toggle"
              onClick={() => {
                playTick();
                setScratchpadOpen((o) => !o);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--highlight)]"
            >
              <Pencil className="h-3 w-3" />
              <span>
                {scratchpadOpen
                  ? "Sembunyikan Coretan Hitung"
                  : "Buka Coretan Hitung"}
              </span>
            </button>

            {scratchpadOpen && (
              <div
                data-testid="quiz-scratchpad"
                className="mt-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap gap-1">
                    {["²", "√", "π", "∫", "Δ", "→", "≠", "≤", "≥"].map(
                      (sym) => (
                        <button
                          key={sym}
                          type="button"
                          onClick={() => setScratchpadText((prev) => prev + sym)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 font-mono text-xs font-bold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                        >
                          {sym}
                        </button>
                      )
                    )}
                  </div>
                  {scratchpadText && (
                    <button
                      type="button"
                      onClick={() => setScratchpadText("")}
                      className="text-[10px] font-semibold text-[var(--text-muted)] hover:text-[#ef4444]"
                    >
                      Bersihkan
                    </button>
                  )}
                </div>
                <textarea
                  rows={3}
                  value={scratchpadText}
                  onChange={(e) => setScratchpadText(e.target.value)}
                  placeholder="Tulis langkah hitung, rumus, atau coretan logika sebelum menjawab..."
                  className="w-full resize-y rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                />
              </div>
            )}
          </div>
        )}

        {/* Answer Input: Choice vs Essay */}
        {isChoiceType && currentQuiz.options ? (
          <div className="space-y-2.5">
            {currentQuiz.options.map((option, idx) => {
              const isSelected = selectedOption === option;
              const isCorrectOption =
                option.trim().toLowerCase() ===
                currentQuiz.correctAnswer.trim().toLowerCase();

              let borderClass =
                "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)]";

              if (instantFeedback) {
                if (isCorrectOption) {
                  borderClass =
                    "border-[#22c55e] bg-[rgba(34,197,94,0.14)] text-[var(--text-primary)]";
                } else if (isSelected && !isCorrectOption) {
                  borderClass =
                    "border-[#ef4444] bg-[rgba(239,68,68,0.14)] text-[var(--text-primary)]";
                }
              } else if (isSelected) {
                borderClass =
                  "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)] ring-2 ring-[var(--highlight)]/45";
              }

              return (
                <button
                  key={`${option}_${idx}`}
                  type="button"
                  data-testid={`quiz-option-${idx}`}
                  aria-pressed={isSelected}
                  disabled={instantFeedback !== null}
                  onClick={() => {
                    playTick();
                    if (isBlitzSession && currentQuiz) {
                      const ok =
                        option.trim().toLowerCase() ===
                        currentQuiz.correctAnswer.trim().toLowerCase();
                      void persistQuizOutcome(currentQuiz, option, ok, false);
                    } else {
                      setSelectedOption(option);
                    }
                  }}
                  className={`game-option-tile flex w-full cursor-pointer items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-semibold ${borderClass}`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-black ${
                      isSelected && !instantFeedback
                        ? "border-white/50 bg-white/20 text-white"
                        : "border-current/30 bg-black/10"
                    }`}
                  >
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <RichContent content={option} />
                  </span>
                </button>
              );
            })}

            {!instantFeedback && !isBlitzSession && (
              <div className="pt-2 pb-6 md:pb-1 space-y-1.5">
                <button
                  type="button"
                  data-testid="quiz-submit-choice-btn"
                  disabled={!selectedOption}
                  onClick={handleSubmitChoice}
                  className="game-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-black disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>
                    {session.feedbackTiming === "instan"
                      ? "Periksa Jawaban"
                      : "Simpan & Soal Berikutnya"}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                  <kbd
                    aria-hidden="true"
                    className="hidden sm:inline-flex rounded border border-current/30 px-1.5 py-0.5 font-mono text-[10px] opacity-80"
                  >
                    Enter
                  </kbd>
                </button>
                <div className="hidden sm:block text-center font-mono text-[10px] text-[var(--text-muted)]">
                  Shortcut: tekan A–D (atau 1–4) untuk memilih opsi · Enter untuk lanjut
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <textarea
              rows={5}
              disabled={instantFeedback !== null}
              value={essayInput}
              onChange={(e) => setEssayInput(e.target.value)}
              placeholder="Tuliskan jawaban dan penalaran Anda dengan ringkas dan jelas..."
              className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none disabled:opacity-70"
            />

            {!essayRevealed && !instantFeedback && (
              <div className="space-y-2">
                {essayGradeError && (
                  <div className="rounded-xl border border-[#ef4444]/60 bg-[#ef4444]/10 px-3 py-2 text-xs text-[var(--text-primary)]">
                    {essayGradeError}
                  </div>
                )}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={essayInput.trim().length < 5 || gradingEssay}
                    onClick={() => void handleGradeEssayWithAI()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-3 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {gradingEssay ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    <span>
                      {gradingEssay
                        ? "Menilai Rubrik AI..."
                        : "Nilai dengan Rubrik AI (0–100)"}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={essayInput.trim().length < 5 || gradingEssay}
                    onClick={handleEssayAction}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-3 text-xs font-bold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-40"
                  >
                    <span>
                      {session.feedbackTiming === "instan"
                        ? "Bandingkan dengan Kunci Rubrik"
                        : "Simpan Jawaban & Lanjut"}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {essayRevealed && !instantFeedback && (
              <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 space-y-3">
                <div>
                  <div className="font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
                    Kunci Jawaban / Rubrik Inti
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                    <RichContent content={currentQuiz.correctAnswer} />
                  </div>
                </div>
                <div className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  <RichContent content={currentQuiz.explanation} />
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      void persistQuizOutcome(
                        currentQuiz,
                        essayInput.trim(),
                        false,
                        false
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.12)] px-3 py-2.5 text-xs font-bold text-[#ef4444]"
                  >
                    <X className="h-4 w-4" />
                    <span>Masih Kurang Tepat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void persistQuizOutcome(
                        currentQuiz,
                        essayInput.trim(),
                        true,
                        false
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#22c55e] bg-[rgba(34,197,94,0.14)] px-3 py-2.5 text-xs font-bold text-[#22c55e]"
                  >
                    <Check className="h-4 w-4" />
                    <span>Jawaban Saya Tepat</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Instant Feedback Panel */}
        {instantFeedback && (
          <div
            className="rounded-xl border-2 p-4 space-y-3"
            style={{
              borderColor: instantFeedback.isCorrect ? "#22c55e" : "#ef4444",
              backgroundColor: instantFeedback.isCorrect
                ? "rgba(34, 197, 94, 0.1)"
                : "rgba(239, 68, 68, 0.1)",
            }}
          >
            <div className="flex items-center justify-between">
              <span
                className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider"
                style={{
                  color: instantFeedback.isCorrect ? "#22c55e" : "#ef4444",
                }}
              >
                {instantFeedback.isCorrect ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {instantFeedback.rubricGrade
                        ? `Lulus Rubrik AI (${instantFeedback.rubricGrade.overallScore}/100)`
                        : "Jawaban Tepat!"}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4" />
                    <span>
                      {instantFeedback.timedOut
                        ? "Waktu Habis"
                        : instantFeedback.rubricGrade
                          ? `Perlu Perbaikan Rubrik (${instantFeedback.rubricGrade.overallScore}/100)`
                          : "Belum Tepat — Koreksi Miskonsepsi"}
                    </span>
                  </>
                )}
              </span>
            </div>

            {instantFeedback.rubricGrade && (
              <div
                data-testid="essay-rubric-scorecard"
                className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-3.5 space-y-3"
              >
                <div className="grid gap-2 sm:grid-cols-3">
                  {[
                    {
                      label: "Ketepatan Konsep",
                      aspect: instantFeedback.rubricGrade.conceptAccuracy,
                    },
                    {
                      label: "Kelengkapan Poin",
                      aspect: instantFeedback.rubricGrade.pointCompleteness,
                    },
                    {
                      label: "Contoh / Penerapan",
                      aspect: instantFeedback.rubricGrade.applicationExample,
                    },
                  ].map((row) => (
                    <div
                      key={row.label}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between font-mono text-[10px] font-bold">
                        <span className="text-[var(--text-secondary)]">
                          {row.label}
                        </span>
                        <span className="text-[var(--highlight)]">
                          {row.aspect.score}/100
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)]">
                        <div
                          className="h-full rounded-full bg-[var(--highlight)]"
                          style={{ width: `${row.aspect.score}%` }}
                        />
                      </div>
                      <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                        {row.aspect.feedback}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="rounded-lg border-l-2 border-[var(--highlight)] bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
                  <strong>Feedback Perbaikan Spesifik:</strong>{" "}
                  {instantFeedback.rubricGrade.specificFeedback}
                </div>
              </div>
            )}
            <div className="text-xs leading-relaxed text-[var(--text-primary)]">
              <RichContent content={currentQuiz.explanation} />
            </div>
            {!instantFeedback.isCorrect && (
              <ContextualExplain
                key={`quiz_explain_${currentQuiz.id}_${currentIndex}`}
                topicTitle={currentNode?.title ?? activeModule.title}
                content={`Soal: ${currentQuiz.question}\nKunci Jawaban: ${currentQuiz.correctAnswer}\nPembahasan: ${currentQuiz.explanation}`}
                subjectDomain={activeModule.subjectDomain}
                language={activeModule.language}
                compact
              />
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => advanceOrFinish(currentIndex + 1)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)]"
              >
                <span>
                  {currentIndex + 1 >= deck.length
                    ? "Lihat Hasil Diagnosis"
                    : "Soal Berikutnya"}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
                <kbd
                  aria-hidden="true"
                  className="hidden sm:inline-flex rounded border border-current/30 px-1.5 py-0.5 font-mono text-[10px] opacity-80"
                >
                  Enter
                </kbd>
              </button>
              {!instantFeedback.isCorrect && (
                <>
                  <button
                    type="button"
                    data-testid="quiz-save-mistake-flashcard-btn"
                    disabled={savedMistakeCardIds.has(currentQuiz.id)}
                    onClick={() => void handleSaveQuizToFlashcard(currentQuiz)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-500/12 px-3 py-2 text-xs font-bold text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-60"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>
                      {savedMistakeCardIds.has(currentQuiz.id)
                        ? "Tersimpan ke Flashcard ✓"
                        : "+ Flashcard"}
                    </span>
                  </button>
                  {onAskTutor && (
                    <button
                      type="button"
                      data-testid="quiz-ask-tutor-wrong-btn"
                      onClick={() => {
                        playTick();
                        onAskTutor(
                          `Saya baru saja salah di soal ini:\nSoal: ${currentQuiz.question}\nJawaban saya: ${instantFeedback.userAnswer}\nJawaban benar: ${currentQuiz.correctAnswer}\n\nKenapa jawaban saya salah, dan bagaimana cara cepat membedakannya?`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#38BDF8]/45 bg-[#2563EB]/15 px-3 py-2 text-xs font-bold text-[#38BDF8] transition-colors hover:bg-[#2563EB]/25"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>Tanya Tutor</span>
                    </button>
                  )}
                </>
              )}
              {onVerifyInSource && (
                <button
                  type="button"
                  onClick={() =>
                    onVerifyInSource(
                      currentNode?.title ||
                        currentQuiz.question
                          .replace(/[?.,!]/g, "")
                          .split(/\s+/)
                          .filter((w) => w.length >= 4)
                          .slice(0, 2)
                          .join(" ")
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
                >
                  <span>Cek di Sumber</span>
                </button>
              )}
            </div>
          </div>
        )}
        </motion.div>
      </div>
    </div>
  );
}
