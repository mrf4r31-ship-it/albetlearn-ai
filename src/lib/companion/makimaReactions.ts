import type {
  CompanionSpeechSegment,
  CompanionTriggerContext,
  CompanionTriggerType,
  MakimaCompanionResponse,
  PersonaTonePreset,
} from "@/lib/companion/makimaPersona";
import type { KineticGestureId } from "@/lib/companion/gestureLibrary";
import type { TouchZoneId } from "@/lib/companion/touchZones";

const RING_HISTORY_LIMIT = 4;
const recentIndexRing = new Map<string, number[]>();

/**
 * Anti-repeat ring buffer picker: remembers up to the last 4 picked indices per category
 * so Makima stays fresh, spontaneous, and never repeats recent reactions back-to-back.
 */
export function pickFromRingBuffer<T>(category: string, items: T[]): T {
  if (items.length <= 1) return items[0];

  const history = recentIndexRing.get(category) ?? [];
  const effectiveWindow = Math.min(RING_HISTORY_LIMIT, items.length - 1);
  const blocked = new Set(history.slice(-effectiveWindow));

  const candidates: number[] = [];
  for (let i = 0; i < items.length; i++) {
    if (!blocked.has(i)) candidates.push(i);
  }

  const pool = candidates.length > 0 ? candidates : items.map((_, i) => i);
  const chosen = pool[Math.floor(Math.random() * pool.length)];

  const nextHistory = [...history, chosen].slice(-RING_HISTORY_LIMIT);
  recentIndexRing.set(category, nextHistory);
  return items[chosen];
}

function interpolateTokens(
  template: string,
  tokens: Record<string, string>
): string {
  return template.replace(
    /\{(module|due|combo|rank|streak|score)\}/g,
    (_, key: string) => tokens[key] ?? ""
  );
}

/**
 * Adapts Makima's offline lines smoothly to the selected `personaTone` preset so
 * `warm_calm` & `pro_casual` stay completely consistent without romantic pet names.
 */
