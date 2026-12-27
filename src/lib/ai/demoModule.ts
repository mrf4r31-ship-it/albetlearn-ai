import type { ModuleOutput } from "@/lib/ai/schemas";

export const DEMO_SOURCE_TEXT = `BAB 1 — ARSITEKTUR MEMORI & NEUROPLASTISITAS

1. Memori Kerja vs Memori Jangka Panjang
Memori kerja (working memory) memiliki kapasitas sangat terbatas, yaitu sekitar ±4 potong informasi aktif sekaligus, dan sangat rentan mengalami beban kognitif berlebih (cognitive overload). Sebaliknya, memori jangka panjang (Long-Term Memory / LTM) mampu menyimpan skema pengetahuan terorganisir hampir tanpa batas. Tujuan utama belajar efektif adalah memindahkan pola dari memori kerja ke skema LTM menggunakan teknik chunking dan elaborasi bermakna.

2. Long-Term Potentiation (LTP) & Prinsip Hebbian
Neuroplastisitas terjadi ketika jalur sinapsis antar neuron berulang kali diaktifkan secara sinkron (prinsip Hebbian: "neurons that fire together, wire together"). Penguatan koneksi sinaptik yang persisten ini disebut Long-Term Potentiation (LTP). Setiap kali kita memanggil ulang suatu konsep secara aktif tanpa melihat buku, reseptor AMPA bertambah sehingga jalur memori semakin stabil dan cepat diakses kembali.

3. Kurva Lupa Ebbinghaus & Model DSR pada FSRS
Tanpa pengulangan berjeda, probabilitas mengingat (Retrievability, R) menurun secara eksponensial terhadap waktu. Algoritma modern Free Spaced Repetition Scheduler (FSRS) memodelkan memori menggunakan tiga variabel utama: Difficulty (D), Stability (S — jumlah hari hingga R turun ke 90%), dan Retrievability (R). Mengulang materi tepat sebelum ambang lupa memicu lonjakan Stability terbesar.

4. Active Recall & Efek Pengujian (Testing Effect)
Membaca ulang pasif atau memberi stabilo berulang kali menciptakan ilusi kompetensi (illusion of competence): teks terasa familier (recognition), padahal otak belum tentu mampu merekonstruksi jawaban secara mandiri (recall). Active Recall menciptakan desirable difficulty (kesulitan yang diinginkan) yang memperkuat jalur retrieval hingga 40–50% lebih baik dalam uji retensi jangka panjang.

5. Interleaving & Diskriminasi Pola
Blocked practice melatih satu tipe soal berulang-ulang sehingga terasa mulus, tetapi gagal melatih pemilihan strategi saat ujian campuran. Interleaving mencampur topik A, B, dan C dalam satu sesi sehingga otak dilatih mendiagnosis ciri masalah terlebih dahulu.

6. Efek Feynman & Kalibrasi Metakognitif
Teknik Feynman menguji pemahaman sejati dengan menjelaskan ulang suatu konsep dengan bahasa awam seolah mengajar pemula. Bagian di mana penjelasan mulai berbelit atau bersembunyi di balik jargon menandai celah pemahaman nyata. Dikombinasikan dengan kalibrasi keyakinan (Tebak / Ragu / Yakin), kita dapat mendeteksi miskonsepsi aktif (Salah + Yakin) sebelum hari ujian.`;

