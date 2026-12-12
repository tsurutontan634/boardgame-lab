// エディタで使う小さな入力部品。

import { useEffect, useId, useState, type ReactNode } from 'react';
import { PALETTE, TOKEN_KINDS, type GameDef, type PaletteColor, type TokenKind } from '../../engine';
import { TokenIcon } from '../table/pieces';

/** 見出しと入力を縦に並べた1項目。 */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="ed-field">
      <span className="ed-label">{label}</span>
      {children}
      {hint && <span className="ed-hint">{hint}</span>}
    </div>
  );
}

interface StepperProps {
  /** 読み上げ用の名前（例：枚数）。 */
  label: string;
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
}

/** 数を − ＋ で増減する入力。直接打ち込むこともできる。 */
export function Stepper({ label, value, min = 0, max, onChange }: StepperProps) {
  // 打っている途中（空や「-」だけ）の文字も保てるよう、表示用の文字は別に持つ
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);

  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));
  return (
    <span className="stepper">
      <button type="button" aria-label={`${label}を1減らす`} disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>
        −
      </button>
      <input
        type="text"
        inputMode={min < 0 ? 'text' : 'numeric'}
        aria-label={label}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(clamp(n));
        }}
        onBlur={() => setText(String(value))}
      />
      <button type="button" aria-label={`${label}を1増やす`} disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>
        ＋
      </button>
    </span>
  );
}

interface CounterSelectProps {
  def: GameDef;
  label: string;
  value: string;
  onChange: (counterId: string) => void;
  /** 「なし」を選べるようにするときの表示。選ぶと onChange に空文字が渡る。 */
  none?: string;
}

/** 数値（コイン、得点など）を選ぶ。 */
export function CounterSelect({ def, label, value, onChange, none }: CounterSelectProps) {
  const known = value === '' || def.counters.some((c) => c.id === value);
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {none !== undefined && <option value="">{none}</option>}
      {!known && <option value={value}>（なくなった数値）</option>}
      {def.counters.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

const COLOR_NAME: Record<PaletteColor, string> = {
  red: '赤',
  blue: '青',
  green: '緑',
  yellow: '黄',
  purple: '紫',
  orange: 'オレンジ',
  pink: 'ピンク',
  gray: '灰色',
  cyan: '水色',
  brown: '茶色',
};

export function ColorPicker({ value, onChange }: { value: PaletteColor; onChange: (color: PaletteColor) => void }) {
  const name = useId();
  return (
    <div className="swatches" role="radiogroup" aria-label="色">
      {PALETTE.map((color) => (
        <label key={color} className={`swatch c-${color}${color === value ? ' is-on' : ''}`} title={COLOR_NAME[color]}>
          <input type="radio" name={name} checked={color === value} onChange={() => onChange(color)} />
          <span className="visually-hidden">{COLOR_NAME[color]}</span>
        </label>
      ))}
    </div>
  );
}

const TOKEN_NAME: Record<TokenKind, string> = {
  coin: 'コイン',
  star: '星',
  heart: 'ハート',
  cube: '四角いコマ',
  gem: '宝石',
};

export function TokenPicker({ value, onChange }: { value: TokenKind; onChange: (kind: TokenKind) => void }) {
  const name = useId();
  return (
    <div className="token-picker" role="radiogroup" aria-label="トークンの形">
      {TOKEN_KINDS.map((kind) => (
        <label key={kind} className={kind === value ? 'token-choice is-on' : 'token-choice'} title={TOKEN_NAME[kind]}>
          <input type="radio" name={name} checked={kind === value} onChange={() => onChange(kind)} />
          <TokenIcon kind={kind} size={22} />
          <span className="visually-hidden">{TOKEN_NAME[kind]}</span>
        </label>
      ))}
    </div>
  );
}

/** カードの絵に使いやすい絵文字。ここにないものは、下の入力欄に直接入れられる。 */
export const EMOJI_CHOICES = [
  '🌾', '🌳', '🌻', '🍎', '🍞', '🐟', '🐑', '🐝', '⛏️', '🪵', '💎', '🪙',
  '🏠', '🏰', '🗼', '⛩️', '🏮', '🗿', '🌉', '⚓', '🛒', '🍡', '🏭', '🔨',
  '🎒', '🤝', '🔍', '👑', '🧙', '🧑‍🌾', '🧑‍🍳', '🥷', '🐉', '🦊', '🐈', '🦉',
  '⚔️', '🛡️', '🏹', '🔮', '📜', '🗝️', '🔐', '💱', '🎲', '🎁', '🔥', '💧',
  '⭐', '🌙', '☀️', '⛰️', '🌊', '⚡', '❄️', '🍀', '🎵', '🚀', '⏳', '❤️',
];
