import React, { useEffect } from 'react';
import { FileText, X } from 'lucide-react';
import type { StoryNoteSpec } from '../data/storyClues';

interface StoryNoteModalProps {
  note: StoryNoteSpec | null;
  collectedCount: number;
  totalNotes: number;
  onClose: () => void;
}

/**
 * Tactile 1999 yellowed paper reading overlay for Lao Zhou's handwritten investigation notes.
 */
export const StoryNoteModal: React.FC<StoryNoteModalProps> = ({
  note,
  collectedCount,
  totalNotes,
  onClose,
}) => {
  useEffect(() => {
    if (!note) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key.toLowerCase() === 'e') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [note, onClose]);

  if (!note) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#020403]/86 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="story-note-heading"
      data-testid="story-note-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-[580px] border-2 border-[#3b2d1c] bg-gradient-to-b from-[#e4d9b7] to-[#cbbd94] px-6 py-6 text-[#241c11] shadow-[0_28px_80px_rgba(0,0,0,0.95),inset_0_0_42px_rgba(116,92,50,0.4)] sm:px-8 sm:py-7">
        <button
          type="button"
          onClick={onClose}
          aria-label="收起老周字条"
          className="absolute right-4 top-4 flex h-9 w-9 cursor-pointer items-center justify-center border border-[#6e5c3b]/50 bg-[#d4c69a]/75 text-[#2c2315] transition-colors hover:border-[#a8271f] hover:text-[#a8271f]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2 font-mono-meter text-[11px] tracking-[0.2em] text-[#6d5c3b]">
          <FileText className="h-3.5 w-3.5 text-[#a8271f]" />
          <span>
            404 火灾线索 · {note.floor}F · 已收集 {collectedCount}/{totalNotes}
          </span>
        </div>

        <h2
          id="story-note-heading"
          className="font-serif-cn mt-2 border-b border-[#3c321e]/35 pb-3 text-xl font-bold tracking-[0.18em] text-[#22190e]"
        >
          {note.title}
        </h2>

        <div className="mt-4 space-y-3 font-serif-cn text-[14px] leading-relaxed text-[#2d2417]">
          {note.paragraphs.map((p, idx) => (
            <p key={idx} className="indent-7">
              {p}
            </p>
          ))}
        </div>

        <div className="mt-5 border-t border-dashed border-[#5c4e32]/40 pt-3.5 text-[13px] italic text-[#a8271f]">
          {note.marginNote}
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#3c321e]/25 pt-4">
          <div className="font-mono-meter text-[11px] text-[#5e5034]">
            {note.author} · {note.dateStamp}
          </div>
          <button
            type="button"
            data-testid="close-story-note-btn"
            onClick={onClose}
            className="cursor-pointer border border-[#6b5838] bg-[#4a3a24]/15 px-5 py-2 text-xs font-bold tracking-[0.22em] text-[#282014] transition-colors hover:border-[#a8271f] hover:bg-[#a8271f]/15 hover:text-[#a8271f]"
          >
            收入档案 (E / Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