export const DEMO_MODULE_OUTPUT: ModuleOutput = {
  title: "Neuroplastisitas & Ilmu Memori Adaptif",
  summary:
    "Modul demo ini membahas mekanisme biologis pembentukan memori (encoding, konsolidasi, retrieval) serta bagaimana teknik belajar berbasis bukti seperti Active Recall, Spaced Repetition (FSRS), Interleaving, dan Efek Feynman memaksimalkan retensi jangka panjang.",
  nodes: [
    {
      id: "node-1",
      title: "Memori Kerja vs Memori Jangka Panjang",
      microLesson:
        "Memori kerja (working memory) memiliki kapasitas sangat terbatas (±4 potong informasi aktif sekaligus) dan rentan beban kognitif berlebih. Memori jangka panjang (LTM) menyimpan skema terorganisir hampir tanpa batas. Belajar efektif berarti memindahkan pola dari memori kerja ke skema LTM tanpa memicu cognitive overload.",
      workedExample:
        "Saat menghafal deret 12 digit '194519982026', memori kerja langsung penuh. Dengan teknik chunking menjadi 3 tahun bermakna (1945 – 1998 – 2026), memori kerja hanya memegang 3 unit sehingga langsung tertaut ke skema sejarah di LTM.",
      examWeight: 4,
      mastery: 0,
    },
    {
      id: "node-2",
      title: "Long-Term Potentiation (LTP) & Penguatan Sinapsis",
      microLesson:
        "Neuroplastisitas terjadi ketika jalur sinapsis antar neuron berulang kali diaktifkan secara sinkron (prinsip Hebbian: neurons that fire together, wire together). Penguatan koneksi sinaptik ini disebut Long-Term Potentiation (LTP) dan menjadi dasar fisiologis terbentuknya jejak memori stabil.",
      workedExample:
        "Setiap kali Anda memanggil ulang rumus hukum Ohm tanpa melihat buku, sinyal listrik melewati sirkuit korteks-hipokampus yang sama. Setelah beberapa kali retrieval berjeda, reseptor AMPA bertambah sehingga pemanggilan berikutnya jauh lebih cepat.",
      examWeight: 4,
      mastery: 0,
    },
    {
      id: "node-3",
      title: "Kurva Lupa Ebbinghaus & Stabilitas Memori (FSRS)",
      microLesson:
        "Tanpa pengulangan terarah, probabilitas mengingat (retrievability) turun secara eksponensial setelah belajar. Algoritma FSRS memodelkan memori lewat tiga variabel: Difficulty (D), Stability (S — selang hari hingga retrievability turun ke 90%), dan Retrievability (R). Mengulang tepat sebelum lupa melipatgandakan nilai Stability.",
      workedExample:
        "Jika sebuah kartu memiliki Stability S = 4 hari dan target retensi 90%, jadwal review optimal adalah hari ke-4. Jika Anda berhasil menjawab dengan mudah saat hampir lupa, Stability melonjak menjadi ±11 hari, jauh lebih efisien dibanding mengulang di hari ke-1.",
      examWeight: 5,
      mastery: 0,
    },
    {
      id: "node-4",
      title: "Active Recall & Efek Pengujian (Testing Effect)",
      microLesson:
        "Membaca ulang pasif hanya menciptakan ilusi kefasihan (illusion of competence) karena teks terasa familier. Sebaliknya, Active Recall memaksa otak merekonstruksi jawaban dari LTM secara aktif, menghasilkan kesulitan yang diinginkan (desirable difficulty) yang memperkuat jalur retrieval jauh lebih kuat daripada menyorot teks.",
      workedExample:
        "Bandingkan dua kelompok mahasiswa: Kelompok A membaca ringkasan 4 kali, Kelompok B membaca 1 kali lalu menutup buku dan menuliskan semua konsep yang diingat selama 10 menit. Satu minggu kemudian, Kelompok B secara konsisten mengungguli Kelompok A hingga 40–50%.",
      examWeight: 5,
      mastery: 0,
    },
    {
      id: "node-5",
      title: "Interleaving & Diskriminasi Pola Konsep",
      microLesson:
        "Blocked practice (melatih tipe soal A berulang-ulang sebelum pindah ke B) terasa mulus, tetapi gagal melatih kemampuan memilih strategi yang tepat saat ujian. Interleaving mencampur topik A, B, dan C dalam satu sesi sehingga otak dilatih membedakan ciri masalah dan memilih prosedur yang sesuai.",
      workedExample:
        "Saat belajar kalkulus integral, mencampur soal substitusi, integral parsial, dan pecahan parsial secara acak memaksa Anda mendiagnosis bentuk fungsi terlebih dahulu—persis seperti kondisi ujian sesungguhnya.",
      examWeight: 4,
      mastery: 0,
    },
    {
      id: "node-6",
      title: "Efek Feynman & Kalibrasi Metakognitif",
      microLesson:
        "Teknik Feynman menguji pemahaman sejati dengan menjelaskan konsep kompleks menggunakan bahasa sederhana seolah mengajar pemula. Titik di mana penjelasan mulai berputar-putar atau bergantung pada jargon menandai celah pemahaman nyata sekaligus mengoreksi overconfidence (kalibrasi metakognitif).",
      workedExample:
        "Ketika diminta menjelaskan 'backpropagation' tanpa istilah gradien parsial, Anda terpaksa memetakan analogi 'menelusuri kesalahan dari hasil akhir mundur ke setiap bobot'. Bagian yang gagal Anda sederhanakan otomatis menjadi target belajar berikutnya.",
      examWeight: 5,
      mastery: 0,
    },
  ],
  edges: [
    { source: "node-1", target: "node-2", fireWeight: 0.35 },
    { source: "node-2", target: "node-3", fireWeight: 0.4 },
    { source: "node-2", target: "node-4", fireWeight: 0.4 },
    { source: "node-3", target: "node-5", fireWeight: 0.3 },
    { source: "node-4", target: "node-5", fireWeight: 0.35 },
    { source: "node-4", target: "node-6", fireWeight: 0.45 },
  ],
  flashcards: [
    {
      id: "card-1",
      nodeId: "node-1",
      front: "Berapa perkiraan kapasitas aktif memori kerja manusia dan bagaimana cara mengatasinya?",
      back: "Sekitar ±4 unit informasi aktif sekaligus; diatasi dengan chunking (mengelompokkan elemen ke skema bermakna).",
      hint: "Ingat angka kecil di bawah 5 dan teknik pengelompokan digit.",
    },
    {
      id: "card-2",
      nodeId: "node-2",
      front: "Apa yang dimaksud dengan Long-Term Potentiation (LTP)?",
      back: "Penguatan persisten koneksi sinaptik antar neuron akibat aktivasi sinkron berulang.",
      hint: "Berkaitan dengan prinsip Hebbian: fire together, wire together.",
    },
    {
      id: "card-3",
      nodeId: "node-3",
      front: "Sebutkan tiga variabel inti model memori DSR pada algoritma FSRS!",
      back: "Difficulty (D), Stability (S), dan Retrievability (R).",
      hint: "Singkatan tiga huruf: D-S-R.",
    },
    {
      id: "card-4",
      nodeId: "node-3",
      front: "Apa arti variabel Stability (S) dalam FSRS?",
      back: "Jumlah hari yang dibutuhkan hingga probabilitas mengingat (Retrievability) turun dari 100% menjadi 90%.",
      hint: "Satuan waktu (hari) pada ambang retensi 90%.",
    },
    {
      id: "card-5",
      nodeId: "node-4",
      front: "Mengapa membaca ulang berulang kali sering menipu pelajar?",
      back: "Karena memicu ilusi kompetensi (illusion of competence): rasa familier terhadap teks disangka sebagai kemampuan mengingat mandiri.",
      hint: "Bedakan antara recognition (mengenali) dan recall (memanggil ulang).",
    },
    {
      id: "card-6",
      nodeId: "node-4",
      front: "Apa istilah untuk tingkat kesulitan produktif saat otak dipaksa menarik jawaban sendiri?",
      back: "Desirable difficulty (kesulitan yang diinginkan).",
      hint: "Dua kata bahasa Inggris oleh Robert Bjork.",
    },
    {
      id: "card-7",
      nodeId: "node-5",
      front: "Apa keunggulan utama Interleaving dibanding Blocked Practice?",
      back: "Melatih diskriminasi masalah—memilih strategi/rumus yang tepat ketika tipe soal muncul acak seperti di ujian.",
      hint: "Fokus pada kemampuan memilih strategi, bukan sekadar eksekusi berulang.",
    },
    {
      id: "card-8",
      nodeId: "node-6",
      front: "Apa indikator celah pemahaman saat mempraktikkan Teknik Feynman?",
      back: "Saat penjelasan mulai berbelit, melompat logika, atau terpaksa bersembunyi di balik jargon teknis tanpa bisa memberi analogi sederhana.",
      hint: "Perhatikan kapan Anda tidak bisa menjelaskan dengan bahasa sehari-hari.",
    },
  ],
  quizzes: [
    {
      id: "quiz-1",
      nodeId: "node-1",
      type: "pilihan_ganda",
      question:
        "Seorang siswa mencoba menghafal 15 istilah baru secara terpisah sekaligus dan langsung merasa kewalahan. Prinsip memori mana yang sedang dilanggar?",
      options: [
        "Kapasitas terbatas memori kerja (±4 unit) tanpa chunking",
        "Kapasitas maksimal memori jangka panjang sudah penuh",
        "Kurva lupa Ebbinghaus tidak berlaku untuk istilah baru",
        "Interleaving membuat memori kerja kehilangan plastisitas",
      ],
      correctAnswer: "Kapasitas terbatas memori kerja (±4 unit) tanpa chunking",
      explanation:
        "Memori jangka panjang kapasitasnya praktis tak terbatas; hambatan utama terjadi di memori kerja yang hanya menampung ±4 potong informasi aktif sekaligus.",
    },
    {
      id: "quiz-2",
      nodeId: "node-3",
      type: "pilihan_ganda",
      question:
        "Menurut FSRS, kapan momen paling efisien untuk melakukan review agar Stability (S) meningkat paling besar?",
      options: [
        "5 menit setelah membaca materi saat ingatan masih 100%",
        "Tepat mendekati ambang lupa (misalnya saat Retrievability ~90%)",
        "Hanya satu kali di malam sebelum ujian berlangsung",
        "Setiap jam tanpa memperhatikan tingkat kesulitan kartu",
      ],
      correctAnswer:
        "Tepat mendekati ambang lupa (misalnya saat Retrievability ~90%)",
      explanation:
        "Mengulang saat memori masih 100% memberi sedikit penguatan sinaptik; mengulang saat hampir lupa memicu desirable difficulty sehingga lonjakan Stability maksimal.",
    },
    {
      id: "quiz-3",
      nodeId: "node-4",
      type: "benar_salah",
      question:
        "Benar atau Salah: Merasa sangat mudah dan lancar saat membaca ulang catatan bertanda stabilo adalah indikator akurat bahwa materi sudah dikuasai jangka panjang.",
      options: ["Benar", "Salah"],
      correctAnswer: "Salah",
      explanation:
        "Kelancaran saat membaca ulang sering kali hanyalah fluency illusion (recognition), bukan kemampuan active recall mandiri saat buku ditutup.",
    },
    {
      id: "quiz-4",
      nodeId: "node-5",
      type: "studi_kasus",
      question:
        "Mahasiswa X berlatih 30 soal integral substitusi berturut-turut hingga nilai 100%, namun saat ujian campuran nilainya jatuh. Jelaskan penyebabnya dan rancang perbaikan sesi latihannya!",
      options: [],
      correctAnswer:
        "Ia menggunakan blocked practice sehingga tidak terlatih mengenali kapan harus memilih substitusi vs teknik lain. Solusinya gunakan interleaved practice dengan mencampur beragam tipe soal integral dalam satu sesi.",
      explanation:
        "Blocked practice menyembunyikan langkah terpenting ujian yaitu pemilihan strategi. Interleaving melatih diskriminasi pola antar kategori soal.",
    },
    {
      id: "quiz-5",
      nodeId: "node-6",
      type: "esai",
      question:
        "Bagaimana kalibrasi keyakinan (Confidence Calibration) melengkapi Teknik Feynman dalam mendeteksi miskonsepsi?",
      options: [],
      correctAnswer:
        "Kalibrasi keyakinan membandingkan rasa yakin sebelum menjawab dengan performa aktual sehingga mengungkap overconfidence, lalu Teknik Feynman membongkar bagian konsep mana yang sebenarnya masih kabur.",
      explanation:
        "Kombinasi keduanya menargetkan blind spot berbahaya: konsep yang dikira sudah paham padahal penjelasannya keliru.",
    },
  ],
  cramSummary: [
    "• Memori Kerja terbatas (±4 chunk) -> gunakan chunking agar masuk LTM.",
    "• LTP = penguatan sinapsis lewat aktivasi berulang (Hebbian principle).",
    "• FSRS = model DSR (Difficulty, Stability, Retrievability); review tepat sebelum lupa.",
    "• Active Recall > Re-reading (hindari illusion of competence, kejar desirable difficulty).",
    "• Interleaving > Blocked practice untuk melatih pemilihan strategi di ujian campuran.",
    "• Feynman Test = kalau tidak bisa menjelaskan sederhana tanpa jargon, berarti ada celah konsep.",
  ].join("\n"),
  mnemonics: [
    {
      concept: "Model Memori FSRS",
      mnemonic: "DSR — Dulu Sulit, Sekarang Ringan",
      explanation:
        "D = Difficulty (kesulitan), S = Stability (daya tahan hari), R = Retrievability (peluang ingat saat ini).",
    },
    {
      concept: "4 Pilar Belajar Efektif",
      mnemonic: "A-S-I-F",
      explanation:
        "Active Recall, Spaced Repetition (FSRS), Interleaving, dan Feynman Explanation.",
    },
    {
      concept: "Jebakan Belajar Pasif",
      mnemonic: "B-S-I (Baca-Stabilo-Ilusi)",
      explanation:
        "Mengingatkan bahwa sekadar membaca & menyorot teks mudah memicu Ilusi Kompetensi.",
    },
  ],
};
