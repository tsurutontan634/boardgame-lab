// 卓の上に置く小さな部品：プレイヤーのコマ（ミープル）と、数値を表すトークン。

import type React from 'react';
import type { GameDef, PaletteColor, TokenKind } from '../../engine';

/** プレイヤーの色。席の順に割り当てる。 */
export const PLAYER_COLORS: PaletteColor[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'gray'];

export function playerColor(index: number): PaletteColor {
  return PLAYER_COLORS[index % PLAYER_COLORS.length];
}

const MEEPLE_PATH =
  'M50 8C41 8 34 15 34 24c0 4 1 7 3 10C22 38 6 44 6 54c0 6 6 8 12 7 6-1 10-3 14-3-2 12-10 24-14 34h24c2-8 5-16 8-20 3 4 6 12 8 20h24c-4-10-12-22-14-34 4 0 8 2 14 3 6 1 12-1 12-7 0-10-16-16-31-20 2-3 3-6 3-10 0-9-7-16-16-16z';

interface MeepleProps {
  color: PaletteColor;
  size?: number;
  /** 読み上げ用の名前。省略すると飾りとして扱う。 */
  label?: string;
}

export function Meeple({ color, size = 24, label }: MeepleProps) {
  return (
    <svg
      className={`meeple p-${color}`}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={MEEPLE_PATH} />
    </svg>
  );
}

export function TokenIcon({ kind, size = 18 }: { kind: TokenKind; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true } as const;
  switch (kind) {
    case 'coin':
      return (
        <svg {...common} className="tok-svg t-coin">
          <circle cx="12" cy="12" r="10.5" className="rim" />
          <circle cx="12" cy="12" r="7.5" className="face" />
          <path d="M7.5 9.5a5.5 5.5 0 0 1 4-3" className="shine" />
        </svg>
      );
    case 'star':
      return (
        <svg {...common} className="tok-svg t-star">
          <path d="M12 2.2l3 6.4 7 .9-5.1 4.8 1.3 6.9L12 17.9l-6.2 3.3 1.3-6.9L2 9.5l7-.9z" />
        </svg>
      );
    case 'heart':
      return (
        <svg {...common} className="tok-svg t-heart">
          <path d="M12 21s-7.5-4.6-9.5-9.3C1 8 3.2 4.5 6.7 4.5c2 0 3.6 1 5.3 3 1.7-2 3.3-3 5.3-3 3.5 0 5.7 3.5 4.2 7.2C19.5 16.4 12 21 12 21z" />
        </svg>
      );
    case 'gem':
      // カットの入った宝石。面ごとに明るさを変えて、光って見えるようにする
      return (
        <svg {...common} className="tok-svg t-gem">
          <path className="gem-body" d="M6.5 3.5h11l4 5.5-9.5 12.5L2.5 9z" />
          <path className="gem-top" d="M6.5 3.5h11l4 5.5h-19z" />
          <path className="gem-shine" d="M8.6 5.2h3.2l-1.6 3.8H6.3z" />
          <path className="gem-edge" d="M2.5 9h19M8.2 9 12 21.5 15.8 9M6.5 3.5 8.2 9l3.8-5.5L15.8 9l1.7-5.5" />
        </svg>
      );
    case 'cube':
      return (
        <svg {...common} className="tok-svg t-cube">
          <rect x="4" y="4" width="16" height="16" rx="3.5" />
        </svg>
      );
  }
}

/**
 * 席に並べる数値の、上限までの進み具合（上限のない数値には何もしない）。
 * 返した className と style を付けると、数の下に細いバーが出る。
 */
export function counterMeter(
  def: GameDef,
  counter: string,
  value: number,
): { className: string; style?: React.CSSProperties } {
  const c = def.counters.find((x) => x.id === counter);
  const max = c?.max;
  if (!max) return { className: 'seat-counter' };
  const fill = Math.max(0, Math.min(1, value / max));
  const color = c.color ? ` c-${c.color}` : '';
  return {
    className: `seat-counter has-max${color}${fill >= 1 ? ' is-full' : ''}`,
    style: { '--fill': fill } as React.CSSProperties,
  };
}

/** 定義された数値（コイン、得点など）のトークン。名前は読み上げ用に付ける。 */
export function CounterIcon({ def, counter, size }: { def: GameDef; counter: string; size?: number }) {
  const c = def.counters.find((x) => x.id === counter);
  return (
    <span
      className={c?.color ? `tok has-color c-${c.color}` : 'tok'}
      role="img"
      aria-label={c?.name ?? counter}
      title={c?.name ?? counter}
    >
      <TokenIcon kind={c?.token ?? 'cube'} size={size} />
    </span>
  );
}
