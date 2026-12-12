/**
 * カードの絵（このサイトのために描いた、ころんとした絵柄のイラスト集）。
 *
 * カードの icon に `art:apple` のように書くと、その絵が出る。
 * これまでの絵文字（🍎 など）で作ったカードも、対応する絵があれば絵で出す。
 * 絵はすべて 64×64 の中に、こげ茶の太めの線・平らな色・白い光で描く。
 */
import type { ReactNode } from 'react';

const INK = '#4b3428';
const WHITE = '#fffdf7';

/** にっこり顔。x, y は両目の真ん中。 */
function Face({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g stroke="none">
      <ellipse cx={x - 5 * s} cy={y} rx={1.7 * s} ry={2.1 * s} fill={INK} />
      <ellipse cx={x + 5 * s} cy={y} rx={1.7 * s} ry={2.1 * s} fill={INK} />
      <ellipse cx={x - 8.6 * s} cy={y + 3.6 * s} rx={2.7 * s} ry={1.7 * s} fill="#ff8fa3" opacity={0.6} />
      <ellipse cx={x + 8.6 * s} cy={y + 3.6 * s} rx={2.7 * s} ry={1.7 * s} fill="#ff8fa3" opacity={0.6} />
      <path
        d={`M${x - 2.2 * s} ${y + 2.6 * s}q${2.2 * s} ${2.6 * s} ${4.4 * s} 0`}
        fill="none"
        stroke={INK}
        strokeWidth={1.8 * s}
      />
    </g>
  );
}

/** 白い光。 */
function Shine({ x, y, rx = 2.6, ry = 4.4, r = -25 }: { x: number; y: number; rx?: number; ry?: number; r?: number }) {
  return (
    <ellipse cx={x} cy={y} rx={rx} ry={ry} fill="#fff" opacity={0.75} stroke="none" transform={`rotate(${r} ${x} ${y})`} />
  );
}

/** 縁取りのある太い線（鍵の柄、錨など）。 */
function Bar({ d, color, w = 4.5 }: { d: string; color: string; w?: number }) {
  return (
    <>
      <path d={d} fill="none" stroke={INK} strokeWidth={w + 5} />
      <path d={d} fill="none" stroke={color} strokeWidth={w} />
    </>
  );
}

/** ハート（いくつかの絵で使う）。 */
const HEART = 'M32 54C18 44 8 36 8 24a12 12 0 0 1 24-4 12 12 0 0 1 24 4c0 12-10 20-24 30z';

/** 星（いくつかの絵で使う）。 */
const STAR =
  'M32 10L38.5 25.1 54.8 26.6 42.5 37.4 46.1 53.4 32 45 17.9 53.4 21.5 37.4 9.2 26.6 25.5 25.1z';

interface ArtDef {
  label: string;
  /** この絵に置きかえる、これまでの絵文字。 */
  emoji?: string[];
  draw: () => ReactNode;
}

