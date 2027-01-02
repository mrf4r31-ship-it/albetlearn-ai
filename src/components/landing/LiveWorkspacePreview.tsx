"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  FileText,
  PlayCircle,
  RotateCw,
  Send,
  Sparkles,
} from "lucide-react";

type DemoSourceId = "bio" | "fisika" | "coding";
type DemoTabId = "notes" | "flashcard" | "quiz" | "tutor";

interface DemoPreset {
  id: DemoSourceId;
  badge: string;
  title: string;
  noteSummary: string;
  highlightSentence: string;
  highlightExplain: string;
  bulletPoints: string[];
  cardFront: string;
  cardBack: string;
  quizQuestion: string;
  quizOptions: { label: string; isCorrect: boolean }[];
  quizExplanation: string;
  tutorWelcome: string;
  tutorChips: { label: string; reply: string }[];
}

const DEMO_PRESETS: DemoPreset[] = [
  {
    id: "bio",
    badge: "PDF 48 hal",
    title: "Fotosintesis & Siklus Calvin",
    noteSummary:
      "Cahaya diubah jadi ATP & NADPH di tilakoid, lalu dipakai merakit glukosa dari CO₂ di stroma.",
    highlightSentence:
      "Reaksi terang di tilakoid menghasilkan ATP, NADPH, dan O₂.",
    highlightExplain:
      "Tilakoid = panel surya pengisi baterai (ATP & NADPH); stroma = pabrik perakit gula.",
    bulletPoints: [
      "1. Reaksi Terang (Tilakoid): Fotolisis air melepas O₂ + ATP & NADPH.",
      "2. Siklus Calvin (Stroma): Enzim RuBisCO memfiksasi CO₂ jadi glukosa.",
    ],
    cardFront:
      "Di mana Siklus Calvin berlangsung dan 2 molekul apa yang dipasok dari reaksi terang?",
    cardBack:
      "Di stroma kloroplas, menggunakan pasokan ATP dan NADPH dari membran tilakoid.",
    quizQuestion:
      "Mengapa Siklus Calvin melambat saat cahaya dihentikan meski disebut reaksi gelap?",
    quizOptions: [
      {
        label: "Tetap bergantung pada ATP & NADPH dari reaksi terang",
        isCorrect: true,
      },
      {
        label: "Oksigen di stroma langsung merusak klorofil",
        isCorrect: false,
      },
      {
        label: "CO₂ hanya bisa masuk saat ada sinar UV",
        isCorrect: false,
      },
    ],
    quizExplanation:
      "Benar — Siklus Calvin tidak butuh foton langsung, tapi butuh pasokan ATP & NADPH.",
    tutorWelcome: "48 halaman PDF sudah diringkas. Mau analogi cepat?",
    tutorChips: [
      {
        label: "Beda reaksi terang & gelap?",
        reply:
          "Terang = panel surya di tilakoid (ATP + NADPH). Gelap = pabrik gula di stroma.",
      },
      {
        label: "Mnemonik RuBisCO",
        reply: "RuBisCO = 'RUmah BISnis CO₂' — enzim penangkap CO₂ di Siklus Calvin.",
      },
    ],
  },
  {
    id: "fisika",
    badge: "PPTX 32 slide",
    title: "Hukum Newton & Dinamika Gaya",
    noteSummary:
      "Percepatan sebanding dengan resultan gaya total dan berbanding terbalik dengan massa (ΣF = m·a).",
    highlightSentence:
      "Gaya aksi dan reaksi bekerja pada dua benda berbeda sehingga tidak saling meniadakan.",
    highlightExplain:
      "Mendorong dinding = gayamu ke dinding, gaya reaksi dinding ke tubuhmu.",
    bulletPoints: [
      "1. Hukum I (Inersia): Jika ΣF = 0, kecepatan benda tetap konstan.",
      "2. Hukum II (Dinamika): a = ΣF / m.",
    ],
    cardFront:
      "Balok 5 kg ditarik gaya 25 N dan ditahan gesek 5 N. Berapa percepatannya?",
    cardBack: "ΣF = 20 N → a = 20 / 5 = 4 m/s².",
    quizQuestion:
      "Mobil melaju konstan 60 km/jam di jalan lurus datar. Berapa ΣF totalnya?",
    quizOptions: [
      { label: "Nol (ΣF = 0), karena a = 0", isCorrect: true },
      { label: "Massa mobil dikali 60", isCorrect: false },
      { label: "Lebih besar dari gaya gesek", isCorrect: false },
    ],
    quizExplanation: "Tepat! Kecepatan konstan berarti a = 0 sehingga ΣF = 0.",
    tutorWelcome: "Slide Hukum Newton siap. Pilih topik cepat di bawah.",
    tutorChips: [
      {
        label: "Kenapa aksi-reaksi tak nol?",
        reply: "Karena bekerja pada 2 benda berbeda, bukan 1 benda yang sama.",
      },
      {
        label: "Rumus bidang miring",
        reply: "Sejajar bidang: W·sin(θ). Tegak lurus bidang: W·cos(θ).",
      },
    ],
  },
  {
    id: "coding",
    badge: "YouTube 18 mnt",
    title: "Divide & Conquer: Merge Sort",
    noteSummary:
      "Membelah array hingga 1 elemen lalu menggabungkannya terurut dengan stabil O(n log n).",
    highlightSentence:
      "Merge Sort selalu O(n log n) di semua kasus karena pembelahan selalu seimbang.",
    highlightExplain:
      "Array selalu dipotong tepat di tengah — tidak ada worst-case O(n²) seperti Quick Sort.",
    bulletPoints: [
      "1. Divide: Bagi dua hingga panjang = 1 (kedalaman log n).",
      "2. Merge: Gabungkan terurut O(n) tiap level; butuh memori ekstra O(n).",
    ],
    cardFront:
      "Mengapa worst-case Merge Sort tetap O(n log n) dan apa trade-off utamanya?",
    cardBack:
      "Selalu membelah tepat di tengah (O(n log n)), namun butuh memori tambahan O(n).",
    quizQuestion: "Kapan Merge Sort lebih dipilih dibanding Quick Sort?",
    quizOptions: [
      {
        label: "Butuh jaminan O(n log n) dan urutan stabil (stable sort)",
        isCorrect: true,
      },
      {
        label: "RAM sangat terbatas dan wajib O(1) in-place",
        isCorrect: false,
      },
      { label: "Array hanya berisi 2 angka", isCorrect: false },
    ],
    quizExplanation:
      "Benar! Merge Sort stabil dan bebas risiko worst-case O(n²).",
    tutorWelcome: "Transkrip Merge Sort siap. Tanya perbandingan algoritmanya.",
    tutorChips: [
      {
        label: "Merge vs Quick Sort",
        reply:
          "Merge Sort: stabil, selalu O(n log n), memori O(n). Quick Sort: in-place, tapi worst-case O(n²).",
      },
      {
        label: "Arti stable sort?",
        reply: "Item dengan kunci sama tetap mempertahankan urutan relatif aslinya.",
      },
    ],
  },
];

