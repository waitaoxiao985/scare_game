import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ANOMALIES } from '../data/gameData';

interface ArchiveModalProps {
  open: boolean;
  onClose: () => void;
}

type FilterClass = 'ALL' | 'A' | 'B' | 'C';

const CLASS_LABELS: Record<FilterClass, string> = {
  ALL: '全部记录',
  A: 'A 门廊异化',
  B: 'B 电表异常',
  C: 'C 环境禁忌',
};

/**
 * Anomaly Archive modal matching waitaoxiao985/scare_game's 12+1 folklore anomalies.
 */
export const ArchiveModal: React.FC<ArchiveModalProps> = ({ open, onClose }) => {
  const [filter, setFilter] = useState<FilterClass>('ALL');

  useEffect(() => {
    if (!open) return;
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

  const visible = filter === 'ALL' ? ANOMALIES : ANOMALIES.filter((a) => a.klass === filter);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#030504]/88 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-[960px] flex-col border border-[#588060]/40 bg-[#0a100c] shadow-[0_28px_80px_rgba(0,0,0,0.92)]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#588060]/30 px-6 py-5">
          <div>
            <h2
              id="archive-heading"
              className="font-display-horror text-2xl tracking-[0.25em] text-[#efe8d0]"
            >
              异常档案簿
            </h2>
            <p className="font-mono-meter mt-1 text-xs text-[#8d9d88]">
              城南供电所 · 幸福里 4 号楼 1F–7F · 收录 12 项民俗异常与基准层
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭异常档案簿"
            className="flex h-10 w-10 cursor-pointer items-center justify-center border border-[#588060]/40 bg-[#111c15] text-[#d5dcc8] transition-colors hover:border-[#e2b857] hover:text-[#e2b857]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Filter bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#588060]/20 px-6 py-3">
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
                  className={`cursor-pointer whitespace-nowrap px-3 py-1.5 text-xs tracking-wider transition-colors ${
                    active
                      ? 'border border-[#e2b857]/60 bg-[#244532]/70 text-[#f6ebd0]'
                      : 'border border-transparent bg-[#101813] text-[#95a48f] hover:text-[#dfe5d2]'
                  }`}
                >
                  {CLASS_LABELS[key]}
                </button>
              );
            })}
          </div>
          <span className="font-mono-meter text-xs text-[#8a9984]">
            当前显示 {visible.length} / {ANOMALIES.length} 项
          </span>
        </div>

        {/* Grid */}
        <div className="horror-scroll grid flex-1 grid-cols-1 gap-3.5 overflow-y-auto p-6 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((item) => (
            <article
              key={item.id}
              className="flex flex-col justify-between border border-[#588060]/30 bg-[#0d1510] p-4"
            >
              <div>
                <div className="flex items-baseline justify-between gap-2 border-b border-[#588060]/20 pb-2">
                  <h3 className="font-serif-cn text-[15px] font-bold tracking-wider text-[#efe8d0]">
                    {String(item.id).padStart(2, '0')}. {item.name}
                  </h3>
                  <span className="font-mono-meter shrink-0 text-[11px] text-[#e2b857]">
                    {item.klass === 'N' ? '基准' : `${item.klass} 类`}
                  </span>
                </div>
                <p className="mt-2.5 text-[13px] leading-relaxed text-[#cfd6c2]/85">{item.desc}</p>
                <p className="mt-2.5 text-[12px] italic leading-relaxed text-[#df6c62]">
                  「{item.note}」
                </p>
              </div>
              <p className="font-mono-meter mt-3 border-t border-dashed border-[#588060]/25 pt-2 text-[11px] text-[#84c490]">
                处置：{item.hint}
              </p>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
