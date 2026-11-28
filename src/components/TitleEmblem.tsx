import React from 'react';
import { GAME_META } from '../data/gameData';

interface TitleEmblemProps {
  layout: 'left' | 'poster';
  accentHex: string;
}

/**
 * Bespoke 1999 Chinese enamel residential building-plaque + crimson seal SVG title lockup.
 * Replaces generic centered SimSun text + boxed REC header with an iconic diegetic artifact.
 */
export const TitleEmblem: React.FC<TitleEmblemProps> = ({ layout, accentHex }) => {
  const isPoster = layout === 'poster';

  return (
    <div className={isPoster ? 'flex flex-col items-center text-center' : 'flex flex-col items-start text-left'}>
      {/* Quiet unboxed lead-print metadata line (zero pill badges) */}
      <div className="font-mono-meter mb-3.5 flex items-center gap-2.5 text-[11px] tracking-[0.2em] text-[#d5c9a1]/80">
        <span>城南供电所</span>
        <span aria-hidden="true" className="text-[#b52a24]">·</span>
        <span>1999-11-27</span>
        <span aria-hidden="true" className="text-[#b52a24]">·</span>
        <span>供南字第 044 号</span>
      </div>

      {/* Diegetic 1999 Enamel Building Plaque + Crimson Seal SVG Lockup */}
      <div className={`relative ${isPoster ? 'w-full max-w-[360px]' : 'w-full max-w-[490px]'}`}>
        <svg
          viewBox="0 0 540 164"
          className="h-auto w-full overflow-visible select-none"
          role="img"
          aria-label={`${GAME_META.title} ${GAME_META.subtitle}`}
        >
          <defs>
            <linearGradient id="plaqueBg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1d392a" stopOpacity="0.94" />
              <stop offset="55%" stopColor="#13261c" stopOpacity="0.96" />
              <stop offset="100%" stopColor="#0c1711" stopOpacity="0.97" />
            </linearGradient>
            <linearGradient id="rustScratch" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#7a3520" stopOpacity="0.55" />
              <stop offset="50%" stopColor="#422116" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#822f22" stopOpacity="0.45" />
            </linearGradient>
            <filter id="plaqueShadow" x="-10%" y="-15%" width="125%" height="145%">
              <feDropShadow dx="0" dy="10" stdDeviation="12" floodColor="#000000" floodOpacity="0.82" />
            </filter>
          </defs>

          {/* Main weathered enamel plate */}
          <g filter="url(#plaqueShadow)">
            <rect
              x="4"
              y="12"
              width="454"
              height="136"
              rx="2"
              fill="url(#plaqueBg)"
              stroke="#d9c084"
              strokeOpacity="0.55"
              strokeWidth="2"
            />
            {/* Inner recessed enamel hairline */}
            <rect
              x="12"
              y="20"
              width="438"
              height="120"
              rx="1"
              fill="none"
              stroke="#d9c084"
              strokeOpacity="0.24"
              strokeWidth="1"
            />
            {/* Top enamel bevel highlight */}
            <line x1="14" y1="21" x2="448" y2="21" stroke="#f5ecd0" strokeOpacity="0.22" strokeWidth="1" />
            {/* Subtle aged rust patches along edges */}
            <rect x="5" y="13" width="452" height="6" fill="url(#rustScratch)" opacity="0.65" />
            <rect x="5" y="142" width="180" height="5" fill="#5e2419" opacity="0.45" />
            <path d="M 432 22 L 456 22 L 456 48 Z" fill="#4f2018" opacity="0.4" />

            {/* Four rusted corner rivets */}
            {[
              [22, 30],
              [440, 30],
              [22, 130],
              [440, 130],
            ].map(([cx, cy], idx) => (
              <g key={idx}>
                <circle cx={cx} cy={cy} r="4.2" fill="#09100c" stroke="#c7b079" strokeOpacity="0.52" strokeWidth="1" />
                <line
                  x1={cx - 2.4}
                  y1={cy - 1.2}
                  x2={cx + 2.4}
                  y2={cy + 1.2}
                  stroke="#c7b079"
                  strokeOpacity="0.45"
                  strokeWidth="0.9"
                />
              </g>
            ))}

            {/* Divider line between District Name & Unit Number */}
            <line
              x1="286"
              y1="34"
              x2="286"
              y2="126"
              stroke="#d9c084"
              strokeOpacity="0.24"
              strokeWidth="1"
              strokeDasharray="3 3"
            />

            {/* "幸福里" — archaic high-contrast title lettering */}
            <text
              x="150"
              y="104"
              textAnchor="middle"
              fill="#f3ecd5"
              style={{
                fontFamily: '"ZCOOL XiaoWei", "Noto Serif SC", serif',
                fontSize: '78px',
                fontWeight: 700,
                letterSpacing: '8px',
                paintOrder: 'stroke fill',
              }}
              stroke="#070c08"
              strokeWidth="4"
            >
              幸福里
            </text>

            {/* "404" — distressed industrial stencil numerals */}
            <text
              x="366"
              y="101"
              textAnchor="middle"
              fill="#f6e7c0"
              style={{
                fontFamily: '"IBM Plex Mono", monospace',
                fontSize: '64px',
                fontWeight: 600,
                letterSpacing: '2px',
                paintOrder: 'stroke fill',
              }}
              stroke="#080d09"
              strokeWidth="4"
            >
              404
            </text>

            {/* Faint crimson blood-rust accent hairline beneath 404 */}
            <rect x="308" y="114" width="116" height="2.5" fill={accentHex} opacity="0.88" />
          </g>

          {/* Weathered Crimson Official Demolition Seal Stamp (封存待拆) */}
          <g transform="translate(454, 4) rotate(-9)">
            <rect
              x="0"
              y="0"
              width="74"
              height="74"
              rx="2"
              fill="rgba(16, 8, 7, 0.72)"
              stroke="#c7362c"
              strokeWidth="2.8"
              strokeDasharray="46 3 22 2 55 2 30 3"
            />
            <rect
              x="5"
              y="5"
              width="64"
              height="64"
              fill="none"
              stroke="#c7362c"
              strokeOpacity="0.55"
              strokeWidth="1"
            />
            <text
              x="37"
              y="32"
              textAnchor="middle"
              fill="#d64237"
              style={{
                fontFamily: '"Noto Serif SC", serif',
                fontSize: '18px',
                fontWeight: 900,
                letterSpacing: '4px',
              }}
            >
              封存
            </text>
            <text
              x="37"
              y="57"
              textAnchor="middle"
              fill="#d64237"
              style={{
                fontFamily: '"Noto Serif SC", serif',
                fontSize: '18px',
                fontWeight: 900,
                letterSpacing: '4px',
              }}
            >
              待拆
            </text>
          </g>
        </svg>
      </div>

      {/* Subtitle with vintage lead-print letter-spacing */}
      <div
        className={`mt-3 flex items-center gap-3 ${
          isPoster ? 'justify-center' : 'justify-start'
        }`}
      >
        <span className="h-px w-8 bg-[#b52a24]/80" aria-hidden="true" />
        <p className="font-serif-cn text-[17px] font-semibold tracking-[0.45em] text-[#de4c42] sm:text-[20px]">
          {GAME_META.subtitle}
        </p>
        {isPoster && <span className="h-px w-8 bg-[#b52a24]/80" aria-hidden="true" />}
      </div>
    </div>
  );
};
