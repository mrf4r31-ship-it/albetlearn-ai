export type RankTierId =
  | "iron"
  | "bronze"
  | "silver"
  | "gold"
  | "platinum"
  | "diamond"
  | "master"
  | "mythic";

export type RankDivision = "III" | "II" | "I";

export interface RankTierMeta {
  id: RankTierId;
  order: number;
  name: string;
  indonesianTitle: string;
  minXp: number;
  /** XP needed per sub-division (III -> II -> I). For Mythic, XP per extra star. */
  divisionStep: number;
  hasDivisions: boolean;
  color: string;
  accentColor: string;
  borderColor: string;
  bgTint: string;
  glowShadow: string;
  perk: string;
}

export const RANK_TIERS: RankTierMeta[] = [
  {
    id: "iron",
    order: 0,
    name: "Iron",
    indonesianTitle: "Perintis Materi",
    minXp: 0,
    divisionStep: 100,
    hasDivisions: true,
    color: "#94A3B8",
    accentColor: "#CBD5E1",
    borderColor: "rgba(148, 163, 184, 0.42)",
    bgTint: "rgba(148, 163, 184, 0.12)",
    glowShadow: "0 0 18px rgba(148, 163, 184, 0.22)",
    perk: "Mulai perjalanan belajarmu & bangun ritme harian.",
  },
  {
    id: "bronze",
    order: 1,
    name: "Bronze",
    indonesianTitle: "Penjelajah Konsep",
    minXp: 300,
    divisionStep: 150,
    hasDivisions: true,
    color: "#D97706",
    accentColor: "#F59E0B",
    borderColor: "rgba(217, 119, 6, 0.48)",
    bgTint: "rgba(217, 119, 6, 0.14)",
    glowShadow: "0 0 20px rgba(217, 119, 6, 0.26)",
    perk: "Konsisten membedah materi & menyelesaikan misi harian.",
  },
  {
    id: "silver",
    order: 2,
    name: "Silver",
    indonesianTitle: "Penjaga Ingatan",
    minXp: 750,
    divisionStep: 250,
    hasDivisions: true,
    color: "#E2E8F0",
    accentColor: "#93C5FD",
    borderColor: "rgba(203, 213, 225, 0.5)",
    bgTint: "rgba(203, 213, 225, 0.13)",
    glowShadow: "0 0 22px rgba(147, 197, 253, 0.24)",
    perk: "Mulai kebal lupa lewat review FSRS & Uji Jujur.",
  },
  {
    id: "gold",
    order: 3,
    name: "Gold",
    indonesianTitle: "Ahli Strategi",
    minXp: 1500,
    divisionStep: 400,
    hasDivisions: true,
    color: "#FACC15",
    accentColor: "#FDE047",
    borderColor: "rgba(250, 204, 21, 0.5)",
    bgTint: "rgba(250, 204, 21, 0.13)",
    glowShadow: "0 0 24px rgba(250, 204, 21, 0.28)",
    perk: "Menguasai lintas topik & rutin menaklukkan Boss Fight.",
  },
  {
    id: "platinum",
    order: 4,
    name: "Platinum",
    indonesianTitle: "Arsitek Logika",
    minXp: 2700,
    divisionStep: 600,
    hasDivisions: true,
    color: "#2DD4BF",
    accentColor: "#5EEAD4",
    borderColor: "rgba(45, 212, 191, 0.5)",
    bgTint: "rgba(45, 212, 191, 0.13)",
    glowShadow: "0 0 26px rgba(45, 212, 191, 0.3)",
    perk: "Presisi tinggi pada soal terapan & Tryout CBT.",
  },
  {
    id: "diamond",
    order: 5,
    name: "Diamond",
    indonesianTitle: "Kristal Akademik",
    minXp: 4500,
    divisionStep: 900,
    hasDivisions: true,
    color: "#38BDF8",
    accentColor: "#7DD3FC",
    borderColor: "rgba(56, 189, 248, 0.55)",
    bgTint: "rgba(56, 189, 248, 0.15)",
    glowShadow: "0 0 28px rgba(56, 189, 248, 0.36)",
    perk: "Daya ingat jangka panjang stabil di atas rata-rata.",
  },
  {
    id: "master",
    order: 6,
    name: "Master",
    indonesianTitle: "Panglima Ujian",
    minXp: 7200,
    divisionStep: 1300,
    hasDivisions: true,
    color: "#A78BFA",
    accentColor: "#C4B5FD",
    borderColor: "rgba(167, 139, 250, 0.55)",
    bgTint: "rgba(167, 139, 250, 0.15)",
    glowShadow: "0 0 30px rgba(167, 139, 250, 0.36)",
    perk: "Siap menghadapi ujian tersulit tanpa panik SKS.",
  },
  {
    id: "mythic",
    order: 7,
    name: "Mythic",
    indonesianTitle: "Grandmaster Ilmu",
    minXp: 11100,
    divisionStep: 500,
    hasDivisions: false,
    color: "#38BDF8",
    accentColor: "#FACC15",
    borderColor: "rgba(56, 189, 248, 0.65)",
    bgTint: "rgba(37, 99, 235, 0.2)",
    glowShadow: "0 0 32px rgba(56, 189, 248, 0.45)",
    perk: "Puncak liga belajar — kumpulkan bintang Mythic tak terbatas!",
  },
];

