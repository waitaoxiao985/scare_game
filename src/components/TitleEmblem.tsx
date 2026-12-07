import React from 'react';
import { GAME_META } from '../data/gameData';

interface TitleEmblemProps {
  layout: 'left' | 'poster';
  accentHex: string;
  /**
   * 内部候选（定稿为 ember）：
   * - ember（默认）：404 采用旧门牌红漆处理（暗血红），「幸福里」保持骨白浓墨；
   * - ink：全篇骨白浓墨的备选方案（?logo=ink 可切换对比）。
   */
  variant?: 'ink' | 'ember';
}

interface BrushChar {
  ch: string;
  x: number;
  y: number;
  size: number;
  rotate: number;
  opacity: number;
  /** 额外描边加粗：数字更重，像门牌漆字 */
  weight: number;
}

/**
 * 标题笔序：三字「幸福里」大小错落，数字「404」整体压得更低、更重、更歪，
 * 每字独立旋转，模拟同一个人但手在抖的一口气写完。
 * 坐标基于 viewBox 646 × 250（Ma Shan Zheng 汉字 advance = 1em，数字 4≈0.442em / 0≈0.402em）。
 */
const BRUSH_CHARS: readonly BrushChar[] = [
  { ch: '幸', x: 6, y: 166, size: 134, rotate: -1.8, opacity: 0.97, weight: 1.3 },
  { ch: '福', x: 138, y: 161, size: 136, rotate: 1.3, opacity: 1, weight: 1.3 },
  { ch: '里', x: 274, y: 168, size: 133, rotate: -1.1, opacity: 0.98, weight: 1.3 },
  { ch: '4', x: 410, y: 176, size: 160, rotate: -7, opacity: 1, weight: 2.4 },
  { ch: '0', x: 480, y: 171, size: 163, rotate: 2.8, opacity: 0.96, weight: 2.4 },
  { ch: '4', x: 547, y: 179, size: 160, rotate: -3.6, opacity: 0.94, weight: 2.4 },
];

const BRUSH_FONT = '"Ma Shan Zheng", "ZCOOL XiaoWei", "Noto Serif SC", serif';

/**
 * 手作主视觉：不再有矩形招牌 / 角点螺丝 / 装饰绿线。
 * 整块标题是「直接写在墙上的墨」：渗墨阴影 + 抖边主墨 + 干刷颗粒 + 墙皮血锈渍，
 * 404 定稿为旧门牌红漆（ember），仅在盯视时可见的极轻呼吸与墨光流动，关闭动效（prefers-reduced-motion）时完全静止。
 */
