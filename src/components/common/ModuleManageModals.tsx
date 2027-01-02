"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Folder,
  Loader2,
  Pin,
  Save,
  Trash2,
  X,
} from "lucide-react";
import type { StudyModule } from "@/lib/db/dexie";
import { playTick } from "@/lib/audio/soundEngine";

interface DeleteModuleConfirmModalProps {
  targetModule: StudyModule | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: (moduleId: string) => Promise<void>;
}

export function DeleteModuleConfirmModal({
  targetModule,
  deleting,
  onCancel,
  onConfirm,
}: DeleteModuleConfirmModalProps) {
  if (!targetModule) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Konfirmasi Hapus Materi"
      data-testid="delete-module-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        onClick={() => {
          if (!deleting) onCancel();
        }}
        className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--status-danger)]/45 bg-[var(--surface-panel)] p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                Hapus Materi Ini?
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                Tindakan ini akan menghapus modul secara permanen dari perangkat
                Anda (termasuk catatan, riwayat belajar, dan arsip cloud bila
                ada).
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            aria-label="Tutup konfirmasi hapus"
            className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 space-y-1.5">
          <div className="text-xs font-bold text-[var(--text-primary)] line-clamp-2">
            {targetModule.title}
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-[var(--text-muted)]">
            <span>{targetModule.nodeCount} konsep</span>
            <span>·</span>
            <span>{targetModule.flashcardCount} flashcard</span>
            <span>·</span>
            <span>{targetModule.quizCount} soal kuis</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={deleting}
            onClick={() => {
              playTick();
              onCancel();
            }}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            data-testid="confirm-delete-module-btn"
            disabled={deleting}
            onClick={() => void onConfirm(targetModule.id)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--status-danger)] bg-[#ef4444] px-4 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {deleting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            <span>{deleting ? "Menghapus..." : "Hapus Permanen"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface EditModuleModalProps {
  targetModule: StudyModule | null;
  existingFolders: string[];
  onCancel: () => void;
  onSave: (
    moduleId: string,
    patch: { title: string; folder: string; pinned: boolean; examDate?: string }
  ) => Promise<void>;
}

export function EditModuleModal({
  targetModule,
  existingFolders,
  onCancel,
  onSave,
}: EditModuleModalProps) {
  const [title, setTitle] = useState(targetModule?.title ?? "");
  const [folder, setFolder] = useState(targetModule?.folder ?? "");
  const [examDate, setExamDate] = useState(targetModule?.examDate ?? "");
  const [pinned, setPinned] = useState(Boolean(targetModule?.pinned));
  const [saving, setSaving] = useState(false);

  if (!targetModule) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await onSave(targetModule.id, {
        title: title.trim(),
        folder: folder.trim(),
        pinned,
        examDate: examDate.trim(),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit Informasi Materi"
      data-testid="edit-module-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        onClick={() => {
          if (!saving) onCancel();
        }}
        className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
      />
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
          <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
            Atur Materi &amp; Folder
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            aria-label="Tutup edit materi"
            className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label
              htmlFor="edit-module-title"
              className="text-xs font-bold text-[var(--text-primary)]"
            >
              Judul Materi
            </label>
            <input
              id="edit-module-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Kalkulus Integral Bab 3"
              className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="edit-module-folder"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]"
            >
              <Folder className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Folder / Mata Kuliah (Opsional)</span>
            </label>
            <input
              id="edit-module-folder"
              type="text"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              placeholder="Contoh: Matematika, Biologi, Jaringan Komputer"
              className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
            />
            {existingFolders.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {existingFolders.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      playTick();
                      setFolder(f);
                    }}
                    className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                      folder === f
                        ? "border-[var(--highlight)] bg-[var(--accent-soft)] text-[var(--highlight)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="edit-module-exam-date"
              className="text-xs font-bold text-[var(--text-primary)]"
            >
              Tanggal Ujian Target (Opsional · Aktifkan Rencana H-X &amp; FSRS Pra-Ujian)
            </label>
            <input
              id="edit-module-exam-date"
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <Pin className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Sematkan di Paling Atas (Favorit)</span>
            </span>
            <input
              type="checkbox"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent-bg)]"
            />
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)]"
          >
            Batal
          </button>
          <button
            type="submit"
            data-testid="save-module-edit-btn"
            disabled={saving || !title.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-45"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>Simpan Perubahan</span>
          </button>
        </div>
      </form>
    </div>
  );
}