const ART: Record<string, ArtDef> = {
  // ---- くだもの・たべもの ----
  apple: {
    label: 'りんご',
    emoji: ['🍎'],
    draw: () => (
      <>
        <path d="M33 21c1-5 2-8 4-10" fill="none" />
        <path d="M35 15c4-5 10-5 12-3-2 4-7 6-12 3z" fill="#7cc463" />
        <path d="M32 21c-6-5-19-4-21 8-2 13 6 26 14 26 3 0 4-1.5 7-1.5s4 1.5 7 1.5c8 0 16-13 14-26-2-12-15-13-21-8z" fill="#ef5f57" />
        <Shine x={20} y={30} />
        <Face x={32} y={38} />
      </>
    ),
  },
  lemon: {
    label: 'レモン',
    emoji: ['🍋'],
    draw: () => (
      <>
        <path d="M33 17c3-5 9-6 12-4-2 4-7 6-12 4z" fill="#7cc463" />
        <path d="M7 34c4-10 14-17 25-17s21 7 25 17c-4 10-14 17-25 17S11 44 7 34z" fill="#f9d64a" />
        <Shine x={19} y={29} rx={2.4} ry={4} r={50} />
        <Face x={32} y={34} />
      </>
    ),
  },
  grapes: {
    label: 'ぶどう',
    emoji: ['🍇'],
    draw: () => (
      <>
        <path d="M32 18v-7" fill="none" />
        <path d="M33 14c4-4 10-4 12-1-3 4-8 4-12 1z" fill="#7cc463" />
        {[
          [22, 25],
          [32, 24],
          [42, 25],
          [27, 35],
          [37, 35],
          [32, 45],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={7} fill="#9a6ad6" />
        ))}
        <circle cx={32} cy={34} r={8} fill="#9a6ad6" stroke="none" />
        <Shine x={20} y={23} rx={1.6} ry={2.6} />
        <Face x={32} y={34} s={0.8} />
      </>
    ),
  },
  orange: {
    label: 'みかん',
    emoji: ['🍊'],
    draw: () => (
      <>
        <path d="M32 18c2-5 8-7 12-5-2 4-7 6-12 5z" fill="#7cc463" />
        <circle cx={32} cy={37} r={19} fill="#f8993c" />
        <circle cx={32} cy={19.5} r={1.6} fill={INK} stroke="none" />
        <Shine x={21} y={30} />
        <Face x={32} y={38} />
      </>
    ),
  },
  chestnut: {
    label: 'くり',
    emoji: ['🌰'],
    draw: () => (
      <>
        <path d="M32 11c11 6 22 17 22 29 0 8-10 14-22 14S10 48 10 40c0-12 11-23 22-29z" fill="#b06e3c" />
        <path d="M11 43c5 5 37 5 42 0 0 7-9 11-21 11s-21-4-21-11z" fill="#f0d3a3" />
        <Shine x={23} y={26} />
        <Face x={32} y={33} />
      </>
    ),
  },
  bread: {
    label: 'パン',
    emoji: ['🍞'],
    draw: () => (
      <>
        <path d="M10 30c0-10 10-14 22-14s22 4 22 14c0 4-3 6-6 6v14c0 3-2 5-5 5H21c-3 0-5-2-5-5V36c-3 0-6-2-6-6z" fill="#eeb96f" />
        <path d="M16 27c2-5 8-7 16-7s14 2 16 7" fill="none" opacity={0.35} />
        <Face x={32} y={41} />
      </>
    ),
  },
  dango: {
    label: 'だんご',
    emoji: ['🍡'],
    draw: () => (
      <>
        <path d="M32 6v54" fill="none" stroke="#c98b52" strokeWidth={3} />
        <circle cx={32} cy={46} r={9.5} fill="#a8d68c" />
        <circle cx={32} cy={32} r={9.5} fill={WHITE} />
        <circle cx={32} cy={18} r={9.5} fill="#f9b2c9" />
        <Shine x={27} y={15} rx={1.8} ry={3} />
        <Face x={32} y={32} s={0.75} />
      </>
    ),
  },

  // ---- しぜん ----
  fish: {
    label: 'さかな',
    emoji: ['🐟', '🐠'],
    draw: () => (
      <>
        <path d="M46 24c-2-5-8-9-14-8" fill="#4f8fd6" />
        <path d="M8 33c6-11 19-15 31-11 4 1 7 4 10 7l8-7v21l-8-7c-3 3-6 6-10 7-12 4-25 0-31-10z" fill="#5fa4ea" />
        <path d="M35 27q3 6 0 12M41 27q3 6 0 12" fill="none" strokeWidth={2} opacity={0.5} />
        <Shine x={18} y={27} rx={2} ry={3.4} r={60} />
        <Face x={21} y={33} s={0.75} />
      </>
    ),
  },
  clover: {
    label: 'クローバー',
    emoji: ['🍀', '☘️'],
    draw: () => (
      <>
        <path d="M32 40c0 8 2 13 7 17" fill="none" stroke="#3f8f3a" strokeWidth={3} />
        <circle cx={23} cy={23} r={10} fill="#6cc05c" />
        <circle cx={41} cy={23} r={10} fill="#6cc05c" />
        <circle cx={23} cy={39} r={10} fill="#6cc05c" />
        <circle cx={41} cy={39} r={10} fill="#6cc05c" />
        <circle cx={32} cy={31} r={10} fill="#6cc05c" stroke="none" />
        <Shine x={19} y={19} rx={2} ry={3.2} />
        <Face x={32} y={31} s={0.85} />
      </>
    ),
  },
  sakura: {
    label: 'さくら',
    emoji: ['🌸', '💮'],
    draw: () => (
      <>
        {[0, 72, 144, 216, 288].map((a) => (
          <path
            key={a}
            d="M32 31c-7-6-9-15-5-20 2-2 4-1 5 1 1-2 3-3 5-1 4 5 2 14-5 20z"
            fill="#f9b2c9"
            transform={`rotate(${a} 32 32)`}
          />
        ))}
        <circle cx={32} cy={32} r={9} fill="#f9b2c9" stroke="none" />
        <Face x={32} y={31} s={0.75} />
      </>
    ),
  },
  stone: {
    label: 'いし',
    emoji: ['🪨'],
    draw: () => (
      <>
        <path d="M9 44c-2-10 6-22 19-24 10-2 23 2 27 12 3 8-2 17-12 18H17c-5 0-7-3-8-6z" fill="#aeb6c0" />
        <path d="M44 44l4-2M40 26l3 2" fill="none" opacity={0.4} />
        <Shine x={22} y={28} rx={2.4} ry={3.6} r={50} />
        <Face x={31} y={38} />
      </>
    ),
  },
  drop: {
    label: 'しずく',
    emoji: ['💧'],
    draw: () => (
      <>
        <path d="M32 7c8 12 18 22 18 33a18 18 0 0 1-36 0c0-11 10-21 18-33z" fill="#63c8e2" />
        <Shine x={23} y={36} rx={2.6} ry={5} r={15} />
        <Face x={32} y={42} />
      </>
    ),
  },
  wheat: {
    label: 'むぎ',
    emoji: ['🌾'],
    draw: () => (
      <>
        <path d="M32 58V14" fill="none" stroke="#c99a3c" strokeWidth={3} />
        {[22, 32, 42].map((y) => (
          <g key={y}>
            <ellipse cx={26} cy={y} rx={4.5} ry={7.5} fill="#f2c75c" transform={`rotate(-35 26 ${y})`} />
            <ellipse cx={38} cy={y} rx={4.5} ry={7.5} fill="#f2c75c" transform={`rotate(35 38 ${y})`} />
          </g>
        ))}
        <ellipse cx={32} cy={13} rx={4.5} ry={7.5} fill="#f2c75c" />
      </>
    ),
  },
  tree: {
    label: '木',
    emoji: ['🌳', '🌲'],
    draw: () => (
      <>
        <rect x={27} y={38} width={10} height={18} rx={3} fill="#b67c4a" />
        <path d="M32 7c8 0 13 6 13 12 5 1 9 5 9 11 0 6-5 11-11 11H21c-6 0-11-5-11-11 0-6 4-10 9-11 0-6 5-12 13-12z" fill="#6cc05c" />
        <Shine x={20} y={25} />
        <Face x={32} y={27} />
      </>
    ),
  },
  sunflower: {
    label: 'ひまわり',
    emoji: ['🌻'],
    draw: () => (
      <>
        <path d="M32 40v18" fill="none" stroke="#3f8f3a" strokeWidth={3} />
        <path d="M32 52c-4-6-10-6-13-4 3 5 9 6 13 4z" fill="#6cc05c" />
        {Array.from({ length: 12 }, (_, i) => i * 30).map((a) => (
          <ellipse key={a} cx={32} cy={13} rx={4.2} ry={8} fill="#ffd23f" transform={`rotate(${a} 32 26)`} />
        ))}
        <circle cx={32} cy={26} r={10} fill="#d08a4c" />
        <Face x={32} y={25} s={0.8} />
      </>
    ),
  },
  sheep: {
    label: 'ひつじ',
    emoji: ['🐑'],
    draw: () => (
      <>
        <path d="M22 48v8M42 48v8" fill="none" strokeWidth={4} />
        <path d="M17 24a8 8 0 0 1 14-6 8 8 0 0 1 14 2 8 8 0 0 1 5 13 8 8 0 0 1-6 14H20a8 8 0 0 1-7-13 8 8 0 0 1 4-10z" fill={WHITE} />
        <ellipse cx={14} cy={32} rx={4} ry={2.5} fill="#cfc6bd" transform="rotate(-30 14 32)" />
        <ellipse cx={50} cy={32} rx={4} ry={2.5} fill="#cfc6bd" transform="rotate(30 50 32)" />
        <Face x={32} y={34} />
      </>
    ),
  },
  bee: {
    label: 'はち',
    emoji: ['🐝'],
    draw: () => (
      <>
        <ellipse cx={27} cy={20} rx={7} ry={9} fill="#dff3ff" transform="rotate(-20 27 20)" />
        <ellipse cx={38} cy={19} rx={7} ry={9} fill="#dff3ff" transform="rotate(20 38 19)" />
        <path d="M48 36l6 0-6 3z" fill={INK} />
        <ellipse cx={32} cy={36} rx={17} ry={13} fill="#ffd23f" />
        <path d="M39 26.5v19M45 29.5v13" fill="none" strokeWidth={3.5} />
        <Face x={24} y={36} s={0.8} />
      </>
    ),
  },
  fire: {
    label: 'ほのお',
    emoji: ['🔥'],
    draw: () => (
      <>
        <path d="M32 5c4 10 16 16 16 31a16 16 0 0 1-32 0c0-8 4-12 8-16 0 6 2 8 4 9 0-9 2-17 4-24z" fill="#f8863c" />
        <path d="M32 30c3 5 9 8 9 14a9 9 0 0 1-18 0c0-6 5-9 9-14z" fill="#ffd23f" />
        <Face x={32} y={43} s={0.7} />
      </>
    ),
  },
  star: {
    label: 'ほし',
    emoji: ['⭐', '🌟'],
    draw: () => (
      <>
        <path d={STAR} fill="#ffd23f" />
        <Shine x={26} y={27} rx={1.8} ry={3} />
        <Face x={32} y={35} s={0.85} />
      </>
    ),
  },
  moon: {
    label: 'つき',
    emoji: ['🌙'],
    draw: () => (
      <>
        <path d="M40 8a24 24 0 1 0 16 36A20 20 0 0 1 40 8z" fill="#ffe27a" />
        <Face x={23} y={36} s={0.8} />
      </>
    ),
  },
  sun: {
    label: 'たいよう',
    emoji: ['☀️', '🌞'],
    draw: () => (
      <>
        {Array.from({ length: 8 }, (_, i) => i * 45).map((a) => (
          <path key={a} d="M32 5v7" fill="none" stroke="#f3a52a" strokeWidth={4} transform={`rotate(${a} 32 32)`} />
        ))}
        <circle cx={32} cy={32} r={15} fill="#ffc93c" />
        <Face x={32} y={32} />
      </>
    ),
  },
  mountain: {
    label: 'やま',
    emoji: ['⛰️', '🏔️'],
    draw: () => (
      <>
        <path d="M30 54L44 26l16 28z" fill="#7fb06c" />
        <path d="M4 54L24 16l18 38z" fill="#8fc47a" />
        <path d="M24 16l-7.4 14 4.4 3 3-3 4 3 4-3z" fill={WHITE} />
        <Face x={24} y={40} s={0.8} />
      </>
    ),
  },
  wave: {
    label: 'なみ',
    emoji: ['🌊'],
    draw: () => (
      <>
        <path d="M6 56V42c6-15 18-25 32-25 10 0 18 6 18 14-4-4-10-4-14 0 6 0 10 4 10 10-6-4-13-2-15 4-2 6 1 11 1 11z" fill="#63c8e2" />
        <path d="M44 31c3-2 7-2 9 0" fill="none" opacity={0.4} />
        <Face x={22} y={44} s={0.8} />
      </>
    ),
  },
  bolt: {
    label: 'いなずま',
    emoji: ['⚡'],
    draw: () => (
      <>
        <path d="M37 5L14 36h14l-6 23 27-33H35l7-21z" fill="#ffd23f" />
        <Shine x={30} y={14} rx={1.6} ry={3} r={35} />
      </>
    ),
  },
  snow: {
    label: 'ゆき',
    emoji: ['❄️'],
    draw: () => (
      <>
        <Bar d="M32 8v48M11.2 20l41.6 24M11.2 44l41.6-24M26 12l6 6 6-6M26 52l6-6 6 6" color="#bfe8f5" w={3.5} />
        <circle cx={32} cy={32} r={8} fill="#bfe8f5" />
        <Face x={32} y={31} s={0.6} />
      </>
    ),
  },
  heart: {
    label: 'ハート',
    emoji: ['❤️', '💗', '💖'],
    draw: () => (
      <>
        <path d={HEART} fill="#f2708f" />
        <Shine x={18} y={23} />
        <Face x={32} y={32} />
      </>
    ),
  },
  friends: {
    label: 'なかよし',
    emoji: ['🤝'],
    draw: () => (
      <>
        <path d={HEART} fill="#ffd23f" transform="translate(13 6) scale(0.62)" />
        <path d={HEART} fill="#f2708f" transform="translate(4 14) scale(0.72)" />
        <Face x={27} y={34} s={0.65} />
        <Face x={44} y={25} s={0.5} />
      </>
    ),
  },

  // ---- いきもの ----
  fox: {
    label: 'きつね',
    emoji: ['🦊'],
    draw: () => (
      <>
        <path d="M9 12l14 11h18l14-11-2 23c-2 12-12 21-21 21S13 47 11 35z" fill="#f8993c" />
        <path d="M14 17l6 5-5 4zM50 17l-6 5 5 4z" fill={INK} stroke="none" opacity={0.7} />
        <ellipse cx={32} cy={45} rx={10} ry={7} fill={WHITE} stroke="none" />
        <Face x={32} y={35} s={0.9} />
      </>
    ),
  },
  cat: {
    label: 'ねこ',
    emoji: ['🐈', '🐱'],
    draw: () => (
      <>
        <path d="M12 21l5-13 11 8h8l11-8 5 13c2 4 3 8 3 12 0 12-11 21-24 21S7 45 7 33c0-4 2-8 5-12z" fill="#f3c88f" />
        <path d="M20 21c2-2 3-2 4 0M40 21c1-2 2-2 4 0" fill="none" opacity={0.4} />
        <path d="M6 36h9M7 41l8-2M58 36h-9M57 41l-8-2" fill="none" strokeWidth={1.6} />
        <Face x={32} y={35} />
      </>
    ),
  },
  owl: {
    label: 'ふくろう',
    emoji: ['🦉'],
    draw: () => (
      <>
        <path d="M15 20l3-10 8 7M49 20l-3-10-8 7" fill="#b67c4a" />
        <ellipse cx={32} cy={36} rx={19} ry={21} fill="#b67c4a" />
        <ellipse cx={32} cy={43} rx={11} ry={12} fill="#f3d6a3" />
        <circle cx={24} cy={30} r={7} fill={WHITE} />
        <circle cx={40} cy={30} r={7} fill={WHITE} />
        <circle cx={25} cy={31} r={2.6} fill={INK} stroke="none" />
        <circle cx={39} cy={31} r={2.6} fill={INK} stroke="none" />
        <path d="M30 37l2 4 2-4z" fill="#f3b72f" />
      </>
    ),
  },

  // ---- たてもの ----
  house: {
    label: 'いえ',
    emoji: ['🏠', '🏡'],
    draw: () => (
      <>
        <rect x={40} y={14} width={7} height={12} fill="#b67c4a" />
        <rect x={15} y={30} width={34} height={25} rx={3} fill="#fff1dc" />
        <path d="M9 33L32 12l23 21z" fill="#ef6b5b" />
        <rect x={28} y={40} width={10} height={15} rx={4} fill="#b67c4a" />
        <rect x={18} y={37} width={7} height={7} rx={1.5} fill="#9fd8ef" />
      </>
    ),
  },
  castle: {
    label: 'おしろ',
    emoji: ['🏰', '🏯'],
    draw: () => (
      <>
        <path d="M32 18V6" fill="none" />
        <path d="M32 6l9 3-9 3z" fill="#ef6b5b" />
        <path d="M14 56V18h6v5h6v-5h6v5h6v-5h6v5h6v-5V56z" fill="#ece5f8" />
        <path d="M26 56V46a6 6 0 0 1 12 0v10z" fill="#9479c8" />
        <rect x={18} y={30} width={6} height={8} rx={3} fill="#9fd8ef" />
        <rect x={40} y={30} width={6} height={8} rx={3} fill="#9fd8ef" />
      </>
    ),
  },
  shrine: {
    label: 'とりい',
    emoji: ['⛩️'],
    draw: () => (
      <>
        <rect x={17} y={18} width={6} height={38} rx={1} fill="#ea5a4f" />
        <rect x={41} y={18} width={6} height={38} rx={1} fill="#ea5a4f" />
        <rect x={13} y={25} width={38} height={5} rx={1} fill="#ea5a4f" />
        <path d="M7 12c8 4 42 4 50 0l-2 8H9z" fill={INK} />
      </>
    ),
  },
  tower: {
    label: 'とう',
    emoji: ['🗼'],
    draw: () => (
      <>
        <path d="M22 12l10-7 10 7z" fill="#ef6b5b" />
        <rect x={24} y={12} width={16} height={9} rx={2} fill="#ffd96b" />
        <path d="M24 56l4-35h8l4 35z" fill={WHITE} />
        <path d="M26.4 34h11.2l1.2 10H25.2z" fill="#ef6b5b" />
        <rect x={18} y={54} width={28} height={5} rx={2} fill="#9aa4b1" />
      </>
    ),
  },
  lantern: {
    label: 'ちょうちん',
    emoji: ['🏮'],
    draw: () => (
      <>
        <rect x={23} y={9} width={18} height={7} rx={2} fill="#6b4a37" />
        <rect x={23} y={52} width={18} height={6} rx={2} fill="#6b4a37" />
        <path d="M19 16h26c7 8 7 28 0 36H19c-7-8-7-28 0-36z" fill="#f2705e" />
        <path d="M14 25h36M14 44h36" fill="none" strokeWidth={1.8} opacity={0.45} />
        <Shine x={19} y={30} rx={2} ry={5} r={8} />
        <Face x={32} y={34} />
      </>
    ),
  },
  monument: {
    label: 'せきぞう',
    emoji: ['🗿'],
    draw: () => (
      <>
        <path d="M19 50V25c0-9 6-15 13-15s13 6 13 15v25z" fill="#bcc4ad" />
        <rect x={13} y={48} width={38} height={9} rx={3} fill="#9aa38c" />
        <path d="M23 17c2-2 5-3 7-3" fill="none" opacity={0.4} />
        <Face x={32} y={31} />
      </>
    ),
  },

  // ---- どうぐ ----
  window: {
    label: 'まど',
    emoji: ['🪟'],
    draw: () => (
      <>
        <rect x={10} y={10} width={44} height={44} rx={8} fill="#c98b52" />
        <rect x={16} y={16} width={32} height={32} rx={4} fill="#a9e0f3" />
        <path d="M32 16v32M16 32h32" fill="none" strokeWidth={3} />
        <path d="M20 26l5-6M21 30l8-9" fill="none" stroke="#fff" strokeWidth={2.2} />
      </>
    ),
  },
  hand: {
    label: 'て',
    emoji: ['🖐️', '✋', '🖐'],
    draw: () => (
      <>
        <path
          d="M22 56c-6-3-10-9-10-16l-2-8a4 4 0 0 1 7-3l4 6V16a4 4 0 0 1 8 0v12V12a4 4 0 0 1 8 0v16V15a4 4 0 0 1 8 0v15V21a4 4 0 0 1 8 0v19c0 9-5 16-12 16z"
          fill="#fad5b8"
        />
        <ellipse cx={28} cy={46} rx={3} ry={1.8} fill="#ff8fa3" opacity={0.6} stroke="none" />
      </>
    ),
  },
  purse: {
    label: 'さいふ',
    emoji: ['👛', '👝'],
    draw: () => (
      <>
        <path d="M24 22a4 4 0 0 1 8 0M32 22a4 4 0 0 1 8 0" fill="#ffd23f" />
        <path d="M10 33c0-6 4-11 10-11h24c6 0 10 5 10 11v12c0 6-4 10-10 10H20c-6 0-10-4-10-10z" fill="#f093bb" />
        <Shine x={17} y={31} rx={2} ry={3.2} />
        <Face x={32} y={40} />
      </>
    ),
  },
  scales: {
    label: 'てんびん',
    emoji: ['⚖️'],
    draw: () => (
      <>
        <path d="M32 14v34M12 22h40M16 22l-7 14M16 22l7 14M48 22l-7 14M48 22l7 14" fill="none" />
        <circle cx={32} cy={13} r={3.5} fill="#f3c045" />
        <path d="M20 56h24l-4-8H24z" fill="#f3c045" />
        <path d="M7 36h18c0 5-4 8-9 8s-9-3-9-8zM39 36h18c0 5-4 8-9 8s-9-3-9-8z" fill="#ffd96b" />
      </>
    ),
  },
  cart: {
    label: 'かご',
    emoji: ['🛒', '🧺'],
    draw: () => (
      <>
        <circle cx={30} cy={22} r={6} fill="#ef5f57" />
        <circle cx={41} cy={20} r={7} fill="#f9d64a" />
        <path d="M6 14h7l4 10" fill="none" />
        <path d="M16 24h40l-6 21H23z" fill="#6ab3e8" />
        <path d="M27 31v8M35 31v8M43 31v8" fill="none" strokeWidth={2} opacity={0.5} />
        <circle cx={26} cy={52} r={4} fill={WHITE} />
        <circle cx={46} cy={52} r={4} fill={WHITE} />
      </>
    ),
  },
  backpack: {
    label: 'リュック',
    emoji: ['🎒'],
    draw: () => (
      <>
        <path d="M25 17c0-7 14-7 14 0" fill="none" />
        <rect x={13} y={16} width={38} height={40} rx={13} fill="#f4a24c" />
        <rect x={20} y={37} width={24} height={14} rx={5} fill="#f8c886" />
        <Face x={32} y={28} s={0.9} />
      </>
    ),
  },
  hammer: {
    label: 'かなづち',
    emoji: ['🔨', '🛠️'],
    draw: () => (
      <g transform="rotate(-35 32 32)">
        <rect x={29} y={24} width={7} height={34} rx={3} fill="#c98b52" />
        <rect x={15} y={11} width={34} height={15} rx={5} fill="#a3adba" />
        <Shine x={22} y={16} rx={1.6} ry={3} r={90} />
      </g>
    ),
  },
  pickaxe: {
    label: 'つるはし',
    emoji: ['⛏️'],
    draw: () => (
      <>
        <rect x={29} y={16} width={7} height={42} rx={3} fill="#c98b52" transform="rotate(35 32 36)" />
        <path d="M9 27C19 12 45 12 55 27c-11-6-35-6-46 0z" fill="#a3adba" />
      </>
    ),
  },
  log: {
    label: 'まるた',
    emoji: ['🪵'],
    draw: () => (
      <>
        <path d="M15 22h33a8 12 0 0 1 0 24H15z" fill="#c98b52" />
        <ellipse cx={15} cy={34} rx={8} ry={12} fill="#f3d6a3" />
        <ellipse cx={15} cy={34} rx={3.5} ry={5.5} fill="none" opacity={0.5} />
        <Face x={35} y={33} s={0.8} />
      </>
    ),
  },
  coin: {
    label: 'コイン',
    emoji: ['🪙', '💰'],
    draw: () => (
      <>
        <circle cx={32} cy={32} r={22} fill="#f6cf4a" />
        <circle cx={32} cy={32} r={16} fill="none" stroke="#c99a1c" strokeWidth={2} />
        <path d={STAR} fill="#e5b232" stroke="none" transform="translate(16.5 15) scale(0.48)" />
        <Shine x={20} y={22} rx={2.2} ry={4.4} r={-40} />
      </>
    ),
  },
  exchange: {
    label: 'こうかん',
    emoji: ['💱', '🔄', '🔁'],
    draw: () => (
      <>
        <path d="M35 14c9 0 15 4 17 11M29 50c-9 0-15-4-17-11" fill="none" strokeWidth={3} />
        <path d="M47 22l5 6 4-7zM17 42l-5-6-4 7z" fill={INK} />
        <circle cx={22} cy={24} r={11} fill="#f6cf4a" />
        <circle cx={42} cy={40} r={11} fill="#9fd8ef" />
        <circle cx={22} cy={24} r={6} fill="none" stroke="#c99a1c" strokeWidth={1.8} />
        <circle cx={42} cy={40} r={6} fill="none" stroke="#4d9cc0" strokeWidth={1.8} />
      </>
    ),
  },
  magnifier: {
    label: 'むしめがね',
    emoji: ['🔍', '🔎'],
    draw: () => (
      <>
        <path d="M39 44l5-5 13 13a3.5 3.5 0 0 1-5 5z" fill="#c98b52" />
        <circle cx={28} cy={28} r={17} fill="#a3adba" />
        <circle cx={28} cy={28} r={12} fill="#c9ecf7" />
        <path d="M21 24a8 8 0 0 1 6-6" fill="none" stroke="#fff" strokeWidth={2.6} />
      </>
    ),
  },
  lock: {
    label: 'かぎ',
    emoji: ['🔐', '🔒'],
    draw: () => (
      <>
        <Bar d="M22 30v-8a10 10 0 0 1 20 0v8" color="#c3ccd6" w={4} />
        <rect x={13} y={28} width={38} height={28} rx={8} fill="#f6c94e" />
        <circle cx={32} cy={39} r={3.8} fill={INK} stroke="none" />
        <path d="M30 41h4l1 7h-6z" fill={INK} stroke="none" />
        <Shine x={19} y={36} rx={1.8} ry={4} r={0} />
      </>
    ),
  },
  key: {
    label: 'カギ',
    emoji: ['🗝️', '🔑'],
    draw: () => (
      <g transform="rotate(-40 32 32)">
        <rect x={24} y={29} width={32} height={7} rx={2} fill="#f6c94e" />
        <rect x={44} y={34} width={5} height={8} rx={1} fill="#f6c94e" />
        <rect x={51} y={34} width={4} height={6} rx={1} fill="#f6c94e" />
        <circle cx={17} cy={32.5} r={11} fill="#f6c94e" />
        <circle cx={17} cy={32.5} r={4.2} fill={WHITE} />
      </g>
    ),
  },
  scroll: {
    label: 'まきもの',
    emoji: ['📜'],
    draw: () => (
      <>
        <rect x={14} y={14} width={36} height={36} fill="#f8e9c8" />
        <path d="M21 26h22M21 32h18M21 38h20" fill="none" strokeWidth={2} opacity={0.45} />
        <rect x={10} y={9} width={44} height={9} rx={4.5} fill="#e5c58f" />
        <rect x={10} y={46} width={44} height={9} rx={4.5} fill="#e5c58f" />
      </>
    ),
  },
  gift: {
    label: 'つつみ',
    emoji: ['🎁'],
    draw: () => (
      <>
        <path d="M32 20c-5-8-15-10-15-4s9 5 15 4zM32 20c5-8 15-10 15-4s-9 5-15 4z" fill="#ffd23f" />
        <rect x={12} y={28} width={40} height={27} rx={4} fill="#f58080" />
        <rect x={9} y={20} width={46} height={10} rx={3} fill="#f89a9a" />
        <path d="M28 20h8v35h-8z" fill="#ffd23f" />
        <Shine x={17} y={38} rx={1.8} ry={4} r={0} />
      </>
    ),
  },
  gem: {
    label: 'ほうせき',
    emoji: ['💎'],
    draw: () => (
      <>
        <path d="M17 13h30l11 15-26 29L6 28z" style={{ fill: 'var(--cc, #4fb3e0)' }} />
        <path d="M17 13h30l11 15H6z" fill="#fff" fillOpacity={0.35} />
        <path d="M32 57L22 28h20z" fill="#000" fillOpacity={0.1} stroke="none" />
        <path d="M6 28h52M22 28l10 29 10-29M17 13l5 15 10-15 10 15 5-15" fill="none" strokeWidth={2} />
        <path d="M20 16h7l-4 9h-9z" fill="#fff" opacity={0.8} stroke="none" />
        <Face x={32} y={37} s={0.75} />
      </>
    ),
  },
  crystal: {
    label: 'すいしょう',
    emoji: ['🔮'],
    draw: () => (
      <>
        <path d="M19 57l4-9h18l4 9z" fill="#b67c4a" />
        <circle cx={32} cy={30} r={19} fill="#cdb7f4" />
        <path d="M36 22l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z" fill="#fff" stroke="none" />
        <Shine x={22} y={22} rx={2.6} ry={5} r={-40} />
      </>
    ),
  },
  crown: {
    label: 'かんむり',
    emoji: ['👑'],
    draw: () => (
      <>
        <path d="M10 46L8 20l12 10 12-16 12 16 12-10-2 26z" fill="#ffd23f" />
        <rect x={10} y={45} width={44} height={9} rx={2} fill="#f3b72f" />
        <circle cx={20} cy={49.5} r={2.6} fill="#ef5f57" />
        <circle cx={32} cy={49.5} r={2.6} fill="#5fa4ea" />
        <circle cx={44} cy={49.5} r={2.6} fill="#6cc05c" />
        <circle cx={8} cy={19} r={3} fill="#ffd23f" />
        <circle cx={32} cy={13} r={3} fill="#ffd23f" />
        <circle cx={56} cy={19} r={3} fill="#ffd23f" />
      </>
    ),
  },
  hat: {
    label: 'まほうのぼうし',
    emoji: ['🧙', '🎩'],
    draw: () => (
      <>
        <path d="M15 50L33 7c4 4 4 10 2 14l14 29z" fill="#7564d2" />
        <ellipse cx={32} cy={50} rx={25} ry={6.5} fill="#5d4fb6" />
        <path d="M19 41c8 3 20 3 27 0l2 5c-9 3-22 3-31 0z" fill="#ffd23f" />
        <path d={STAR} fill="#ffd23f" transform="translate(23 17) scale(0.32)" />
      </>
    ),
  },
  sword: {
    label: 'つるぎ',
    emoji: ['⚔️', '🗡️'],
    draw: () => (
      <g transform="rotate(40 32 32)">
        <path d="M28.5 40V9l3.5-6 3.5 6v31z" fill="#e3e9ef" />
        <rect x={21} y={39} width={22} height={6} rx={3} fill="#f3b72f" />
        <rect x={29} y={45} width={6} height={10} rx={1} fill="#8b5a3c" />
        <circle cx={32} cy={57} r={3.2} fill="#f3b72f" />
      </g>
    ),
  },
  shield: {
    label: 'たて',
    emoji: ['🛡️'],
    draw: () => (
      <>
        <path d="M32 7l21 7v16c0 14-9 22-21 27-12-5-21-13-21-27V14z" fill="#5fa4ea" />
        <path d="M32 14l14 5v11c0 10-6 16-14 20-8-4-14-10-14-20V19z" fill="#a8d6f5" />
        <path d={STAR} fill="#ffd23f" transform="translate(21.5 18) scale(0.33)" />
      </>
    ),
  },
  dice: {
    label: 'サイコロ',
    emoji: ['🎲'],
    draw: () => (
      <>
        <rect x={11} y={11} width={42} height={42} rx={11} fill={WHITE} />
        {[
          [22, 22],
          [42, 22],
          [22, 42],
          [42, 42],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={3.6} fill={INK} stroke="none" />
        ))}
        <circle cx={32} cy={32} r={4.4} fill="#ef5f57" stroke="none" />
      </>
    ),
  },
  note: {
    label: 'おんぷ',
    emoji: ['🎵', '🎶'],
    draw: () => (
      <>
        <path d="M24 48V18l26-7v30" fill="none" strokeWidth={3} />
        <path d="M24 18l26-7v8l-26 7z" fill={INK} />
        <ellipse cx={18} cy={48} rx={8} ry={6} fill="#8e74de" transform="rotate(-20 18 48)" />
        <ellipse cx={44} cy={41} rx={8} ry={6} fill="#f2708f" transform="rotate(-20 44 41)" />
      </>
    ),
  },
  hourglass: {
    label: 'すなどけい',
    emoji: ['⏳', '⌛'],
    draw: () => (
      <>
        <path d="M18 14h28c0 10-10 14-10 18s10 8 10 18H18c0-10 10-14 10-18s-10-8-10-18z" fill="#e3f4fb" />
        <path d="M23 19h18c-2 5-7 7-9 9-2-2-7-4-9-9zM22 50h20c-2-6-6-8-10-9-4 1-8 3-10 9z" fill="#f6c94e" stroke="none" />
        <rect x={13} y={8} width={38} height={7} rx={3} fill="#b67c4a" />
        <rect x={13} y={49} width={38} height={7} rx={3} fill="#b67c4a" />
      </>
    ),
  },
  sparkle: {
    label: 'きらきら',
    emoji: ['✨', '💫'],
    draw: () => (
      <>
        <path d="M28 8c2 11 6 15 17 17-11 2-15 6-17 17-2-11-6-15-17-17 11-2 15-6 17-17z" fill="#ffd23f" />
        <path d="M47 36c1 6 3 8 9 9-6 1-8 3-9 9-1-6-3-8-9-9 6-1 8-3 9-9z" fill="#ffe27a" />
        <path d="M15 44c.7 4 2 5.3 6 6-4 .7-5.3 2-6 6-.7-4-2-5.3-6-6 4-.7 5.3-2 6-6z" fill="#ffe27a" />
      </>
    ),
  },
  card: {
    label: 'カード',
    emoji: ['🃏', '🎴'],
    draw: () => (
      <>
        <rect x={20} y={9} width={30} height={42} rx={5} fill="#a9e0f3" transform="rotate(12 35 30)" />
        <rect x={14} y={12} width={30} height={42} rx={5} fill={WHITE} transform="rotate(-8 29 33)" />
        <path d={STAR} fill="#ffd23f" transform="translate(16 18) scale(0.4) rotate(-8 32 32)" />
      </>
    ),
  },
};

/** エディタの選択肢に並べる順（id と名前）。 */
export const ART_CHOICES: { id: string; label: string }[] = Object.entries(ART).map(([id, a]) => ({
  id,
  label: a.label,
}));

const BY_EMOJI = new Map<string, string>();
for (const [id, a] of Object.entries(ART)) {
  for (const e of a.emoji ?? []) BY_EMOJI.set(e.replace(/️/g, ''), id);
}

/** カードの icon から、出す絵の id を決める（絵がなければ undefined）。 */
export function artIdFor(icon: string | undefined): string | undefined {
  if (!icon) return 'card';
  if (icon.startsWith('art:')) {
    const id = icon.slice(4);
    return id in ART ? id : 'card';
  }
  return BY_EMOJI.get(icon.trim().replace(/️/g, ''));
}

/** 絵そのもの。大きさは文字の大きさに合わせる（CSS の .art-svg）。 */
export function ArtSvg({ id, className }: { id: string; className?: string }) {
  const art = ART[id] ?? ART.card;
  return (
    <svg className={className ? `art-svg ${className}` : 'art-svg'} viewBox="0 0 64 64" aria-hidden="true">
      <g stroke={INK} strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round">
        {art.draw()}
      </g>
    </svg>
  );
}