export const TitleEmblem: React.FC<TitleEmblemProps> = ({
  layout,
  accentHex,
  variant = 'ember',
}) => {
  const isPoster = layout === 'poster';
  const ember = variant === 'ember';
  const uid = `title-ink-${layout}-${variant}`;

  const inkFill = `url(#${uid}-ink-grad)`;
  const digitFill = ember ? `url(#${uid}-ember-grad)` : inkFill;

  const renderChars = (fill: string, digitColor?: string, plainStroke = false) =>
    BRUSH_CHARS.map((c, index) => {
      const isDigit = c.ch !== '幸' && c.ch !== '福' && c.ch !== '里';
      const stroke = plainStroke ? 'none' : digitColor && isDigit ? '#4a140d' : fill;
      return (
        <text
          key={`${c.ch}-${index}`}
          x={c.x}
          y={c.y}
          fontFamily={BRUSH_FONT}
          fontSize={c.size}
          fill={digitColor && isDigit ? digitColor : fill}
          opacity={c.opacity}
          stroke={stroke}
          strokeOpacity={plainStroke ? 0 : digitColor && isDigit ? 0.5 : 0.9}
          strokeWidth={plainStroke ? 0 : digitColor && isDigit ? 1.4 : c.weight}
          paintOrder="stroke fill"
          transform={`rotate(${c.rotate} ${c.x} ${c.y})`}
        >
          {c.ch}
        </text>
      );
    });

  return (
    <div
      className={
        isPoster ? 'flex flex-col items-center text-center' : 'flex flex-col items-start text-left'
      }
    >
      {/* Quiet unboxed lead-print metadata line (zero pill badges, accent synced to active mood) */}
      <div className="font-mono-meter mb-3.5 flex items-center gap-2.5 text-[11px] tracking-[0.2em] text-[#d5c9a1]/80">
        <span>城南供电所</span>
        <span
          aria-hidden="true"
          className="transition-colors duration-300"
          style={{ color: accentHex }}
        >
          ·
        </span>
        <span>1999-11-27</span>
        <span
          aria-hidden="true"
          className="transition-colors duration-300"
          style={{ color: accentHex }}
        >
          ·
        </span>
        <span
          className="transition-colors duration-300"
          style={{ color: accentHex, opacity: 0.9 }}
        >
          供南字第 044 号
        </span>
      </div>

      {/* Brush wordmark: ink on the corridor wall, no plaque, no screws, no underline */}
      <div
        className={`title-logo-breathe relative ${
          isPoster ? 'w-full max-w-[360px]' : 'w-full max-w-[520px]'
        }`}
      >
        <svg
          viewBox="0 0 646 250"
          className="h-auto w-full overflow-visible select-none"
          role="img"
          aria-label={`${GAME_META.title} ${GAME_META.subtitle}`}
        >
          <defs>
            <linearGradient
              id={`${uid}-ink-grad`}
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="46"
              x2="0"
              y2="212"
            >
              <stop offset="0%" stopColor="#fbf5e3" />
              <stop offset="42%" stopColor="#eee3c8" />
              <stop offset="100%" stopColor="#d2c4a2" />
            </linearGradient>

            <linearGradient
              id={`${uid}-ember-grad`}
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="40"
              x2="0"
              y2="208"
            >
              <stop offset="0%" stopColor="#ec6450" />
              <stop offset="46%" stopColor="#b03824" />
              <stop offset="100%" stopColor="#7a1d10" />
            </linearGradient>

            <radialGradient id={`${uid}-stain`}>
              <stop offset="0%" stopColor="#8e2f22" stopOpacity="0.5" />
              <stop offset="55%" stopColor="#5f231b" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#000000" stopOpacity="0" />
            </radialGradient>

            <linearGradient
              id={`${uid}-sheen`}
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="0"
              x2="646"
              y2="0"
            >
              <stop offset="0%" stopColor="#fff8e2" stopOpacity="0" />
              <stop offset="40%" stopColor="#fff8e2" stopOpacity="0" />
              <stop offset="52%" stopColor="#fff8e2" stopOpacity="0.55" />
              <stop offset="64%" stopColor="#fff8e2" stopOpacity="0" />
              <stop offset="100%" stopColor="#fff8e2" stopOpacity="0" />
            </linearGradient>

            {/* 渗墨：暗色墨晕，让字像吃进墙皮而不是浮在表面 */}
            <filter id={`${uid}-bleed`} x="-14%" y="-22%" width="128%" height="144%">
              <feGaussianBlur stdDeviation="2.6" />
            </filter>

            {/* 墨身：低频湍流把轮廓撕出毛笔毛边，再轻微晕开 */}
            <filter
              id={`${uid}-ink`}
              x="-16%"
              y="-22%"
              width="132%"
              height="146%"
              colorInterpolationFilters="sRGB"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.017 0.027"
                numOctaves="4"
                seed="17"
                result="warp"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="warp"
                scale="7"
                xChannelSelector="R"
                yChannelSelector="G"
                result="rough"
              />
              <feGaussianBlur in="rough" stdDeviation="0.32" />
            </filter>

            {/* 干刷颗粒：mask 上的高频噪点，啃出飞白与缺墨 */}
            <filter id={`${uid}-dry-grain`} x="0%" y="0%" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.52" numOctaves="3" seed="6" />
              <feColorMatrix
                type="matrix"
                values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 3.4 -0.72"
              />
            </filter>
            <mask
              id={`${uid}-dry-mask`}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width="646"
              height="250"
            >
              <rect x="0" y="0" width="646" height="250" fill="#ffffff" filter={`url(#${uid}-dry-grain)`} />
            </mask>
          </defs>

          {/* 墙皮血锈 / 潮渍：极淡，只做底味 */}
          <g aria-hidden="true">
            <ellipse
              cx="520"
              cy="148"
              rx="128"
              ry="54"
              fill={`url(#${uid}-stain)`}
              opacity="0.5"
              transform="rotate(-5 520 148)"
            />
            <ellipse cx="296" cy="208" rx="84" ry="16" fill={`url(#${uid}-stain)`} opacity="0.22" />
          </g>

          {/* 渗墨阴影层 */}
          <g aria-hidden="true" fill="#0c0b08" opacity="0.72" filter={`url(#${uid}-bleed)`}>
            {renderChars('#0c0b08')}
          </g>

          {/* 主墨层：干刷 mask 啃出飞白，保留完整可读性 */}
          <g
            aria-hidden="true"
            filter={`url(#${uid}-ink)`}
            mask={`url(#${uid}-dry-mask)`}
          >
            {renderChars(inkFill, ember ? digitFill : undefined)}
          </g>

          {/* 墨光：极慢的一次扫过，只在暗处细看才察觉 */}
          <g
            aria-hidden="true"
            className="ink-sheen"
            fill={`url(#${uid}-sheen)`}
            opacity="0"
          >
            {renderChars(`url(#${uid}-sheen)`, undefined, true)}
          </g>

          {/* 溅墨与滴痕：404 一带更像旧门牌被反复刷漆 */}
          <g aria-hidden="true" opacity="0.82">
            <circle cx="391" cy="126" r="2.3" fill={ember ? '#a53326' : '#d8cdae'} />
            <circle cx="381" cy="153" r="1.2" fill={ember ? '#a53326' : '#d8cdae'} opacity="0.7" />
            <circle cx="626" cy="116" r="2.7" fill={ember ? '#a53326' : '#d8cdae'} />
            <circle cx="612" cy="94" r="1.3" fill={ember ? '#a53326' : '#d8cdae'} opacity="0.75" />
            <circle cx="590" cy="198" r="1.7" fill={ember ? '#a53326' : '#d8cdae'} opacity="0.6" />
            <ellipse
              cx="632"
              cy="158"
              rx="4.6"
              ry="1.9"
              fill={ember ? '#a53326' : '#d8cdae'}
              opacity="0.5"
              transform="rotate(24 632 158)"
            />
            <path
              d="M 303 214 q 3.5 13 -1.5 25 q 7 -10 7.5 -24 z"
              fill={ember ? '#a53326' : '#cdc2a4'}
              opacity="0.45"
            />
          </g>

          {/* 1999 年封存待拆红章：保留辨识度，压在墨迹右上角 */}
          <g
            aria-hidden="true"
            transform="translate(552, 2) rotate(-9)"
            stroke="#c7362c"
            fill="none"
          >
            <rect
              x="0"
              y="0"
              width="76"
              height="76"
              rx="2"
              fill="rgba(16, 8, 7, 0.72)"
              strokeWidth="2.8"
              strokeDasharray="46 3 22 2 55 2 30 3"
            />
            <rect
              x="5"
              y="5"
              width="66"
              height="66"
              fill="none"
              strokeOpacity="0.55"
              strokeWidth="1"
            />
            <text
              x="38"
              y="33"
              textAnchor="middle"
              fill="#d64237"
              stroke="none"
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
              x="38"
              y="59"
              textAnchor="middle"
              fill="#d64237"
              stroke="none"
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

      {/* Subtitle with vintage lead-print letter-spacing, accent synced with carousel mood */}
      <div
        className={`mt-3 flex items-center gap-3 ${
          isPoster ? 'justify-center' : 'justify-start'
        }`}
      >
        <span
          className="h-px w-8 transition-colors duration-300"
          style={{ backgroundColor: accentHex, opacity: 0.82 }}
          aria-hidden="true"
        />
        <p
          className="font-serif-cn text-[17px] font-semibold tracking-[0.45em] transition-colors duration-300 sm:text-[20px]"
          style={{ color: accentHex }}
        >
          {GAME_META.subtitle}
        </p>
        {isPoster && (
          <span
            className="h-px w-8 transition-colors duration-300"
            style={{ backgroundColor: accentHex, opacity: 0.82 }}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );
};
