"use client";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatIcsLocalDateTime(date: Date): string {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}${pad2(date.getMinutes())}00`
  );
}

function formatIcsUtcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function buildVEvent(params: {
  uid: string;
  dtStamp: string;
  start: Date;
  durationMinutes: number;
  summary: string;
  description: string;
}): string {
  const end = new Date(
    params.start.getTime() + params.durationMinutes * 60 * 1000
  );
  return [
    "BEGIN:VEVENT",
    `UID:${params.uid}`,
    `DTSTAMP:${params.dtStamp}`,
    `DTSTART:${formatIcsLocalDateTime(params.start)}`,
    `DTEND:${formatIcsLocalDateTime(end)}`,
    `SUMMARY:${escapeIcsText(params.summary)}`,
    `DESCRIPTION:${escapeIcsText(params.description)}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(params.summary)}`,
    "END:VALARM",
    "END:VEVENT",
  ].join("\r\n");
}

export interface ReviewScheduleIcsOptions {
  moduleTitle?: string;
  dueCardCount?: number;
  examDate?: string; // YYYY-MM-DD optional
  studyHour?: number; // default 19 (19:00)
}

/**
 * Generates and downloads a standard RFC 5545 .ics calendar file containing
 * spaced-repetition review reminders (H+2, H+4, H+7) + optional exam countdown.
 * Works natively on Android, iPhone, Google Calendar, Outlook, and Apple Calendar.
 */
export function downloadReviewScheduleIcs(
  options: ReviewScheduleIcsOptions
): { filename: string; eventCount: number } {
  const now = new Date();
  const dtStamp = formatIcsUtcStamp(now);
  const hour = Math.max(6, Math.min(22, options.studyHour ?? 19));
  const titleLabel = options.moduleTitle?.trim() || "Semua Modul AlbetLearn.ai";
  const events: string[] = [];

  const offsets = [
    {
      days: 2,
      label: "Review FSRS #1 (H+2)",
      desc: `Segarkan ingatan "${titleLabel}" selama 3–5 menit sebelum kurva lupa turun. (${options.dueCardCount ?? 0} kartu siap)`,
    },
    {
      days: 4,
      label: "Review FSRS #2 (H+4)",
      desc: `Perkuat jalur memori jangka panjang "${titleLabel}" lewat Flashcard & Blitz 60s.`,
    },
    {
      days: 7,
      label: "Boss Fight & Blurting (H+7)",
      desc: `Uji ketahanan konsep "${titleLabel}" di Boss Fight & Blurting untuk mengunci mastery.`,
    },
  ];

  offsets.forEach((step, idx) => {
    const start = new Date(now);
    start.setDate(start.getDate() + step.days);
    start.setHours(hour, 0, 0, 0);
    events.push(
      buildVEvent({
        uid: `albetlearn-review-${now.getTime()}-${idx}@albetlearn.ai`,
        dtStamp,
        start,
        durationMinutes: 20,
        summary: `AlbetLearn: ${step.label} — ${titleLabel}`,
        description: step.desc,
      })
    );
  });

  if (options.examDate && /^\d{4}-\d{2}-\d{2}$/.test(options.examDate)) {
    const [y, m, d] = options.examDate.split("-").map(Number);
    const examDay = new Date(y, m - 1, d, 8, 0, 0, 0);
    const cramDay = new Date(examDay);
    cramDay.setDate(cramDay.getDate() - 1);
    cramDay.setHours(hour, 0, 0, 0);

    if (cramDay.getTime() > now.getTime()) {
      events.push(
        buildVEvent({
          uid: `albetlearn-cram-${now.getTime()}@albetlearn.ai`,
          dtStamp,
          start: cramDay,
          durationMinutes: 45,
          summary: `AlbetLearn Mode H-1: Persiapan Akhir ${titleLabel}`,
          description: `Buka Mode Cram H-1, Ringkasan Cornell, dan Klinik Salah untuk persiapan final ujian besok.`,
        })
      );
    }

    events.push(
      buildVEvent({
        uid: `albetlearn-exam-${now.getTime()}@albetlearn.ai`,
        dtStamp,
        start: examDay,
        durationMinutes: 90,
        summary: `Hari Ujian: ${titleLabel}`,
        description: `Semoga sukses! Seluruh latihan FSRS & Active Recall sudah memperkuat ingatanmu.`,
      })
    );
  }

  const icsContent = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AlbetLearn.ai//Spaced Repetition Scheduler//ID",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...events,
    "END:VCALENDAR",
  ].join("\r\n");

  const slug = titleLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  const filename = `albetlearn-jadwal-${slug || "belajar"}.ics`;

  const blob = new Blob([icsContent], {
    type: "text/calendar;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { filename, eventCount: events.length };
}