interface LiveWorkspacePreviewProps {
  onStartLearning: () => void;
}

export function LiveWorkspacePreview({
  onStartLearning,
}: LiveWorkspacePreviewProps) {
  const [sourceId, setSourceId] = useState<DemoSourceId>("bio");
  const [activeTab, setActiveTab] = useState<DemoTabId>("notes");
  const [cardFlipped, setCardFlipped] = useState(false);
  const [quizPickedIdx, setQuizPickedIdx] = useState<number | null>(null);
  const [demoXp, setDemoXp] = useState(0);
  const [tutorMsgs, setTutorMsgs] = useState<
    { id: string; role: "user" | "assistant"; text: string }[]
  >([]);
  const [tutorInput, setTutorInput] = useState("");

  const preset =
    DEMO_PRESETS.find((p) => p.id === sourceId) ?? DEMO_PRESETS[0];

  const handleSelectSource = (id: DemoSourceId) => {
    setSourceId(id);
    setCardFlipped(false);
    setQuizPickedIdx(null);
    setTutorMsgs([]);
  };

  const handleHighlightAsk = () => {
    setActiveTab("tutor");
    setTutorMsgs([
      { id: `hl_u_${Date.now()}`, role: "user", text: preset.highlightSentence },
      { id: `hl_a_${Date.now() + 1}`, role: "assistant", text: preset.highlightExplain },
    ]);
  };

  const handleSendTutor = (e: React.FormEvent) => {
    e.preventDefault();
    const q = tutorInput.trim();
    if (!q) return;
    setTutorMsgs((prev) => [
      ...prev.slice(-2),
      { id: `u_${Date.now()}`, role: "user", text: q },
      {
        id: `a_${Date.now() + 1}`,
        role: "assistant",
        text: `${preset.noteSummary} Coba lanjut ke tab Flashcard atau Kuis!`,
      },
    ]);
    setTutorInput("");
  };

  return (
    <div
      data-testid="live-workspace-preview"
      className="bento-card rpg-frame mx-auto mt-8 max-w-5xl overflow-hidden text-left"
    >
      {/* Top Window Bar + Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--status-danger)]" aria-hidden="true" />
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--status-warn)]" aria-hidden="true" />
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--status-ok)]" aria-hidden="true" />
          <span className="ml-1 truncate font-mono text-[11px] font-medium text-[var(--text-secondary)]">
            Live Workspace Simulator
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-[var(--highlight)]">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            <span>+{demoXp} XP</span>
          </span>
          <button
            type="button"
            onClick={onStartLearning}
            className="btn-secondary hidden sm:inline-flex min-h-[34px] px-3 text-[11px]"
          >
            <span>Buka App</span>
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Compact Control Strip: Source Pills + Segmented Tab Tray */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)]/30 px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5">
          {DEMO_PRESETS.map((item) => {
            const active = item.id === sourceId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSource(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {item.id === "coding" ? (
                  <PlayCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{item.badge}</span>
              </button>
            );
          })}
        </div>

        <div className="tab-tray max-w-full overflow-x-auto albet-no-scrollbar" role="tablist" aria-label="Tab Simulator">
          {(
            [
              { id: "notes", label: "Catatan" },
              { id: "flashcard", label: "Flashcard" },
              { id: "quiz", label: "Kuis +10 XP" },
              { id: "tutor", label: "Tutor" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className="tab-item text-xs"
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Stage */}
      <div className="min-h-[210px] p-4 sm:p-5">
        <AnimatePresence mode="wait">
          {activeTab === "notes" && (
            <motion.div
              key={`notes_${preset.id}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                  {preset.title}
                </h3>
                <button
                  type="button"
                  onClick={handleHighlightAsk}
                  className="btn-secondary min-h-[34px] px-3 text-[11px]"
                >
                  <Sparkles className="h-3 w-3 text-[var(--highlight)]" aria-hidden="true" />
                  <span>Tanya Makima</span>
                </button>
              </div>

              <div className="rounded-xl border-l-2 border-[var(--highlight)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                <strong className="text-[var(--highlight)]">Inti: </strong>
                {preset.noteSummary}
              </div>

              <ul className="grid gap-2 sm:grid-cols-2 text-xs text-[var(--text-secondary)]">
                {preset.bulletPoints.map((pt) => (
                  <li
                    key={pt}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2"
                  >
                    {pt}
                  </li>
                ))}
              </ul>
            </motion.div>
          )}

          {activeTab === "flashcard" && (
            <motion.div
              key={`card_${preset.id}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
              className="space-y-3"
            >
              <button
                type="button"
                onClick={() => {
                  if (!cardFlipped) setDemoXp((x) => x + 5);
                  setCardFlipped((f) => !f);
                }}
                className="rpg-foil-card flex min-h-[155px] w-full flex-col items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-5 text-center transition-colors hover:border-[var(--highlight)]"
              >
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  {cardFlipped ? "Jawaban" : "Pertanyaan · Klik untuk balik"}
                </span>
                <p className="mt-2 max-w-xl text-sm sm:text-base font-semibold leading-relaxed text-[var(--text-primary)]">
                  {cardFlipped ? preset.cardBack : preset.cardFront}
                </p>
                <span className="mt-3 inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[var(--highlight)]">
                  <RotateCw className="h-3 w-3" aria-hidden="true" />
                  <span>{cardFlipped ? "Balik lagi" : "Balik kartu (+5 XP)"}</span>
                </span>
              </button>
            </motion.div>
          )}

          {activeTab === "quiz" && (
            <motion.div
              key={`quiz_${preset.id}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
              className="space-y-3"
            >
              <p className="text-sm font-semibold leading-snug text-[var(--text-primary)]">
                {preset.quizQuestion}
              </p>
              <div className="space-y-2">
                {preset.quizOptions.map((opt, idx) => {
                  const picked = quizPickedIdx === idx;
                  const answered = quizPickedIdx !== null;
                  let cls =
                    "border-[var(--border-subtle)] bg-[var(--surface-bg)] hover:border-[var(--border-strong)]";
                  if (answered) {
                    if (opt.isCorrect) {
                      cls = "border-[var(--status-ok)]/60 bg-[var(--status-ok-soft)]";
                    } else if (picked) {
                      cls = "border-[var(--status-danger)]/60 bg-[var(--status-danger-soft)]";
                    } else {
                      cls = "border-[var(--border-subtle)] bg-[var(--surface-bg)] opacity-55";
                    }
                  }

                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        if (quizPickedIdx === null && opt.isCorrect) {
                          setDemoXp((x) => x + 10);
                        }
                        setQuizPickedIdx(idx);
                      }}
                      className={`flex min-h-[44px] sm:min-h-[40px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition-colors ${cls}`}
                    >
                      <span>
                        <strong className="mr-2 font-mono text-[var(--highlight)]">
                          {String.fromCharCode(65 + idx)}.
                        </strong>
                        {opt.label}
                      </span>
                      {answered && opt.isCorrect && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--status-ok)]" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
              {quizPickedIdx !== null && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs text-[var(--text-secondary)]">
                  <strong className="text-[var(--status-ok)]">+10 XP · </strong>
                  {preset.quizExplanation}
                </div>
              )}
            </motion.div>
          )}

          {activeTab === "tutor" && (
            <motion.div
              key={`tutor_${preset.id}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
              className="space-y-3"
            >
              <div className="max-h-[140px] space-y-2 overflow-y-auto pr-1">
                <div className="flex items-start gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                    <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)]">
                    {preset.tutorWelcome}
                  </div>
                </div>

                {tutorMsgs.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-3 py-2 text-xs ${
                        m.role === "user"
                          ? "bg-[var(--accent-bg)] text-[var(--accent-fg)] font-medium"
                          : "border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)]"
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {preset.tutorChips.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() =>
                      setTutorMsgs((prev) => [
                        ...prev.slice(-2),
                        { id: `cu_${Date.now()}`, role: "user", text: chip.label },
                        { id: `ca_${Date.now() + 1}`, role: "assistant", text: chip.reply },
                      ])
                    }
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendTutor} className="flex gap-2">
                <input
                  type="text"
                  value={tutorInput}
                  onChange={(e) => setTutorInput(e.target.value)}
                  placeholder="Tanya singkat ke Tutor..."
                  aria-label="Coba tanya Tutor AI di simulator"
                  className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Kirim pertanyaan demo"
                  className="inline-flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