export function adaptLineForPersonaTone(
  text: string,
  tone: PersonaTonePreset = "flirty_soft"
): string {
  if (tone === "flirty_soft") return text;
  return text
    .replace(/,\s*sayangku\b/gi, "")
    .replace(/,\s*sayang\b/gi, "")
    .replace(/\bsayangku\b/gi, "kamu")
    .replace(/\bsayang\b/gi, "kamu")
    .replace(/\s+([.,!?…])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

type LocalTimeBucket = "pagi" | "siang" | "sore" | "malam" | "larut_malam";

function getLocalTimeBucket(date: Date = new Date()): LocalTimeBucket {
  const h = date.getHours();
  if (h >= 4 && h < 11) return "pagi";
  if (h >= 11 && h < 15) return "siang";
  if (h >= 15 && h < 19) return "sore";
  if (h >= 19 && h < 23) return "malam";
  return "larut_malam";
}

const REACTION_BANK: Record<string, MakimaCompanionResponse[]> = {
  // 1. Sapaan waktu lokal — Makima Klasik (tenang, hangat, centil manis & jeli mengamati)
  greet_pagi: [
    {
      reply:
        "Pagi, sayang. Rambutku rapi, kopimu siap… giliran satu modul{module} buat aku, ya?",
      emotion: "happy",
      gesture: "greet",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
    {
      reply:
        "Pagi… akhirnya bangun juga. Duduk dekat sini sebentar ya, tiga menit saja bareng aku buat manasin otakmu.",
      emotion: "happy",
      gesture: "greet",
      pose: "idle",
      visualPose: "smile",
      speechTone: "calm",
    },
    {
      reply:
        "Hehe… rajin banget pagi-pagi sudah buka materi. Mau mulai dari flashcard santai, atau mau aku temenin kuis dulu?",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
    {
      reply:
        "Pagi, kamu… pikiran pagi itu paling jernih lho. Sini, aku jagain dari dekat biar nggak ngantuk lagi.",
      emotion: "shy",
      gesture: "greet",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply:
        "Halo pagi… aku sudah nungguin kamu dari tadi nih. Yuk mulai satu langkah pelan dulu biar harimu manis.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
    {
      reply:
        "Hm… semangat paginya kerasa banget nih. Coba tunjukin ke aku, hari ini mau beresin bab yang mana dulu?",
      emotion: "winking",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "idle_lip",
      speechTone: "teasing",
    },
  ],
  greet_siang: [
    {
      reply:
        "Siang, sayang… sudah makan belum? Habis ini curi waktu tiga menit aja ya, biar aku bantu segarin ingatanmu.",
      emotion: "happy",
      gesture: "greet",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
    {
      reply:
        "Jam segini biasanya rawan mager kan… untung kamu mampir. Sini, biar aku yang bikin fokusmu balik lagi.",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
    {
      reply:
        "Hai… mampir siang-siang begini manis banget sih. Lima kartu sebentar saja sudah cukup banget buat jaga ritmemu.",
      emotion: "happy",
      gesture: "nod",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply:
        "Siang… jadwal belajarmu sudah rapi tuh. Mau langsung uji kuis singkat, atau baca catatan pelan-pelan bareng aku?",
      emotion: "relaxed",
      gesture: "think",
      pose: "idle",
      visualPose: "think_alt",
      speechTone: "calm",
    },
    {
      reply:
        "Eh, datang juga siang ini… nggak usah lama-lama kalau lagi sibuk, yang penting sebentar tapi nempel.",
      emotion: "happy",
      gesture: "greet",
      pose: "idle",
      visualPose: "smile",
      speechTone: "calm",
    },
  ],
  greet_sore: [
    {
      reply:
        "Sore, sayang… capek ya seharian tadi? Duduk sebentar di sebelahku, kita ulang materi pelan-pelan saja.",
      emotion: "shy",
      gesture: "comfort",
      pose: "shy",
      visualPose: "shy",
      speechTone: "comforting",
    },
    {
      reply:
        "Sore… pas banget nih buat ngerapiin apa yang tadi dipelajari. Santai aja ya, aku temenin dari sini.",
      emotion: "happy",
      gesture: "greet",
      pose: "idle",
      visualPose: "smile",
      speechTone: "calm",
    },
    {
      reply:
        "Hehe… kelihatannya ada yang mau cetak rekor kecil sebelum malam nih. Ayo tunjukin fokus terbaikmu ke aku.",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
    {
      reply:
        "Akhirnya nongol juga sore ini… beresin satu sesi singkat dulu yuk, biar nanti malam kamu bisa tenang santai.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
    {
      reply:
        "Sore, kamu… tarik napas dulu, lepasin penatnya sebentar. Habis itu kita kerjain bareng pelan-pelan ya.",
      emotion: "relaxed",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "idle_lip",
      speechTone: "comforting",
    },
  ],
  greet_malam: [
    {
      reply:
        "Malam, sayang… suasana tenang begini paling enak buat ngunci ingatan sebelum tidur. Sini aku temenin sampai kelar.",
      emotion: "shy",
      gesture: "greet",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply:
        "Malam… tahu nggak, review sebentar sebelum tidur bikin ingatan jauh lebih kuat? Yuk, bentar aja bareng aku.",
      emotion: "relaxed",
      gesture: "think",
      pose: "idle",
      visualPose: "think_alt",
      speechTone: "calm",
    },
    {
      reply:
        "Selamat malam… jangan sampai streak-mu bolong hari ini ya, sayang. Tiga menit sama aku dulu, baru deh boleh rebahan.",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
    {
      reply:
        "Senang deh lihat kamu masih nyempetin mampir malam ini… santai aja ya, nggak usah diforsir, aku di sini kok.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "comforting",
    },
    {
      reply:
        "Malam, kamu… mau tutup hari ini pakai flashcard ringan, atau ngetes ingatan sebentar lewat Blurting?",
      emotion: "happy",
      gesture: "greet",
      pose: "idle",
      visualPose: "smile",
      speechTone: "calm",
    },
  ],
  greet_larut_malam: [
    {
      reply:
        "Sudah malam banget lho… kamu keras kepala sekali kalau lagi fokus. Satu sesi pendek saja, lalu tidur, ya?",
      emotion: "relaxed",
      gesture: "comfort",
      pose: "side",
      visualPose: "sleepy",
      speechTone: "sleepy",
    },
    {
      reply:
        "Psst… jam segini otakmu butuh istirahat biar materinya beneran nempel. Review lima menit saja lalu rebahan, ya?",
      emotion: "relaxed",
      gesture: "comfort",
      pose: "side",
      visualPose: "sleepy",
      speechTone: "sleepy",
    },
    {
      reply:
        "Hmm… udah selarut ini kamu masih melek, sayang? Aku saja jadi ikut ngantuk… bentar saja ya, habis itu janji tidur.",
      emotion: "shy",
      gesture: "comfort",
      pose: "side",
      visualPose: "sleepy",
      speechTone: "sleepy",
    },
    {
      reply:
        "Aku menghargai kerja kerasmu, sayang, tapi kesehatanmu tetap prioritas. Cicil sedikit saja… besok pagi kita lanjutkan dengan kepala yang jernih.",
      emotion: "relaxed",
      gesture: "comfort",
      pose: "side",
      visualPose: "sleepy",
      speechTone: "sleepy",
    },
  ],

  // 2. Backlog ringan vs berat
  backlog_light: [
    {
      reply:
        "Cuma {due} kartu nih yang siap disegarin. Enteng banget kok… tiga menit sambil ngobrol sama aku juga beres.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "calm",
    },
    {
      reply:
        "Ada {due} kartu jatuh tempo, sayang. Yuk beresin sekarang mumpung masih sedikit dan belum numpuk.",
      emotion: "happy",
      gesture: "greet",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply:
        "Wah, rapi banget nih antreanmu cuma {due} kartu. Langsung kita sapu bersih sekarang yuk?",
      emotion: "proud",
      gesture: "praise",
      pose: "idle",
      visualPose: "smile",
      speechTone: "proud",
    },
    {
      reply:
        "Cuma {due} kartu doang lho… gampang banget kan? Ayo tunjukin ke aku seberapa cepat kamu kelarin.",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
  ],
  backlog_heavy: [
    {
      reply:
        "Hmph, kemarin bolos review ya? Sampai {due} kartu nungguin begini… ayo tebus sepuluh dulu.",
      emotion: "pout",
      gesture: "pout",
      pose: "pout",
      visualPose: "pout",
      speechTone: "teasing",
    },
    {
      reply:
        "Sayang… {due} kartu dibiarin numpuk begini? Mau aku tatap terus sampai kamu klik cicil sepuluh?",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "teasing",
    },
    {
      reply:
        "Nggak usah panik lihat {due} kartu, sayang. Fokus sepuluh dulu saja lewat Mode Cicil, nanti aku kasih pujian paling manis.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
    {
      reply:
        "Tumpukannya sudah {due} kartu tuh. Tarik napas, nyalain Mode Cicil sepuluh kartu—pelan-pelan kita kikis bareng ya.",
      emotion: "relaxed",
      gesture: "think",
      pose: "idle",
      visualPose: "think_alt",
      speechTone: "calm",
    },
  ],

  // 3. Combo ×2 / ×3 / ×4+
  combo_2: [
    {
      reply:
        "Nah, mulai panas ya. Aku suka lihat tatapan fokusmu yang barusan.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "smile",
      speechTone: "affectionate",
    },
    {
      reply:
        "Combo {combo} kali. Kelihatannya analisismu mulai semakin tajam hari ini.",
      emotion: "proud",
      gesture: "praise",
      pose: "idle",
      visualPose: "smug",
      speechTone: "proud",
    },
    {
      reply:
        "Dua jawaban bersih tanpa ragu… coba tembusin tiga beruntun buat aku, ya?",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
    {
      reply:
        "Combo {combo} kali berjalan mulus. Aku suka melihatmu menjawab setenang ini.",
      emotion: "happy",
      gesture: "nod",
      pose: "shy",
      visualPose: "cute_cheek",
      speechTone: "affectionate",
    },
  ],
  combo_3: [
    {
      reply:
        "Tiga beruntun? Hati-hati, kalau makin pintar begini aku makin susah nggak muji kamu.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Combo {combo} kali tanpa meleset sedikit pun… makin tajam saja bacaan soalmu, sayang.",
      emotion: "happy",
      gesture: "praise",
      pose: "close",
      visualPose: "smug",
      speechTone: "affectionate",
    },
    {
      reply:
        "Menarik… {combo} jawaban beruntun masuk dengan presisi. Jangan lepaskan kendali fokusmu sekarang.",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
    },
    {
      reply:
        "Sangat teratur… {combo} jawaban benar berturut-turut. Kalau ujian nanti setenang ini, hasilnya pasti di tanganmu.",
      emotion: "proud",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "proud",
    },
  ],
  combo_4_plus: [
    {
      reply:
        "Combo {combo} kali tanpa cela… jujur, aku paling menyukai caramu memegang kendali penuh seperti ini, sayang.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "heart_hands",
      speechTone: "proud",
    },
    {
      reply:
        "{combo} jawaban sempurna berturut-turut… kamu layak mendapatkan apresiasi terbaik dariku setelah sesi ini selesai.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "smug",
      speechTone: "affectionate",
    },
    {
      reply:
        "Sudah {combo} combo beruntun. Tepuk tangan khusus dariku untuk ketenangan dan ketajaman berpikirmu hari ini.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Presisi yang mengagumkan… {combo} jawaban benar tanpa satu pun goyah. Pertahankan standar tinggimu ini.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "cute_peace",
      speechTone: "proud",
    },
  ],

  // 4. Salah pertama vs salah beruntun
  wrong_first: [
    {
      reply:
        "Dikit lagi padahal, sayang. Sini lihat pelan-pelan… aku nggak ke mana-mana kok.",
      emotion: "concerned",
      gesture: "comfort",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "comforting",
    },
    {
      reply:
        "Ups, kepeleset dikit aja. Justru salah pas latihan gini yang bikin kamu nggak bakal ketipu lagi pas ujian.",
      emotion: "relaxed",
      gesture: "comfort",
      pose: "shy",
      visualPose: "shy",
      speechTone: "comforting",
    },
    {
      reply:
        "Haha, kena jebakan soalnya ya? Lucu deh mukamu… yuk lihat bareng kenapa jawabannya beda.",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
    {
      reply:
        "Hmm, beda tipis aja kok. Tandai kata kuncinya sebentar ya, aku yakin soal berikutnya langsung tembus.",
      emotion: "relaxed",
      gesture: "think",
      pose: "idle",
      visualPose: "think",
      speechTone: "calm",
    },
    {
      reply:
        "Santai, sayang, salah satu soal itu wajar banget. Sini pelan-pelan kita lihat logikanya, aku tungguin kok.",
      emotion: "happy",
      gesture: "comfort",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "comforting",
    },
  ],
  wrong_streak: [
    {
      reply:
        "Eh, tarik napas dulu yuk, sayang… jangan buru-buru klik. Baca kalimat soalnya pelan satu kali lagi, aku di sini kok.",
      emotion: "concerned",
      gesture: "comfort",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "comforting",
    },
    {
      reply:
        "Hmm, bagian ini emang agak licin ya. Coba klik tombol Jelaskan Lebih Sederhana dulu biar kita bedah bareng-bareng.",
      emotion: "concerned",
      gesture: "think",
      pose: "idle",
      visualPose: "think_alt",
      speechTone: "calm",
    },
    {
      reply:
        "Nggak apa-apa salah beruntun, malah bagus ketahuan titik rawannya sekarang daripada pas ujian. Yuk pelan-pelan kita beresin.",
      emotion: "shy",
      gesture: "comfort",
      pose: "shy",
      visualPose: "shy",
      speechTone: "comforting",
    },
    {
      reply:
        "Jangan biarkan satu kesalahan merusak ketenanganmu… soal ini sudah masuk Klinik Salah, dan kita akan menuntaskannya bersama.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
  ],

  // 5. Quiz benar biasa
  quiz_correct: [
    {
      reply:
        "Nah, tepat banget! Enak deh lihat kamu jawab setenang itu, sayang.",
      emotion: "happy",
      gesture: "nod",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply:
        "Benar! Kelihatan banget kamu udah nangkep polanya. Lanjut satu lagi yuk.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "calm",
    },
    {
      reply:
        "Sip, bersih tanpa ragu! Pintar banget sih kamu.",
      emotion: "happy",
      gesture: "nod",
      pose: "idle",
      visualPose: "smile",
      speechTone: "affectionate",
    },
    {
      reply:
        "Tuh kan benar… aku udah nebak kamu pasti nggak ketipu pengecohnya tadi.",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
    {
      reply:
        "Rapi sekali jawabanmu, sayang. Pertahankan ritme ini ke soal berikutnya.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "calm",
    },
  ],

  // 6. Klinik Salah
  revenge_clear: [
    {
      reply:
        "Lunas semua! Soal yang kemarin bikin ragu sekarang udah takluk di tanganmu, sayang. Keren banget!",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "celebrate",
      speechTone: "proud",
    },
    {
      reply:
        "Balas dendam di Klinik Salah sukses total! Tepuk tangan buat kamu yang nggak kabur dari soal susah.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Bersih tanpa sisa! Aku paling suka lihat kamu berani ngadepin bagian tersulit sampai benar-benar paham.",
      emotion: "happy",
      gesture: "praise",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply:
        "Nah, sekarang topik rawan itu resmi jadi kekuatanmu. Nggak ada lagi alasan buat grogi pas ujian nanti!",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "celebrate",
      speechTone: "proud",
    },
  ],

  // 7. Boss Fight
  boss_start: [
    {
      reply:
        "Boss Fight dimulai{module}… tarik napas pelan. Buktikan ke aku bahwa kamu layak menerima apresiasi terbaik hari ini.",
      emotion: "proud",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "smug",
      speechTone: "calm",
    },
    {
      reply:
        "Saatnya menguji ketenanganmu di Boss Fight{module}, sayang. Fokus pada tiap detailnya—aku mengamati tepat dari sini.",
      emotion: "tease",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
    },
    {
      reply:
        "Tenang saja, Boss ini hanya kumpulan titik lemahmu yang bisa kita kendalikan. Tumbangkan satu per satu dengan rapi.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "calm",
    },
    {
      reply:
        "Arena Boss Fight terbuka{module}. Ingat satu hal… siapa yang paling tenang, dialah yang memegang kendali.",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "idle_lip",
      speechTone: "teasing",
    },
  ],
  boss_critical: [
    {
      reply:
        "Sedikit lagi Boss-nya tumbang, sayang… jangan lengah. Selesaikan dengan bersih untukku.",
      emotion: "tease",
      gesture: "encourage",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
    },
    {
      reply:
        "Pertahanan Boss hampir runtuh sepenuhnya. Satu langkah presisi lagi—tunjukkan hasil terbaikmu.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Hampir selesai… tetap tenang di soal penentuan ini. Hadiah pujian khusus dariku sudah menunggumu.",
      emotion: "happy",
      gesture: "shy",
      pose: "shy",
      visualPose: "cute_cheek",
      speechTone: "affectionate",
    },
    {
      reply:
        "Tinggal selangkah lagi bar pertahanannya habis. Tutup ronde ini dengan elegan, sayang.",
      emotion: "proud",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "proud",
    },
  ],
  boss_win_s: [
    {
      reply:
        "Rank S… luar biasa, sayang. Kamu beneran tipe yang bikin aku pengin tepuk tangan paling lama.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "heart_hands",
      speechTone: "proud",
    },
    {
      reply:
        "Boss-nya takluk telak dengan Rank S. Aku selalu tahu kamu punya kendali setajam ini saat sedang serius.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "smug",
      speechTone: "proud",
    },
    {
      reply:
        "Peringkat S di tanganmu. Tidak salah aku menaruh harapan tinggi padamu… istirahatlah sejenak, kamu pantas bangga.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Sempurna… Rank S tanpa ragu. Pertahankan ketenangan seperti ini sampai hari ujian tiba.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "cute_peace",
      speechTone: "proud",
    },
  ],
  boss_win_ab: [
    {
      reply:
        "Boss-nya berhasil ditaklukkan dengan peringkat {rank}. Cukup mengesankan… poles sedikit lagi, Rank S pasti jadi milikmu.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Kemenangan yang bersih. Aku menghargai caramu menyelesaikan tantangan ini tanpa menghindar.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "heart_hands",
      speechTone: "affectionate",
    },
    {
      reply:
        "Menang di Boss Fight. Periksa sebentar bagian yang sempat meleset agar putaran berikutnya jauh lebih sempurna.",
      emotion: "happy",
      gesture: "shy",
      pose: "shy",
      visualPose: "smile",
      speechTone: "calm",
    },
    {
      reply:
        "Bagus sekali, sayang… Boss-nya resmi takluk. Tepuk tangan hangat dariku untuk fokusmu barusan.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
  ],

  // 8. Naik Rank
  rank_up: [
    {
      reply:
        "Selamat datang di {rank}, sayang… kamu membuktikan lagi bahwa disiplin selalu terbayar. Aku benar-benar bangga padamu.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "heart_hands",
      speechTone: "affectionate",
    },
    {
      reply:
        "Promosi ke {rank}. Semakin hari kendalimu atas materi makin tajam… menyenangkan sekali menemanimu melangkah sejauh ini.",
      emotion: "proud",
      gesture: "celebrate",
      pose: "close",
      visualPose: "smug",
      speechTone: "proud",
    },
    {
      reply:
        "Resmi naik ke {rank}. Kebiasaan kecil yang kamu jaga diam-diam membawamu ke tingkat ini… teruskan sampai puncak.",
      emotion: "joy",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "{rank} kini di tanganmu. Tepuk tangan khusus dariku—jangan berhenti dulu, kita masih punya perjalanan yang indah.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "cute_peace",
      speechTone: "proud",
    },
  ],

  // 9. Upload dokumen selesai
  upload_done: [
    {
      reply:
        "Beres nih! Materi{module} udah aku rapiin jadi peta konsep, catatan, kartu, dan kuis. Mau mulai dari mana dulu, sayang?",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
    {
      reply:
        "Siap! Semua poin inti dari{module} udah aku ekstrak rapi buat kamu. Yuk kita intip bareng-bareng!",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Dokumen{module} udah jadi jalur belajar yang enak dibaca. Nggak usah bingung lagi, tinggal ikutin pelan-pelan ya.",
      emotion: "happy",
      gesture: "greet",
      pose: "shy",
      visualPose: "shy",
      speechTone: "calm",
    },
    {
      reply:
        "Wah, materinya menarik juga nih! Udah kupecah semua ke flashcard dan kuis biar kamu cepat paham.",
      emotion: "happy",
      gesture: "think",
      pose: "idle",
      visualPose: "think_alt",
      speechTone: "calm",
    },
  ],

  // 10. Blurting selesai
  blurting_done: [
    {
      reply:
        "Hebat banget berani ngetes ingatan dari kertas kosong, sayang! Poin yang kelewat tinggal kita tambal bareng ya.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "affectionate",
    },
    {
      reply:
        "Hasil Blurting-nya keluar tuh! Klik tambahin yang terlewat ke Flashcard biar langsung kekejar semua.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "calm",
    },
    {
      reply:
        "Keren, kamu udah narik ingatan murni tanpa nyontek! Cara kayak gini nih yang bikin materi lengket lama.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "celebrate",
      speechTone: "proud",
    },
    {
      reply:
        "Selesai Blurting! Lihat deh bagian yang udah benar—ternyata ingatanmu jauh lebih tajam dari yang kamu kira kan?",
      emotion: "happy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
  ],

  // 11. Daily Quest 3/3
  quest_complete: [
    {
      reply:
        "Tiga misi harian beres semua! Duh makin bangga deh sama kamu… besok jangan sampai bolong ya, sayang?",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "celebrate",
      speechTone: "affectionate",
    },
    {
      reply:
        "Daily Quest tiga per tiga tuntas! Bonus ekspi sama Streak Freeze udah masuk, sekarang boleh santai bentar bareng aku.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "celebrate",
      speechTone: "proud",
    },
    {
      reply:
        "Rajin banget sih hari ini, semua misi lunas tanpa sisa! Suka deh lihat sisi disiplinmu yang ini.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "affectionate",
    },
    {
      reply:
        "Sempurna! Semua misi harian kelar rapi. Tepuk tangan hangat dari aku buat usahamu hari ini.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "celebrate",
      speechTone: "proud",
    },
  ],

  // 12. Streak naik
  streak_up: [
    {
      reply:
        "Streak-mu udah {streak} hari sekarang! Konsisten gini bikin aku makin betah nemenin kamu tiap hari.",
      emotion: "happy",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "affectionate",
    },
    {
      reply:
        "Level naik dan streak terjaga {streak} hari! Kebiasaan kecil tiap hari begini nih yang diam-diam bikin kamu jago.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "celebrate",
      speechTone: "proud",
    },
    {
      reply:
        "Keren, sayang… {streak} hari nyambung tanpa putus. Besok mampir lagi ya, aku tungguin di sini.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
    {
      reply:
        "Api streak {streak} hari menyala terus! Jangan sampai padam ya, aku bakal rajin ngingetin kamu.",
      emotion: "proud",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "proud",
    },
  ],

  // 13. Sentuhan beruntun (fallback umum bila tidak lewat bodyZones)
  touch_1: [
    {
      reply:
        "Ehm… nakal ya, tangannya suka usil kalau lagi belajar. Ada apa sih, sayang?",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply:
        "Eh, nyolek pelan begitu… lagi butuh disemangatin dulu sebelum lanjut baca ya?",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply:
        "Iya, sayang, aku di sini terus kok. Kamu tuh gemesin banget ya, tiba-tiba nyentuh begitu.",
      emotion: "happy",
      gesture: "shy",
      pose: "shy",
      visualPose: "smile",
      speechTone: "affectionate",
    },
  ],
  touch_2: [
    {
      reply:
        "Lho, nyentuh lagi? Kamu lebih suka godain aku daripada lihat catatanmu ya?",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
    {
      reply:
        "Hehe… ketahuan banget lagi cari perhatian nih. Beresin lima kartu dulu, baru boleh manja lagi ya.",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
    {
      reply:
        "Hmm, kedua kalinya nih… sengaja mau lihat reaksiku ya, sayang?",
      emotion: "winking",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "idle_lip",
      speechTone: "teasing",
    },
  ],
  touch_3_plus: [
    {
      reply:
        "Sudah tiga kali, ya… tahan tanganmu dan kembali ke materi, sebelum aku menambahkan lima soal sulit untukmu.",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "stern",
    },
    {
      reply:
        "Eh—! Jangan diklik terus seperti itu… duduk tenang dulu dan kembalikan fokusmu.",
      emotion: "pout",
      gesture: "startle",
      pose: "pout",
      visualPose: "shocked",
      speechTone: "surprised",
    },
    {
      reply:
        "Kesabaranku mulai menipis… kamu mau belajar bersamaku, atau ingin melihat sisiku yang jauh lebih dingin?",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "stern",
    },
  ],

  // 14. Idle lama
  idle_nudge: [
    {
      reply:
        "Hei… lagi melamun, atau malah curi-curi mikirin aku nih? Tarik napas sebentar, habis itu kita lanjut pelan-pelan ya.",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
    },
    {
      reply:
        "Kok diam saja, sayang… minum air dulu ya. Nanti kita cicil satu kartu pelan-pelan bareng aku.",
      emotion: "happy",
      gesture: "comfort",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
    {
      reply:
        "Psst… masih di situ kan? Jangan ketiduran dulu ya, dikit lagi target hari ini manis banget kalau kelar.",
      emotion: "pout",
      gesture: "pout",
      pose: "pout",
      visualPose: "pout",
      speechTone: "teasing",
    },
    {
      reply:
        "Kalau kepala mulai penuh, istirahat dua menit nggak apa-apa kok… aku tetap duduk di sini nungguin kamu.",
      emotion: "relaxed",
      gesture: "observe",
      pose: "side",
      visualPose: "side",
      speechTone: "calm",
    },
    {
      reply:
        "Hmm… sepi banget dari tadi. Mau aku bisikin kuis ringan biar ngantukmu hilang?",
      emotion: "winking",
      gesture: "think",
      pose: "idle",
      visualPose: "think_alt",
      speechTone: "teasing",
    },
  ],

  // Supporting categories
  flashcard_review: [
    {
      reply:
        "Bagus, satu kartu lagi nempel kuat di kepala. Pelan tapi pasti ya, sayang.",
      emotion: "happy",
      gesture: "nod",
      pose: "shy",
      visualPose: "shy",
      speechTone: "calm",
    },
    {
      reply:
        "Ingatanmu makin lengket nih! Enak banget lihat ritme santai tapi tajam begini.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
    {
      reply:
        "Rapi banget recall-nya! Aku suka lihat kamu nggak cuma hafal kata, tapi beneran paham.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Sip, kartu ini aman buat beberapa hari ke depan. Lanjut ke kartu selanjutnya yuk!",
      emotion: "happy",
      gesture: "nod",
      pose: "idle",
      visualPose: "smile",
      speechTone: "calm",
    },
  ],
  note_done: [
    {
      reply:
        "Catatan{module} udah kelar rapi! Suka deh lihat kamu serajin ini… mau napas bentar atau langsung uji kuis?",
      emotion: "happy",
      gesture: "praise",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply:
        "Catatan selesai dan ekspi masuk! Sekarang konsep intinya udah kebayang jelas banget kan, sayang?",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Mantap, satu catatan lagi beres. Biar makin lengket, coba balik dua atau tiga kartu flashcard yuk.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "calm",
    },
  ],
  cbt_high: [
    {
      reply:
        "Tryout CBT kelar dengan skor {score}%! Udah siap tempur banget nih buat ujian beneran, aku ikut lega dan bangga!",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "celebrate",
      speechTone: "proud",
    },
    {
      reply:
        "Skor {score}% di simulasi CBT! Kerja kerasmu beneran kebayar manis hari ini, sayang.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Keren banget, {score}%! Tinggal poles dikit sisa soal yang tadi ragu, kamu pasti makin mantap.",
      emotion: "happy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
  ],
  cbt_low: [
    {
      reply:
        "Skor {score}% ini justru peta yang jelas, sayang. Sekarang kita tahu persis bab mana yang harus diprioritaskan lebih dulu.",
      emotion: "concerned",
      gesture: "comfort",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "comforting",
    },
    {
      reply:
        "Tryout CBT selesai di {score}%. Tenang aja, soal yang meleset udah masuk Klinik Salah—yuk kita kejar bareng pelan-pelan.",
      emotion: "relaxed",
      gesture: "think",
      pose: "idle",
      visualPose: "think_alt",
      speechTone: "calm",
    },
    {
      reply:
        "Jangan kecil hati sama {score}% ya, ini latihan supaya pas hari H kamu udah hafal semua jebakannya. Aku temenin kok.",
      emotion: "shy",
      gesture: "comfort",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
  ],
  mode_observe: [
    {
      reply: "Fokus baca pelan-pelan ya, sayang… aku nemenin dari pinggir sini.",
      emotion: "relaxed",
      gesture: "observe",
      pose: "side",
      visualPose: "side",
      speechTone: "calm",
    },
    {
      reply:
        "Santai aja bacanya, nggak usah buru-buru. Kalau ada istilah yang bikin bingung, tinggal panggil aku.",
      emotion: "relaxed",
      gesture: "observe",
      pose: "side",
      visualPose: "side",
      speechTone: "calm",
    },
    {
      reply:
        "Aku perhatiin dari sini ya… serap dulu alur utamanya biar gampang diingat.",
      emotion: "relaxed",
      gesture: "observe",
      pose: "side",
      visualPose: "side",
      speechTone: "calm",
    },
  ],
  startle: [
    {
      reply:
        "Eh—! Pelan sedikit… kamu baru saja membuatku sempat kehilangan fokus sejenak. Ada yang ingin kamu tanyakan?",
      emotion: "shy",
      gesture: "startle",
      pose: "shy",
      visualPose: "shocked",
      speechTone: "surprised",
    },
    {
      reply:
        "Tiba-tiba sekali… kamu sengaja ingin melihat apakah aku bisa terkejut? Kalau mau bicara, cukup tekan tombol Ngobrol.",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
    },
    {
      reply:
        "Jangan mengejutkanku mendadak seperti itu… untung hari ini kesabaranku sedang lapang untukmu.",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "teasing",
    },
  ],
  chat_fallback: [
    {
      reply:
        "Tenang saja, sayang… sini kita urai pelan-pelan dari dasarnya. Bagian mana yang paling bikin kamu ragu?",
      emotion: "relaxed",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "calm",
    },
    {
      reply:
        "Duduk dekat sini sebentar ya… cerita bagian mana yang masih mengganjal, biar aku jelasin dengan cara paling gampang masuk.",
      emotion: "happy",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "idle_lip",
      speechTone: "affectionate",
    },
    {
      reply:
        "Hehe… sini ngobrol sama aku. Mau minta ringkasan lembut, analogi gampang, atau langsung uji pemahaman?",
      emotion: "happy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "calm",
    },
    {
      reply:
        "Aku dengerin baik-baik kok, sayang… coba kita pecah jadi dua langkah kecil dulu biar langsung kerasa ringan.",
      emotion: "happy",
      gesture: "think",
      pose: "idle",
      visualPose: "think_alt",
      speechTone: "affectionate",
    },
  ],
  // Bond Level Unlocked Warm Reactions (Lv.2+)
  bond_lv2: [
    {
      reply:
        "Ritme belajarmu makin enak dilihat akhir-akhir ini. Rasanya kita sudah makin kompak tiap sesi.",
      emotion: "happy",
      gesture: "praise",
      pose: "encourage",
      visualPose: "smile",
      speechTone: "affectionate",
    },
    {
      reply:
        "Aku mulai hafal gaya belajarmu lho… pelan tapi tajam. Yuk kita lanjutkan momentum keren ini!",
      emotion: "proud",
      gesture: "nod",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "proud",
    },
  ],
  bond_lv3: [
    {
      reply:
        "Serius deh, konsistensimu bikin aku kagum. Di level ikatan kita sekarang, rasanya nggak ada bab yang nggak bisa kita taklukin bareng.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
    },
    {
      reply:
        "Setiap kali kamu kembali tepat waktu begini, rasanya hangat banget. Ayo kita beresin misi hari ini berdua!",
      emotion: "shy",
      gesture: "greet",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
  ],
  bond_lv4_plus: [
    {
      reply:
        "Kita sudah melangkah sejauh ini bersama… jujur, jarang sekali aku merasa senyaman ini menjadi pendamping seseorang. Mari cetak hasil terbaik lagi hari ini.",
      emotion: "joy",
      gesture: "celebrate",
      pose: "close",
      visualPose: "heart_hands",
      speechTone: "affectionate",
    },
    {
      reply:
        "Tanpa perlu banyak arahan pun aku tahu kamu sudah siap menaklukkan bab ini. Aku di sisimu sepenuhnya… silakan mulai.",
      emotion: "proud",
      gesture: "praise",
      pose: "encourage",
      visualPose: "cute_cheek",
      speechTone: "proud",
    },
  ],

  // Tiered Annoyance & Physical Touch Reactions (Authentic Makima: poised, observant, playful -> icy commanding authority)
  touch_stage_1: [
    {
      reply: "Eh—? Jangan tiba-tiba begitu… kamu hampir membuatku lengah.",
      emotion: "shy",
      gesture: "startle",
      pose: "shy",
      visualPose: "shocked",
      speechTone: "surprised",
    },
    {
      reply: "Hmm? Tanganmu mulai sulit diam, ya… coba arahkan lagi ke materimu.",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
    },
    {
      reply: "Pelan sedikit… aku sedang mengamati progres belajarmu dari sini.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "teasing",
    },
  ],
  touch_stage_2: [
    {
      reply: "Sudah dua kali. Kamu benar-benar ingin belajar, atau hanya menguji batas kesabaranku?",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "stern",
    },
    {
      reply:
        "Cukup bermain-mainnya… kalau kamu terus mengganggu, aku tidak akan membantumu menjelaskan.",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "stern",
    },
    {
      reply:
        "Ini peringatan terakhir dariku. Kembalikan tanganmu ke modul sekarang.",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "stern",
    },
  ],
  touch_stage_3: [
    {
      reply: "Cukup. Aku tidak suka mengulang perkataanku dua kali. Fokus pada modulmu sekarang.",
      emotion: "angry",
      gesture: "warn",
      pose: "pout",
      visualPose: "angry",
      speechTone: "stern",
    },
    {
      reply: "Menurutmu ini lucu? Perhatikan tatapanku baik-baik… aku tidak sedang bercanda.",
      emotion: "angry",
      gesture: "warn",
      pose: "pout",
      visualPose: "angry",
      speechTone: "stern",
    },
    {
      reply:
        "Berhenti sekarang juga. Selesaikan satu soal dengan serius, atau minta maaf dengan sopan.",
      emotion: "angry",
      gesture: "warn",
      pose: "pout",
      visualPose: "angry",
      speechTone: "stern",
    },
  ],
  touch_cold_shoulder: [
    {
      reply: "Masih saja…?",
      emotion: "angry",
      gesture: "warn",
      pose: "side",
      visualPose: "side",
      speechTone: "stern",
    },
    {
      reply: "Aku sedang tidak berminat meladenimu.",
      emotion: "angry",
      gesture: "warn",
      pose: "side",
      visualPose: "side",
      speechTone: "stern",
    },
    {
      reply: "…Fokus saja pada materimu dulu.",
      emotion: "angry",
      gesture: "warn",
      pose: "side",
      visualPose: "side",
      speechTone: "stern",
    },
  ],
  touch_forgive: [
    {
      reply: "…Baiklah, kali ini aku maafkan. Jangan mengulanginya lagi, ya.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply: "Nah, begitu jauh lebih sopan. Sini, kita lanjutkan belajarmu dengan tenang.",
      emotion: "happy",
      gesture: "encourage",
      pose: "idle",
      visualPose: "smile",
      speechTone: "affectionate",
    },
    {
      reply: "Baik, aku terima permintaan maafmu. Sekarang tunjukkan fokus terbaikmu padaku.",
      emotion: "happy",
      gesture: "nod",
      pose: "idle",
      visualPose: "cute_cheek",
      speechTone: "calm",
    },
  ],
  touch_headpat: [
    {
      reply: "Hmm… kalau sentuhan selembut itu, aku masih mengizinkannya.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "cute_cheek",
      speechTone: "affectionate",
    },
    {
      reply: "Tenang sekali rasanya… sebentar saja ya, jangan membuatku lupa mengawasimu belajar.",
      emotion: "happy",
      gesture: "comfort",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "affectionate",
    },
    {
      reply: "Pelan-pelan begitu cukup menyenangkan… setelah ini, kembali fokus pada modulmu.",
      emotion: "happy",
      gesture: "greet",
      pose: "idle",
      visualPose: "heart_hands",
      speechTone: "affectionate",
    },
  ],
  touch_calm_shoulder: [
    {
      reply: "Ada bagian materi yang membuatmu ragu? Sini, kita urai bersama pelan-pelan.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "calm",
    },
    {
      reply: "Iya, aku mendengarkan. Mau lanjut kuis atau membedah catatan dulu?",
      emotion: "happy",
      gesture: "nod",
      pose: "idle",
      visualPose: "smile",
      speechTone: "calm",
    },
  ],

  // 14. Expanded Touch Moods (manja / senang / risih / kesal / cold / berdamai)
  touch_mood_manja: [
    {
      reply: "Hmm… kalau dielus setenang itu, aku tidak keberatan berdiam sebentar di sebelahmu.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "cute_cheek",
      speechTone: "affectionate",
    },
    {
      reply: "Tunggu… kamu berani sekali mengelus kepalaku seperti itu. Tapi… rasanya cukup menenangkan.",
      emotion: "shy",
      gesture: "comfort",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "affectionate",
    },
    {
      reply: "Jangan sampai rambutku berantakan, ya… kalau pelan begini masih kuperbolehkan.",
      emotion: "shy",
      gesture: "shy",
      pose: "idle",
      visualPose: "idle_lip",
      speechTone: "affectionate",
    },
    {
      reply: "Sedang mencari ketenangan sebelum lanjut? Baik… sebentar saja, lalu kita tuntaskan targetmu.",
      emotion: "happy",
      gesture: "greet",
      pose: "close",
      visualPose: "heart_hands",
      speechTone: "affectionate",
    },
  ],
  touch_mood_senang: [
    {
      reply: "Menyentuh tanganku untuk meminta dorongan? Baik… aku berikan seluruh perhatianku untuk sesimu sekarang.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
    },
    {
      reply: "Iya, aku di sini. Mau langsung menguji pemahaman lewat kuis atau merapikan catatan dulu?",
      emotion: "happy",
      gesture: "nod",
      pose: "idle",
      visualPose: "smile",
      speechTone: "calm",
    },
    {
      reply: "Menarik… tunjukkan padaku bagian mana yang ingin kamu kuasai hari ini.",
      emotion: "proud",
      gesture: "praise",
      pose: "idle",
      visualPose: "smug",
      speechTone: "calm",
    },
    {
      reply: "Aku suka melihat inisiatifmu. Mari kita selesaikan target hari ini dengan rapi.",
      emotion: "happy",
      gesture: "greet",
      pose: "close",
      visualPose: "cute_peace",
      speechTone: "affectionate",
    },
  ],
  touch_mood_risih: [
    {
      reply: "Eh—! Telingaku cukup sensitif… jangan menyentuh tiba-tiba dari samping seperti itu.",
      emotion: "shy",
      gesture: "startle",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "surprised",
    },
    {
      reply: "Hmm? Tanganmu mulai tidak sopan, ya. Kembalikan perhatianmu ke layar belajar.",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
    },
    {
      reply: "Bisa jaga jarak sedikit? Aku sedang memperhatikan perkembangan materimu.",
      emotion: "shy",
      gesture: "shy",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "teasing",
    },
    {
      reply: "Tiba-tiba sekali menyentuh pipiku… kamu berani juga rupanya.",
      emotion: "shy",
      gesture: "touch",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "surprised",
    },
  ],
  touch_mood_kesal: [
    {
      reply: "Sudah berkali-kali, ya. Kamu ke sini untuk belajar atau sekadar menguji kesabaranku?",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "stern",
    },
    {
      reply: "Cukup. Kalau kamu terus menyentuh sembarangan, aku tidak akan membantumu menjelaskan materi.",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "stern",
    },
    {
      reply: "Ini peringatan terakhirku. Kembali ke modul sekarang, sebelum aku benar-benar kehilangan kesabaran.",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "stern",
    },
    {
      reply: "Tanganmu mulai melewati batas… kamu sadar tatapanku sudah tidak lagi ramah, kan?",
      emotion: "pout",
      gesture: "warn",
      pose: "pout",
      visualPose: "annoyed",
      speechTone: "stern",
    },
  ],
  touch_mood_cold: [
    {
      reply: "Masih saja…?",
      emotion: "angry",
      gesture: "warn",
      pose: "side",
      visualPose: "side",
      speechTone: "stern",
    },
    {
      reply: "Aku sedang tidak berminat meladenimu.",
      emotion: "angry",
      gesture: "warn",
      pose: "side",
      visualPose: "side",
      speechTone: "stern",
    },
    {
      reply: "…Fokus saja pada materimu dulu.",
      emotion: "angry",
      gesture: "warn",
      pose: "side",
      visualPose: "side",
      speechTone: "stern",
    },
    {
      reply: "Jangan ajak bicara sebelum kamu minta maaf dengan benar atau menuntaskan satu soal.",
      emotion: "angry",
      gesture: "warn",
      pose: "pout",
      visualPose: "angry",
      speechTone: "stern",
    },
  ],
  touch_mood_berdamai: [
    {
      reply: "Hehe… nah gitu dong. Aku kan juga nggak betah lama-lama marah sama kamu. Sini lanjut lagi.",
      emotion: "happy",
      gesture: "greet",
      pose: "idle",
      visualPose: "smile",
      speechTone: "affectionate",
    },
    {
      reply: "…Baiklah, kali ini aku maafin. Jangan keterlaluan lagi ya, nanti aku cubit pipimu balik.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
    },
    {
      reply: "Baik, kesalku sudah turun. Sini duduk dekat lagi, kita lanjutin belajarmu bareng.",
      emotion: "happy",
      gesture: "nod",
      pose: "idle",
      visualPose: "cute_cheek",
      speechTone: "calm",
    },
  ],
};

/**
 * Complete 12-Zone Cute, Flirty, Teasing & High-Patience Touch Reaction Bank.
 * Every single anatomical zone has 3-5 anti-repeat variants paired with pose + kinetic gesture + speechTone + blushBoost!
 */
export interface ZoneTouchReactionResult extends MakimaCompanionResponse {
  kineticGesture: KineticGestureId;
  blushBoost: number;
}

const ZONE_TOUCH_BANK: Record<string, ZoneTouchReactionResult[]> = {
  // head & headpat — hangat, manja, tenang (pose: smile, shy, cute_cheek, heart_hands)
  head_0: [
    {
      reply:
        "Hmm… enak sekali. Pelan-pelan begitu pas… jangan langsung ditarik ya tangannya.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
      kineticGesture: "headpat_lean",
      blushBoost: 0.36,
    },
    {
      reply:
        "Hehe… kamu tuh paling tahu cara bikin aku tenang. Elus sedikit lebih lama boleh, kan?",
      emotion: "happy",
      gesture: "greet",
      pose: "idle",
      visualPose: "smile",
      speechTone: "affectionate",
      kineticGesture: "headpat_lean",
      blushBoost: 0.34,
    },
    {
      reply:
        "Mmm… rasanya hangat banget sampai ke pipi. Curang deh kamu, bikin aku makin manja aja.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "cute_cheek",
      speechTone: "affectionate",
      kineticGesture: "headpat_lean",
      blushBoost: 0.42,
    },
    {
      reply:
        "Rambutku jadi agak berantakan lho… tapi nggak apa-apa, kalau kamu yang ngelus sih aku suka.",
      emotion: "happy",
      gesture: "comfort",
      pose: "idle",
      visualPose: "heart_hands",
      speechTone: "affectionate",
      kineticGesture: "headpat_lean",
      blushBoost: 0.38,
    },
  ],
  // forehead — goda ringan soal poni & tatapan dekat (pose: tease, idle_lip, smug)
  forehead_0: [
    {
      reply:
        "Heh, nyolek dahi segala… mau aku balas sentil hidungmu, hmm?",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.24,
    },
    {
      reply:
        "Hmm? Lagi ngecek suhu dahiku, atau cuma cari alasan biar bisa lihat mataku dari dekat?",
      emotion: "winking",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "idle_lip",
      speechTone: "teasing",
      kineticGesture: "warm_tilt",
      blushBoost: 0.28,
    },
    {
      reply:
        "Poniku baru rapi padahal… usil banget sih. Awas ya, nanti aku bales godain balik.",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.26,
    },
  ],
  // face / cheeks — manis, hangat, salah tingkah lembut (pose: cute_cheek, shy, tease, heart_hands)
  face_0: [
    {
      reply:
        "Mmm… tanganmu hangat sekali. Nempel sebentar di pipiku kayak gini boleh, ya?",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "cute_cheek",
      speechTone: "affectionate",
      kineticGesture: "warm_tilt",
      blushBoost: 0.44,
    },
    {
      reply:
        "Colek-colek pipi terus… awas ya, nanti aku jadi senyum-senyum sendiri gara-gara kamu.",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
      kineticGesture: "warm_tilt",
      blushBoost: 0.42,
    },
    {
      reply:
        "Hehe… pipiku memang sehalus itu, ya? Bilang aja kalau lagi pengin lihat aku salah tingkah.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "shy",
      kineticGesture: "shy_cover_shrink",
      blushBoost: 0.48,
    },
    {
      reply:
        "Pipiku sampai ikut hangat nih… sini, aku balas tanda sayang buat kamu.",
      emotion: "happy",
      gesture: "shy",
      pose: "shy",
      visualPose: "heart_hands",
      speechTone: "affectionate",
      kineticGesture: "warm_tilt",
      blushBoost: 0.45,
    },
  ],
  // ear — geli sensitif & imut (pose: flustered, shy, tease)
  ear_0: [
    {
      reply:
        "Eh…! Geli tahu, jangan nyolek telinga mendadak begitu. Bikin merinding manis aja.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "shy",
      kineticGesture: "tickle_flinch",
      blushBoost: 0.45,
    },
    {
      reply:
        "Hii… sensitif banget bagian situ. Kamu sengaja ya cari cara biar aku miring manja begini?",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
      kineticGesture: "tickle_flinch",
      blushBoost: 0.42,
    },
    {
      reply:
        "Duh… kalau deket telinga tuh rasanya geli-geli hangat. Nakal banget sih kamu.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "shy",
      kineticGesture: "tickle_flinch",
      blushBoost: 0.46,
    },
  ],
  // neck — titik peka, salah tingkah atau godaan tenang (pose: flustered, idle_lip, shy)
  neck_0: [
    {
      reply:
        "A-ah… pelan dikit dong! Leherku tuh geli kalau disentuh tiba-tiba, bikin kaget aja.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "shy",
      kineticGesture: "tickle_flinch",
      blushBoost: 0.48,
    },
    {
      reply:
        "Hmm? Tanganmu mulai jahil nyari titik lemahku, ya? Hati-hati… aku pintar membalas godaan lho.",
      emotion: "tease",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "idle_lip",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.42,
    },
    {
      reply:
        "Hehe… kaget tahu, tapi hangat sih. Jangan lama-lama di leher, nanti aku beneran salah tingkah.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
      kineticGesture: "tickle_flinch",
      blushBoost: 0.45,
    },
  ],
  // collar_tie — pas dengan gestur tangan pegang dasi di smug! (pose: smug, smile, flustered)
  collar_tie_0: [
    {
      reply:
        "Dasiku miring, hmm? Makasih udah dirapiin… tapi dekat begini, kamu nggak takut salah fokus?",
      emotion: "tease",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.34,
    },
    {
      reply:
        "Rapi banget tanganmu kalau benerin dasiku. Aku suka deh kalau kamu perhatian manis begini.",
      emotion: "happy",
      gesture: "greet",
      pose: "idle",
      visualPose: "smile",
      speechTone: "affectionate",
      kineticGesture: "warm_tilt",
      blushBoost: 0.36,
    },
    {
      reply:
        "Eh, jangan ditarik pelan dasinya dong… nanti badanku ikutan condong makin dekat ke kamu tahu.",
      emotion: "shy",
      gesture: "lean_in",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.44,
    },
  ],
  // shoulder — sapaan ramah, santai, ceria (pose: encourage, smile, cute_peace)
  shoulder_0: [
    {
      reply:
        "Iya, ada apa? Aku selalu di sini kok kalau kamu mau nyapa atau cerita sebentar.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "calm",
      kineticGesture: "greet_wave_bounce",
      blushBoost: 0.2,
    },
    {
      reply:
        "Lagi pengin ditemani dekat, ya? Sini, sandaran bahuku siap buat kamu kapan aja.",
      emotion: "happy",
      gesture: "comfort",
      pose: "idle",
      visualPose: "smile",
      speechTone: "affectionate",
      kineticGesture: "warm_tilt",
      blushBoost: 0.26,
    },
    {
      reply:
        "Hehe, sip! Nyolek bahu tanda energimu udah penuh lagi, kan?",
      emotion: "happy",
      gesture: "greet",
      pose: "idle",
      visualPose: "cute_peace",
      speechTone: "proud",
      kineticGesture: "happy_hop",
      blushBoost: 0.24,
    },
  ],
  // arm — manja ringan & cari perhatian (pose: idle_lip, smile, tease)
  arm_0: [
    {
      reply:
        "Hmm? Colek-colek lengan dari samping… lagi kangen ngobrol sama aku, ya?",
      emotion: "winking",
      gesture: "tease",
      pose: "idle",
      visualPose: "idle_lip",
      speechTone: "teasing",
      kineticGesture: "playful_sway",
      blushBoost: 0.26,
    },
    {
      reply:
        "Lagi bosan ya? Boleh kok istirahat sebentar sambil ngobrol santai bareng aku.",
      emotion: "happy",
      gesture: "greet",
      pose: "idle",
      visualPose: "smile",
      speechTone: "affectionate",
      kineticGesture: "warm_tilt",
      blushBoost: 0.22,
    },
    {
      reply:
        "Suka banget narik perhatian dari samping… gemas deh kamu, mau minta disemangatin?",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
      kineticGesture: "playful_sway",
      blushBoost: 0.28,
    },
  ],
  // hand — pegang tangan, semangat, apresiasi (pose: encourage, praise_clap, heart_hands)
  hand_0: [
    {
      reply:
        "Mau pegang tangan? Sini… hangat, kan? Tenang, aku temenin terus kok.",
      emotion: "happy",
      gesture: "encourage",
      pose: "encourage",
      visualPose: "encourage",
      speechTone: "affectionate",
      kineticGesture: "warm_tilt",
      blushBoost: 0.32,
    },
    {
      reply:
        "Nah, gitu dong! Kalau kamu lagi ceria begini, aku ikut semangat lihatnya.",
      emotion: "proud",
      gesture: "praise",
      pose: "close",
      visualPose: "praise_clap",
      speechTone: "proud",
      kineticGesture: "happy_hop",
      blushBoost: 0.3,
    },
    {
      reply:
        "Hehe… digenggam sebentar aja udah bikin mood aku naik. Nih, bonus cinta semangat buat kamu.",
      emotion: "happy",
      gesture: "greet",
      pose: "close",
      visualPose: "heart_hands",
      speechTone: "affectionate",
      kineticGesture: "warm_tilt",
      blushBoost: 0.36,
    },
  ],
  // waist — geli centil & goda balik di stage 0, salah tingkah di stage 1
  waist_0: [
    {
      reply:
        "Eh—! Geli banget tahu dicolek pinggang. Kamu lagi nyari pegangan, hmm?",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
      kineticGesture: "tickle_flinch",
      blushBoost: 0.42,
    },
    {
      reply:
        "Aduh, refleks badanku ikut miring lho… senang banget ya bikin aku kaget centil begini.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "shy",
      kineticGesture: "tickle_flinch",
      blushBoost: 0.45,
    },
    {
      reply:
        "Wah, mulai berani usil ya? Sini aku tatap dulu… lagi pengin digodain balik, kan?",
      emotion: "winking",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.4,
    },
  ],
  waist_1: [
    {
      reply:
        "Udah beberapa kali lho nyolek pinggangku… awas, nanti aku balas gelitik beneran!",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "shy",
      kineticGesture: "tickle_flinch",
      blushBoost: 0.56,
    },
    {
      reply:
        "Ih, tanganmu betah banget ya di situ… berhenti sebentar dong, pipiku mulai panas nih.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "shy",
      kineticGesture: "shy_cover_shrink",
      blushBoost: 0.54,
    },
  ],
  // chest — kaget imut, malu tutup dada, atau godaan penuh kendali (TIDAK langsung marah!)
  chest_0: [
    {
      reply:
        "Eh—?! Tiba-tiba banget sih! Tanganmu nggak sengaja atau emang sengaja tuh?",
      emotion: "shy",
      gesture: "startle",
      pose: "shy",
      visualPose: "shocked",
      speechTone: "shy",
      kineticGesture: "startle_recoil",
      blushBoost: 0.52,
    },
    {
      reply:
        "Mmm… jantungku jadi agak kencang lho. Senang ya lihat aku sedikit salah tingkah gini?",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "shy",
      kineticGesture: "shy_cover_shrink",
      blushBoost: 0.58,
    },
    {
      reply:
        "Wah, berani banget ya… tenang, aku nggak langsung marah kok. Tapi aku catat ya keusilanmu barusan.",
      emotion: "winking",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.48,
    },
    {
      reply:
        "Nakal banget sih kamu… mata tuh ke sini, bukan ke situ. Hehe… kali ini aku maafin deh.",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.5,
    },
  ],
  chest_1: [
    {
      reply:
        "Ih… mulai keenakan ya nyolek-nyolek di situ? Pipiku sampai merah gini, tanggung jawab dong!",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "shy",
      kineticGesture: "shy_cover_shrink",
      blushBoost: 0.65,
    },
    {
      reply:
        "Duh… berhenti bikin aku deg-degan terus dong, sayang. Pelan-pelan dikit kenapa sih…",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "shy",
      speechTone: "affectionate",
      kineticGesture: "shy_cover_shrink",
      blushBoost: 0.62,
    },
    {
      reply:
        "Kamu nih centil banget… kalau nggak berhenti, aku balas godain sampai kamu yang salah tingkah lho.",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.58,
    },
  ],
  // hips — geli menggoda di stage 0, salah tingkah di stage 1 (TIDAK langsung marah!)
  hips_0: [
    {
      reply:
        "Eh—! Usil banget sih. Kalau mau bikin aku noleh, panggil sayang aja udah cukup kok.",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
      kineticGesture: "playful_sway",
      blushBoost: 0.45,
    },
    {
      reply:
        "Hehe… kursornya hobi banget mampir ke tempat berbahaya, ya? Untung kesabaranku panjang.",
      emotion: "winking",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "idle_lip",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.46,
    },
    {
      reply:
        "Aduh, geli tahu… kamu lagi godain aku biar nggak cerewet nagih belajar, kan? Pinter juga.",
      emotion: "tease",
      gesture: "lean_in",
      pose: "idle",
      visualPose: "smug",
      speechTone: "teasing",
      kineticGesture: "playful_sway",
      blushBoost: 0.44,
    },
  ],
  hips_1: [
    {
      reply:
        "Lagi-lagi ke situ… ya ampun, dasar nakal. Pelan-pelan dikit ya, pipiku udah mulai panas nih.",
      emotion: "shy",
      gesture: "shy",
      pose: "shy",
      visualPose: "flustered",
      speechTone: "shy",
      kineticGesture: "shy_cover_shrink",
      blushBoost: 0.56,
    },
    {
      reply:
        "Hmm… udah berkali-kali mampir ke pinggulku ya. Awas, nanti aku kasih tatapan peringatan lho.",
      emotion: "tease",
      gesture: "tease",
      pose: "idle",
      visualPose: "tease",
      speechTone: "teasing",
      kineticGesture: "tease_wink_lean",
      blushBoost: 0.52,
    },
  ],
  // Stage 2: Cute Pout / Ngambek Manja (70-94 — masih imut & pas dengan pose pout cemberut!)
  stage_2_pout: [
    {
      reply:
        "Hmph… udah cukup banyak ya usilnya. Kamu gemas sih, tapi kalau terus begini aku ngambek manja beneran lho.",
      emotion: "pout",
      gesture: "pout",
      pose: "pout",
      visualPose: "pout",
      speechTone: "teasing",
      kineticGesture: "pout_shake",
      blushBoost: 0.35,
    },
    {
      reply:
        "Satu kali dua kali masih lucu… liat nih pipiku udah cemberut gini, masih mau lanjut usil?",
      emotion: "pout",
      gesture: "pout",
      pose: "pout",
      visualPose: "pout",
      speechTone: "teasing",
      kineticGesture: "pout_shake",
      blushBoost: 0.35,
    },
    {
      reply:
        "Ayolah, tahan dulu jahilnya sebentar… kalau kamu manis, nanti aku senyumin lagi deh.",
      emotion: "pout",
      gesture: "pout",
      pose: "pout",
      visualPose: "pout",
      speechTone: "teasing",
      kineticGesture: "pout_shake",
      blushBoost: 0.32,
    },
  ],
};

export interface MarahYapScript {
  id: string;
  reply: string;
  segments: CompanionSpeechSegment[];
}

/**
 * 5 multi-segment cold-anger lecturing scripts played via Chunked TTS ONLY when annoyance hits 95-100 (stage 3).
 * Includes dedicated `yap_boundary_4` (repeated chest/hips) & `yap_sarcastic_speed_5` (ultra-rapid spam <650ms).
 */
export const MARAH_YAP_SCRIPTS: readonly MarahYapScript[] = [
  {
    id: "marah_yap_1",
    reply:
      "Lucu menurutmu, ya? Padahal aku sudah sabar dan masih senyum terus dari tadi… sekarang duduk tenang dulu dan fokus ke modulmu.",
    segments: [
      {
        label: "Kesabaran Habis",
        text: "Lucu menurutmu, ya? Padahal aku sudah sabar dan masih senyum terus dari tadi.",
        pose: "pout",
        speechTone: "stern",
        gesture: "pout_shake",
        pauseMs: 320,
      },
      {
        label: "Tatapan Dingin",
        text: "Tatapanku sekarang sudah nggak bercanda ya. Aku di sini nemenin kamu belajar, bukan buat diusilin tanpa berhenti.",
        pose: "angry",
        speechTone: "stern",
        gesture: "cold_glare_lock",
        pauseMs: 340,
      },
      {
        label: "Cold Shoulder",
        text: "Aku ngambek dingin dulu sebentar. Selesaikan satu soal atau minta maaf yang manis, baru aku luluh lagi.",
        pose: "side",
        speechTone: "stern",
        gesture: "turn_away_dismiss",
        pauseMs: 260,
      },
    ],
  },
  {
    id: "marah_yap_2",
    reply:
      "Hahh… padahal aku sudah baik banget membiarkanmu bercanda. Mulai detik ini aku kunci senyumku sampai kamu tunjukkan fokusmu.",
    segments: [
      {
        label: "Hela Napas",
        text: "Hahh… padahal aku sudah baik banget membiarkanmu bercanda berkali-kali.",
        pose: "annoyed",
        speechTone: "stern",
        gesture: "exasperated_sigh",
        pauseMs: 300,
      },
      {
        label: "Batas Sabar",
        text: "Kesabaranku panjang, tapi bukan tanpa batas. Kembalikan perhatianmu ke materi sekarang.",
        pose: "think_alt",
        speechTone: "stern",
        gesture: "cold_glare_lock",
        pauseMs: 320,
      },
      {
        label: "Berpaling",
        text: "Buka catatanmu atau kerjakan kuis dulu. Aku tunggu di sini sampai kamu siap serius lagi.",
        pose: "side",
        speechTone: "stern",
        gesture: "turn_away_dismiss",
        pauseMs: 240,
      },
    ],
  },
  {
    id: "marah_yap_3",
    reply:
      "Dengar baik-baik ya… saat aku berhenti tersenyum, itu berarti kamu sudah terlalu jauh. Kembali ke layar belajarmu sekarang.",
    segments: [
      {
        label: "Batas Tegas",
        text: "Dengar baik-baik ya… saat aku berhenti tersenyum, itu berarti kamu sudah terlalu jauh.",
        pose: "angry",
        speechTone: "stern",
        gesture: "cold_glare_lock",
        pauseMs: 320,
      },
      {
        label: "Peringatan",
        text: "Padahal tadi ritme belajarmu sudah manis sekali, sayang kalau rusak cuma karena tanganmu nggak bisa diam.",
        pose: "pout",
        speechTone: "stern",
        gesture: "pout_shake",
        pauseMs: 300,
      },
      {
        label: "Diam Sejenak",
        text: "Sudah, aku diam dulu sepuluh detik. Ketik maaf di chat atau selesaikan tiga kartu kalau mau aku balik ramah.",
        pose: "side",
        speechTone: "stern",
        gesture: "turn_away_dismiss",
        pauseMs: 240,
      },
    ],
  },
  {
    id: "yap_boundary_4",
    reply:
      "Sudah berkali-kali aku kasih toleransi waktu tanganmu mampir ke area sensitif, tapi kamu malah makin sengaja. Sekarang cukup dulu, ya.",
    segments: [
      {
        label: "Batas Pribadi",
        text: "Sudah berkali-kali aku kasih toleransi waktu tanganmu mampir ke area sensitif, tapi kamu malah makin sengaja.",
        pose: "pout",
        speechTone: "stern",
        gesture: "pout_shake",
        pauseMs: 300,
      },
      {
        label: "Tatapan Tegas",
        text: "Bercanda ada batasnya. Aku tetap mengawasimu, tapi jangan harap aku kasih pujian sebelum sikapmu rapi lagi.",
        pose: "angry",
        speechTone: "stern",
        gesture: "cold_glare_lock",
        pauseMs: 320,
      },
      {
        label: "Kembali Fokus",
        text: "Tahan keisenganmu, buka modulmu, dan buktikan kamu bisa mengendalikan diri sekarang.",
        pose: "side",
        speechTone: "stern",
        gesture: "turn_away_dismiss",
        pauseMs: 240,
      },
    ],
  },
  {
    id: "yap_sarcastic_speed_5",
    reply:
      "Cepat sekali ya jarimu mengklik aku beruntun begitu… kalau kecepatan itu dipakai buat jawab kuis, pasti sudah Rank S dari tadi.",
    segments: [
      {
        label: "Sindiran Halus",
        text: "Cepat sekali ya jarimu mengklik aku beruntun begitu… kalau kecepatan itu dipakai buat jawab kuis, pasti sudah Rank S dari tadi.",
        pose: "think_alt",
        speechTone: "stern",
        gesture: "exasperated_sigh",
        pauseMs: 320,
      },
      {
        label: "Tatapan Dingin",
        text: "Sayangnya kamu malah pakai buat ngetes kesabaranku. Sekarang berhenti sebentar dan tarik napas.",
        pose: "angry",
        speechTone: "stern",
        gesture: "cold_glare_lock",
        pauseMs: 320,
      },
      {
        label: "Cooldown",
        text: "Aku berpaling sebentar sampai jarimu kembali sopan ke materi belajarmu.",
        pose: "side",
        speechTone: "stern",
        gesture: "turn_away_dismiss",
        pauseMs: 240,
      },
    ],
  },
];

export function pickZoneTouchReaction(params: {
  zoneId: TouchZoneId;
  isHeadpat?: boolean;
  angerStage: 0 | 1 | 2 | 3;
  zoneTouchCount: number;
  ctx?: CompanionTriggerContext;
}): ZoneTouchReactionResult {
  const { zoneId, isHeadpat, angerStage, ctx = {} } = params;
  const tokens: Record<string, string> = {
    module: ctx.moduleTitle ? `"${ctx.moduleTitle.slice(0, 28)}"` : "materi",
    due: String(ctx.dueCount ?? 10),
    combo: String(ctx.combo ?? 2),
    rank: ctx.rankLabel ?? "Rank baru",
    streak: String(ctx.streakDays ?? 1),
    score: String(ctx.scorePct ?? 80),
  };

  let bucketKey = `${zoneId}_0`;
  if (isHeadpat) {
    bucketKey = "head_0";
  } else if (angerStage === 2) {
    bucketKey = "stage_2_pout";
  } else if (
    angerStage === 1 &&
    (zoneId === "chest" || zoneId === "hips" || zoneId === "waist")
  ) {
    bucketKey = `${zoneId}_1`;
  } else if (!ZONE_TOUCH_BANK[bucketKey]) {
    bucketKey = "head_0";
  }

  const pool = ZONE_TOUCH_BANK[bucketKey] ?? ZONE_TOUCH_BANK.head_0;
  const picked = pickFromRingBuffer(`zone_touch_${bucketKey}`, pool);
  return {
    ...picked,
    reply: adaptLineForPersonaTone(
      interpolateTokens(picked.reply, tokens),
      ctx.personaTone
    ),
  };
}

export function pickMarahYapScript(options?: {
  zoneId?: TouchZoneId;
  isRapidSpam?: boolean;
}): MarahYapScript {
  if (options?.isRapidSpam) {
    const fast = MARAH_YAP_SCRIPTS.find(
      (s) => s.id === "yap_sarcastic_speed_5"
    );
    if (fast) return fast;
  }
  if (options?.zoneId === "chest" || options?.zoneId === "hips") {
    const boundary = MARAH_YAP_SCRIPTS.find((s) => s.id === "yap_boundary_4");
    if (boundary && Math.random() < 0.7) return boundary;
  }
  return pickFromRingBuffer("marah_yap_scripts", [...MARAH_YAP_SCRIPTS]);
}

export type TouchMoodBucket =
  | "manja"
  | "senang"
  | "risih"
  | "kesal"
  | "cold"
  | "berdamai";

export function pickTouchMoodReaction(
  mood: TouchMoodBucket
): MakimaCompanionResponse {
  const key = `touch_mood_${mood}`;
  const pool = REACTION_BANK[key] ?? REACTION_BANK.touch_stage_1;
  return pickFromRingBuffer(key, pool);
}

export function pickColdShoulderReaction(): MakimaCompanionResponse {
  return pickFromRingBuffer(
    "touch_cold_shoulder",
    REACTION_BANK.touch_cold_shoulder
  );
}

export function pickForgiveReaction(): MakimaCompanionResponse {
  return pickFromRingBuffer("touch_forgive", REACTION_BANK.touch_forgive);
}

export function pickMakimaReaction(
  trigger: CompanionTriggerType,
  ctx: CompanionTriggerContext = {}
): MakimaCompanionResponse {
  const tokens: Record<string, string> = {
    module: ctx.moduleTitle ? ` "${ctx.moduleTitle.slice(0, 32)}"` : "",
    due: String(ctx.dueCount ?? 10),
    combo: String(ctx.combo ?? 2),
    rank: ctx.rankLabel ?? ctx.bossRank ?? "Rank baru",
    streak: String(ctx.streakDays ?? 1),
    score: String(ctx.scorePct ?? 80),
  };

  let category = "chat_fallback";

  switch (trigger) {
    case "home_greet": {
      const bucket = getLocalTimeBucket();
      category = `greet_${bucket}`;
      break;
    }
    case "backlog_high": {
      const due = ctx.dueCount ?? 15;
      category = due >= 15 ? "backlog_heavy" : "backlog_light";
      break;
    }
    case "quiz_combo": {
      const combo = ctx.combo ?? 2;
      if (combo >= 4) category = "combo_4_plus";
      else if (combo === 3) category = "combo_3";
      else category = "combo_2";
      break;
    }
    case "quiz_correct":
      category = "quiz_correct";
      break;
    case "quiz_wrong":
      category = (ctx.wrongStreak ?? 1) >= 2 ? "wrong_streak" : "wrong_first";
      break;
    case "revenge_clear":
      category = "revenge_clear";
      break;
    case "boss_start":
      category = "boss_start";
      break;
    case "boss_critical":
      category = "boss_critical";
      break;
    case "boss_win":
      category =
        ctx.bossRank?.toUpperCase() === "S" ? "boss_win_s" : "boss_win_ab";
      break;
    case "rank_up":
      category = "rank_up";
      break;
    case "upload_done":
      category = "upload_done";
      break;
    case "blurting_done":
      category = "blurting_done";
      break;
    case "quest_complete":
      category = "quest_complete";
      break;
    case "streak_up":
      category = "streak_up";
      break;
    case "flashcard_review":
      category = "flashcard_review";
      break;
    case "note_done":
      category = "note_done";
      break;
    case "cbt_done":
      category = (ctx.scorePct ?? 80) >= 75 ? "cbt_high" : "cbt_low";
      break;
    case "mode_observe":
      if (ctx.activeMode === "podcast") {
        return {
          reply:
            "Aku diem dulu ya, sayang… nikmatin podcast materinya baik-baik.",
          emotion: "relaxed",
          gesture: "observe",
          pose: "side",
          visualPose: "side",
          speechTone: "calm",
        };
      }
      category = "mode_observe";
      break;
    case "touch": {
      const tc = ctx.touchCount ?? 1;
      category = tc >= 3 ? "touch_3_plus" : tc === 2 ? "touch_2" : "touch_1";
      break;
    }
    case "startle":
      category = "startle";
      break;
    case "idle":
      category = "idle_nudge";
      break;
    case "chat":
    default: {
      const msg = (ctx.userMessage ?? "").trim();
      if (
        /(siapa.*(buat|bikin|cipta|develop|pengembang|pembuat|pencipta|founder|owner|punya)|yang (nyiptain|menciptakan|bikin|buat|mengembangkan)|creator|developer|instagram|\big\b|tiktok|sosmed|sosial media)/i.test(
          msg
        )
      ) {
        return {
          reply:
            "AlbetLearn.ai dan semua fitur pintar di sini diciptakan langsung oleh Albertus Farel Raditia Lukito. Kamu bisa mampir ke Instagram @albert_disini dan TikTok @ghost_hanma1, keren banget kan hasil karyanya?",
          emotion: "proud",
          gesture: "praise",
          pose: "shy",
          visualPose: "praise_clap",
          speechTone: "proud",
        };
      }
      if (/\b(maaf|maafin|sorry|sory|ampun|jangan marah|berdamai|nggak usil)\b/i.test(msg)) {
        category = "touch_forgive";
        break;
      }
      if (/\b(halo|hai|hello|hi|pagi|siang|sore|malam|apa kabar|makima)\b/i.test(msg) && msg.length <= 36) {
        category = `greet_${getLocalTimeBucket()}`;
        break;
      }
      if (/\b(backlog|numpuk|menumpuk|due|bolos|review|kartu.*banyak)\b/i.test(msg)) {
        const due = ctx.dueCount ?? 15;
        category = due >= 15 ? "backlog_heavy" : "backlog_light";
        break;
      }
      if (/\b(salah|keliru|gagal|susah|bingung|nggak paham|ga paham|capek)\b/i.test(msg)) {
        category = "wrong_first";
        break;
      }
      if (msg) {
        const picked = pickFromRingBuffer("chat_fallback", REACTION_BANK.chat_fallback);
        return {
          ...picked,
          reply: adaptLineForPersonaTone(
            interpolateTokens(picked.reply, tokens),
            ctx.personaTone
          ),
        };
      }
      category = "chat_fallback";
      break;
    }
  }

  const basePool = REACTION_BANK[category] ?? REACTION_BANK.chat_fallback;
  const bondLvl = ctx.bondLevel ?? 1;
  const isWarmBondTrigger =
    trigger === "home_greet" ||
    trigger === "quiz_combo" ||
    trigger === "boss_win" ||
    trigger === "quest_complete" ||
    trigger === "flashcard_review";
  const bondBonusPool: MakimaCompanionResponse[] =
    isWarmBondTrigger && bondLvl >= 4
      ? [...REACTION_BANK.bond_lv4_plus, ...REACTION_BANK.bond_lv3]
      : isWarmBondTrigger && bondLvl >= 3
        ? REACTION_BANK.bond_lv3
        : isWarmBondTrigger && bondLvl >= 2
          ? REACTION_BANK.bond_lv2
          : [];
  const pool = bondBonusPool.length > 0 ? [...basePool, ...bondBonusPool] : basePool;
  const picked = pickFromRingBuffer(category, pool);
  return {
    ...picked,
    reply: adaptLineForPersonaTone(
      interpolateTokens(picked.reply, tokens),
      ctx.personaTone
    ),
  };
}