const DIVISIONS: RankDivision[] = ["III", "II", "I"];

export interface PlayerRankProgress {
  tier: RankTierMeta;
  division: RankDivision | null;
  mythicStars: number;
  /** Monotonic integer index across all divisions + Mythic stars for Rank-Up detection */
  rankIndex: number;
  /** Display label e.g. "Iron II", "Gold I", "Mythic ★3" */
  fullLabel: string;
  /** Next rank display label e.g. "Iron I", "Bronze III", "Mythic ★4" */
  nextLabel: string;
  /** XP earned inside current division/star */
  xpInStep: number;
  /** XP total required for current division/star */
  stepSize: number;
  /** Remaining XP needed to promote */
  xpToNext: number;
  /** 0..100 League Points inside current division */
  lp: number;
  /** 0..100 percentage */
  progressPct: number;
}

export function getPlayerRankProgress(rawXp: number): PlayerRankProgress {
  const xp = Math.max(0, Math.floor(Number(rawXp) || 0));

  let tier = RANK_TIERS[0];
  for (let i = RANK_TIERS.length - 1; i >= 0; i--) {
    if (xp >= RANK_TIERS[i].minXp) {
      tier = RANK_TIERS[i];
      break;
    }
  }

  if (!tier.hasDivisions) {
    const offset = xp - tier.minXp;
    const mythicStars = Math.floor(offset / tier.divisionStep) + 1;
    const xpInStep = offset % tier.divisionStep;
    const stepSize = tier.divisionStep;
    const progressPct = Math.min(100, Math.round((xpInStep / stepSize) * 100));
    const baseIndex = (RANK_TIERS.length - 1) * 3;
    return {
      tier,
      division: null,
      mythicStars,
      rankIndex: baseIndex + mythicStars - 1,
      fullLabel: `Mythic ★${mythicStars}`,
      nextLabel: `Mythic ★${mythicStars + 1}`,
      xpInStep,
      stepSize,
      xpToNext: Math.max(1, stepSize - xpInStep),
      lp: progressPct,
      progressPct,
    };
  }

  const offset = xp - tier.minXp;
  const divIdx = Math.min(2, Math.floor(offset / tier.divisionStep));
  const division = DIVISIONS[divIdx];
  const xpInStep = offset - divIdx * tier.divisionStep;
  const stepSize = tier.divisionStep;
  const progressPct = Math.min(100, Math.round((xpInStep / stepSize) * 100));

  let nextLabel: string;
  if (divIdx < 2) {
    nextLabel = `${tier.name} ${DIVISIONS[divIdx + 1]}`;
  } else {
    const nextTier = RANK_TIERS[tier.order + 1];
    nextLabel = nextTier
      ? nextTier.hasDivisions
        ? `${nextTier.name} III`
        : `${nextTier.name} ★1`
      : "Mythic ★1";
  }

  return {
    tier,
    division,
    mythicStars: 0,
    rankIndex: tier.order * 3 + divIdx,
    fullLabel: `${tier.name} ${division}`,
    nextLabel,
    xpInStep,
    stepSize,
    xpToNext: Math.max(1, stepSize - xpInStep),
    lp: progressPct,
    progressPct,
  };
}

export function getTierById(id: RankTierId): RankTierMeta {
  return RANK_TIERS.find((t) => t.id === id) ?? RANK_TIERS[0];
}
