import React, { useEffect, useState } from 'react';
import { BookOpen, FileText, Lock, RotateCcw, X } from 'lucide-react';
import { ANOMALIES } from '../data/gameData';
import { STORY_NOTES } from '../data/storyClues';
import {
  clearArchiveState,
  loadArchiveState,
  type PersistentArchiveState,
} from '../utils/archiveStore';

interface ArchiveModalProps {
  open: boolean;
  onClose: () => void;
}

type ArchiveSection = 'anomalies' | 'notes';
type FilterClass = 'ALL' | 'A' | 'B' | 'C';

const CLASS_LABELS: Record<FilterClass, string> = {
  ALL: '全部记录',
  A: 'A 门廊异化',
  B: 'B 电表异常',
  C: 'C 环境禁忌',
};

/**
 * Live Persistent Anomaly Archive & Lao Zhou Investigation Notes modal.
 * Syncs with localStorage so discovering anomalies, knocking doors, surviving taboos,
 * and collecting Lao Zhou notes permanently builds the player's case file.
 */
export const ArchiveModal: React.FC<ArchiveModalProps> = ({ open, onClose }) => {
  const [section, setSection] = useState<ArchiveSection>('anomalies');
  const [filter, setFilter] = useState<FilterClass>('ALL');
  const [archive, setArchive] = useState<PersistentArchiveState>(() => loadArchiveState());
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) return;
    setArchive(loadArchiveState());
    setConfirmReset(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const unlockedSet = new Set(archive.unlockedAnomalyIds);
  const collectedNoteSet = new Set(archive.collectedNoteIds);
  const visibleAnomalies =
    filter === 'ALL' ? ANOMALIES : ANOMALIES.filter((a) => a.klass === filter);

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    const cleared = clearArchiveState();
    setArchive(cleared);
    setConfirmReset(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#030504]/88 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-heading"
      data-testid="archive-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-[980px] flex-col border border-[#588060]/40 bg-[#0a100c] shadow-[0_28px_80px_rgba(0,0,0,0.92)]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#588060]/30 px-6 py-5">
          <div>
            <h2
              id="archive-heading"
              className="font-display-horror text-2xl tracking-[0.25em] text-[#efe8d0]"
            >
              异常档案与 404 调查卷宗
            </h2>
            <p className="font-mono-meter mt-1 text-xs tabular-nums text-[#8d9d88]">
              已收录异常 {archive.unlockedAnomalyIds.length}/12 · 老周笔记{' '}
              {archive.collectedNoteIds.length}/{STORY_NOTES.length} · 最高抵达{' '}
              {archive.maxFloorReached}F · 结局 {archive.endingsUnlocked.length}/3
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className={`flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap border px-3 text-xs tracking-wider transition-colors ${
                confirmReset
                  ? 'border-[#d94136] bg-[#5c1612] text-[#ffece8]'
                  : 'border-[#588060]/35 bg-[#101813] text-[#95a48f] hover:border-[#d94136]/60 hover:text-[#e6b3ad]'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{confirmReset ? '确认清空档案？' : '重置档案'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭异常档案簿"
              className="flex h-9 w-9 cursor-pointer items-center justify-center border border-[#588060]/40 bg-[#111c15] text-[#d5dcc8] transition-colors hover:border-[#e2b857] hover:text-[#e2b857]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Section Tabs + Sub-filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#588060]/20 px-6 py-3">
          <div className="flex items-center gap-2" role="tablist" aria-label="档案卷宗分类">
            <button
              type="button"
              role="tab"
              aria-selected={section === 'anomalies'}
              onClick={() => setSection('anomalies')}
              className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap border px-3.5 py-1.5 text-xs tracking-wider transition-colors ${
                section === 'anomalies'
                  ? 'border-[#e2b857]/70 bg-[#244532]/75 text-[#f6ebd0]'
                  : 'border-[#588060]/25 bg-[#101813] text-[#95a48f] hover:text-[#dfe5d2]'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>民俗异常 ({archive.unlockedAnomalyIds.length}/12)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'notes'}
              onClick={() => setSection('notes')}
              className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap border px-3.5 py-1.5 text-xs tracking-wider transition-colors ${
                section === 'notes'
                  ? 'border-[#e2b857]/70 bg-[#244532]/75 text-[#f6ebd0]'
                  : 'border-[#588060]/25 bg-[#101813] text-[#95a48f] hover:text-[#dfe5d2]'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>老周笔记 ({archive.collectedNoteIds.length}/{STORY_NOTES.length})</span>
            </button>
          </div>

          {section === 'anomalies' && (
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="异常分类筛选">
              {(Object.keys(CLASS_LABELS) as FilterClass[]).map((key) => {
                const active = filter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(key)}
                    className={`cursor-pointer whitespace-nowrap px-2.5 py-1 text-xs tracking-wider transition-colors ${
                      active
                        ? 'border border-[#e2b857]/60 bg-[#1a3324] text-[#f6ebd0]'
                        : 'border border-transparent bg-[#101813] text-[#95a48f] hover:text-[#dfe5d2]'
                    }`}
                  >
                    {CLASS_LABELS[key]}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Content Body */}
        {section === 'anomalies' ? (
          <div className="horror-scroll grid flex-1 grid-cols-1 gap-3.5 overflow-y-auto p-6 sm:grid-cols-2 lg:grid-cols-3">
            {visibleAnomalies.map((item) => {
              const isUnlocked = item.id === 1 || unlockedSet.has(item.id);
              return (
                <article
                  key={item.id}
                  className={`flex flex-col justify-between border p-4 ${
                    isUnlocked
                      ? 'border-[#588060]/35 bg-[#0d1510]'
                      : 'border-[#334237]/40 bg-[#080d0a]'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2 border-b border-[#588060]/20 pb-2">
                      <h3 className="font-serif-cn text-[15px] font-bold tracking-wider text-[#efe8d0]">
                        {String(item.id).padStart(2, '0')}. {isUnlocked ? item.name : '未收录异常'}
                      </h3>
                      <span className="font-mono-meter shrink-0 text-[11px] text-[#e2b857]">
                        {item.klass === 'N' ? '基准' : `${item.klass} 类`}
                      </span>
                    </div>
                    {isUnlocked ? (
                      <>
                        <p className="mt-2.5 text-[13px] leading-relaxed text-[#cfd6c2]/88">
                          {item.desc}
                        </p>
                        <p className="mt-2.5 text-[12px] italic leading-relaxed text-[#df6c62]">
                          「{item.note}」
                        </p>
                      </>
                    ) : (
                      <div className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-[#72826f]">
                        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          尚未在巡楼中目击或处置该异常。查验电表箱、敲门核验或度过红灯/戏腔禁忌即可解锁详细批注。
                        </span>
                      </div>
                    )}
                  </div>
                  <p className="font-mono-meter mt-3 border-t border-dashed border-[#588060]/25 pt-2 text-[11px] text-[#84c490]">
                    处置：{isUnlocked ? item.hint : '请对照 [Tab] 铅印守则应对'}
                  </p>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="horror-scroll grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-6 md:grid-cols-2">
            {STORY_NOTES.map((note) => {
              const collected = collectedNoteSet.has(note.id);
              return (
                <article
                  key={note.id}
                  className={`flex flex-col justify-between border p-4 ${
                    collected
                      ? 'border-[#b39962]/45 bg-[#15120c]'
                      : 'border-[#334237]/40 bg-[#080d0a]'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2 border-b border-[#588060]/25 pb-2">
                      <h3 className="font-serif-cn text-[15px] font-bold tracking-wider text-[#f0e6c8]">
                        {note.floor}F · {collected ? note.title : '未拾取的字条'}
                      </h3>
                      <span className="font-mono-meter shrink-0 text-[11px] text-[#e2b857]">
                        {collected ? '已归档' : '未发现'}
                      </span>
                    </div>
                    {collected ? (
                      <div className="mt-2.5 space-y-2 text-[13px] leading-relaxed text-[#d9d2be]/90">
                        {note.paragraphs.map((p, idx) => (
                          <p key={idx}>{p}</p>
                        ))}
                        <p className="pt-1 text-xs italic text-[#e36c62]">{note.marginNote}</p>
                      </div>
                    ) : (
                      <div className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-[#72826f]">
                        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          线索位置提示：位于 {note.floor}F「{note.shortLabel}」，走近按 [E] 拾取。
                          本周目收齐六页老周笔记，并在天台把「四〇四 · 全楼总表」标记为异常（切勿签字），即可揭开真结局《404 结案》。
                        </span>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
