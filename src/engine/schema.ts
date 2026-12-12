// 外から来たデータ（ブラウザに保存したもの、ファイルから読み込んだもの）を、
// ゲーム定義として安全に読み直す。
//
// 形が合わないものはここで断る。知らない項目は捨て、知っている項目だけを写すので、
// エンジンや画面は「GameDef の形をしている」ことを前提に動ける。
// 数値の大小やつじつま（コストがマイナス、など）は validateDef の役目。

import type {
  Action,
  Amount,
  CardDef,
  CardEffect,
  CompareOp,
  Condition,
  CounterDef,
  EndGoal,
  GameDef,
  Measure,
  PaletteColor,
  PhaseDef,
  StackRule,
  Timing,
  TokenKind,
  Visibility,
  WhenEmpty,
} from './types';

/** エディタの入力と定義チェックで使う上限。 */
export const LIMITS = {
  /** 最少・最多人数。 */
  players: 500,
  /** 数値（コインや得点など）の種類。 */
  counters: 12,
  /** カードの種類。 */
  cardKinds: 60,
  /** 特殊カードの種類。 */
  specialKinds: 60,
  /** 1種類あたりの枚数。 */
  copies: 99,
  /** コスト、効果の量、最初に持つ数。 */
  amount: 999,
  /** 終了するラウンド数。 */
  rounds: 99,
  /** 「誰かの数値が目標に届いたら終わる」の数。 */
  goals: 5,
  /** 一度にめくる枚数（1ラウンド目）と、1ラウンドごとに増やす枚数。 */
  reveal: 12,
  /** めくる枚数が増えていくときの上限。エンジンの REVEAL_CAP と同じ。 */
  revealMax: 40,
  /** 1ラウンドの手順の数。 */
  phases: 8,
  /** カード1枚の効果の数。 */
  effects: 4,
  nameLength: 30,
  summaryLength: 200,
  /** 文章で書く効果（手で処理する効果）の長さ。 */
  manualText: 60,
} as const;

export const PALETTE: PaletteColor[] = [
  'red',
  'blue',
  'green',
  'yellow',
  'purple',
  'orange',
  'pink',
  'gray',
  'cyan',
  'brown',
];
export const TOKEN_KINDS: TokenKind[] = ['coin', 'star', 'heart', 'cube', 'gem'];
export const TIMINGS: Timing[] = ['onAcquire', 'everyRound', 'onceNext', 'onReveal', 'onTrigger', 'gameEnd'];
export const MEASURES: Measure[] = ['color', 'colors', 'singles', 'cards'];
export const COMPARE_OPS: CompareOp[] = ['eq', 'gte', 'lte'];
export const STACK_RULES: StackRule[] = ['single', 'match', 'multiply'];
export const WHEN_EMPTY: WhenEmpty[] = ['reshuffle', 'end', 'continue'];
export const VISIBILITIES: Visibility[] = ['all', 'scores', 'hidden'];

export type ParseResult = { ok: true; def: GameDef } | { ok: false; error: string };

/** 読めない理由を持って抜けるための例外。parseGameDef の中だけで使う。 */
class Unreadable extends Error {}

function fail(what: string): never {
  throw new Unreadable(what);
}

type Obj = Record<string, unknown>;

function obj(value: unknown, what: string): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(what);
  return value as Obj;
}

function list(value: unknown, what: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) fail(what);
  return value;
}

function text(value: unknown, what: string, max: number): string {
  if (typeof value !== 'string' || value.length > max) fail(what);
  return value;
}

function int(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || Math.abs(value) > 1_000_000) fail(what);
  return value;
}

function oneOf<T extends string>(value: unknown, choices: readonly T[], what: string): T {
  if (typeof value !== 'string' || !choices.includes(value as T)) fail(what);
  return value as T;
}

/** id は URL にも使うので、英数字と - _ だけにする。 */
function id(value: unknown, what: string): string {
  const s = text(value, what, 64);
  if (!/^[A-Za-z0-9_-]+$/.test(s)) fail(what);
  return s;
}

function amount(value: unknown, what: string): Amount {
  const a = obj(value, what);
  switch (a.type) {
    case 'fixed':
      return { type: 'fixed', value: int(a.value, what) };
    case 'perOwnCard': {
      const out: Amount = { type: 'perOwnCard', value: int(a.value, what) };
      if (a.tag !== undefined) out.tag = text(a.tag, what, 40);
      return out;
    }
    case 'perCounter':
      return { type: 'perCounter', counter: id(a.counter, what), per: int(a.per, what), value: int(a.value, what) };
    default:
      return fail(what);
  }
}

function action(value: unknown, what: string): Action {
  const a = obj(value, what);
  if (a.type === 'gain') {
    return { type: 'gain', counter: id(a.counter, what), amount: amount(a.amount, what) };
  }
  if (a.type === 'convert') {
    return {
      type: 'convert',
      from: id(a.from, what),
      fromAmount: int(a.fromAmount, what),
      to: id(a.to, what),
      toAmount: int(a.toAmount, what),
    };
  }
  if (a.type === 'manual') {
    return { type: 'manual', text: text(a.text, what, LIMITS.manualText) };
  }
  if (a.type === 'slot') return { type: 'slot' };
  if (a.type === 'extraPick') return a.now === true ? { type: 'extraPick', now: true } : { type: 'extraPick' };
  if (a.type === 'gainEach' || a.type === 'gainLowest') {
    const out: Extract<Action, { type: 'gainEach' | 'gainLowest' }> = {
      type: a.type,
      counters: list(a.counters, what, 20).map((x) => id(x, what)),
      value: int(a.value, what),
    };
    if (a.label !== undefined) out.label = text(a.label, what, 20);
    return out;
  }
  return fail(what);
}

function condition(value: unknown, what: string): Condition {
  const c = obj(value, what);
  const out: Condition = {
    measure: oneOf(c.measure, MEASURES, what),
    op: oneOf(c.op, COMPARE_OPS, what),
    value: int(c.value, what),
  };
  if (c.color !== undefined) out.color = oneOf(c.color, PALETTE, what);
  return out;
}

function effect(value: unknown, what: string): CardEffect {
  const e = obj(value, what);
  const out: CardEffect = { when: oneOf(e.when, TIMINGS, what), action: action(e.action, what) };
  if (e.if !== undefined) out.if = condition(e.if, what);
  return out;
}

function counter(value: unknown): CounterDef {
  const what = '数値';
  const c = obj(value, what);
  const out: CounterDef = { id: id(c.id, what), name: text(c.name, what, 60), initial: int(c.initial, what) };
  if (c.token !== undefined) out.token = oneOf(c.token, TOKEN_KINDS, what);
  if (c.color !== undefined) out.color = oneOf(c.color, PALETTE, what);
  if (c.max !== undefined) out.max = int(c.max, what);
  if (c.sumOf !== undefined) {
    const parts = list(c.sumOf, what, 20).map((x) => id(x, what));
    if (parts.length > 0) out.sumOf = parts;
  }
  return out;
}

function card(value: unknown): CardDef {
  const what = 'カード';
  const c = obj(value, what);
  const out: CardDef = {
    id: id(c.id, what),
    name: text(c.name, what, 60),
    copies: int(c.copies, what),
    effects: list(c.effects, what, 20).map((e) => effect(e, 'カードの効果')),
  };
  if (c.cost !== undefined) {
    const cost = obj(c.cost, what);
    out.cost = { counter: id(cost.counter, what), amount: int(cost.amount, what) };
  }
  if (c.tags !== undefined) out.tags = list(c.tags, what, 10).map((t) => text(t, what, 40));
  if (c.icon !== undefined) out.icon = text(c.icon, what, 16);
  if (c.color !== undefined) out.color = oneOf(c.color, PALETTE, what);
  // 画像はデータそのもの（data URL）を入れることがあるので、長さの上限は大きめ
  if (c.image !== undefined) out.image = text(c.image, 'カードの画像', 400_000);
  return out;
}

function phase(value: unknown): PhaseDef {
  const what = '1ラウンドの流れ';
  const p = obj(value, what);
  switch (p.type) {
    case 'reveal': {
      const out: PhaseDef = { type: 'reveal', count: int(p.count, what) };
      if (p.grow !== undefined) out.grow = int(p.grow, what);
      if (p.max !== undefined) out.max = int(p.max, what);
      if (p.preview === true) out.preview = true;
      return out;
    }
    case 'trigger': {
      const out: PhaseDef = { type: 'trigger', count: int(p.count, what) };
      if (p.grow !== undefined) out.grow = int(p.grow, what);
      if (p.max !== undefined) out.max = int(p.max, what);
      if (p.stack !== undefined) out.stack = oneOf(p.stack, STACK_RULES, what);
      return out;
    }
    case 'clear':
      return { type: 'clear' };
    case 'special':
      return p.recycle === true ? { type: 'special', recycle: true } : { type: 'special' };
    case 'resolve':
      return { type: 'resolve' };
    case 'choose': {
      if (p.pass === undefined) return { type: 'choose' };
      const pass = obj(p.pass, what);
      return { type: 'choose', pass: { counter: id(pass.counter, what), amount: int(pass.amount, what) } };
    }
    default:
      return fail(what);
  }
}

function goal(value: unknown): EndGoal {
  const what = '終了条件';
  const g = obj(value, what);
  return { counter: id(g.counter, what), value: int(g.value, what) };
}

/**
 * 「誰かの数値が目標に届いたら終わる」の並びを読む。
 * 前の版では1つだけ（counterReaches）だったので、その形で保存されたものも読めるようにする。
 */
function endGoals(end: Obj): EndGoal[] {
  const goals = end.goals === undefined ? [] : list(end.goals, '終了条件', 20).map(goal);
  if (end.counterReaches !== undefined) goals.unshift(goal(end.counterReaches));
  return goals;
}

/**
 * 前の版で保存した定義を、いまの形に合わせる。渡した定義を直接書き換える。
 * 進行中の部屋が持っている定義は読み直さずに使うので、形が変わった項目をここで直す。
 */
export function upgradeDef(def: GameDef): GameDef {
  const end = def.end as GameDef['end'] & { counterReaches?: EndGoal };
  if (end.counterReaches) {
    end.goals = [end.counterReaches, ...(end.goals ?? [])];
    delete end.counterReaches;
  }
  return def;
}

/** 形を確かめながら、ゲーム定義として読み直す。読めなければ理由を返す。 */
export function parseGameDef(value: unknown): ParseResult {
  try {
    const d = obj(value, 'データ全体');
    if (d.schema !== 1) return { ok: false, error: 'このサイトのゲームのデータではないか、対応していない形式です。' };

    const players = obj(d.players, '人数');
    const deck = obj(d.deck, '山札');
    const end = obj(d.end, '終了条件');
    const victory = obj(d.victory, '勝敗');

    const def: GameDef = {
      schema: 1,
      id: id(d.id, 'ゲームの番号'),
      name: text(d.name, 'ゲームの名前', 60),
      summary: text(d.summary, '説明', 400),
      players: {
        min: int(players.min, '人数'),
        max: players.max === null ? null : int(players.max, '人数'),
      },
      counters: list(d.counters, '数値', 20).map(counter),
      cards: list(d.cards, 'カード', 200).map(card),
      deck: { whenEmpty: oneOf(deck.whenEmpty, WHEN_EMPTY, '山札') },
      phases: list(d.phases, '1ラウンドの流れ', 20).map(phase),
      end: {},
      victory: { counter: id(victory.counter, '勝敗') },
    };
    if (d.specials !== undefined) {
      const specials = list(d.specials, '特殊カード', 200).map(card);
      if (specials.length > 0) def.specials = specials;
    }
    if (end.rounds !== undefined) def.end.rounds = int(end.rounds, '終了条件');
    const goals = endGoals(end);
    if (goals.length > 0) def.end.goals = goals;
    if (end.immediate === true) def.end.immediate = true;
    if (victory.tiebreak !== undefined) def.victory.tiebreak = id(victory.tiebreak, '勝敗');
    if (d.visibility !== undefined) def.visibility = oneOf(d.visibility, VISIBILITIES, '見える範囲');
    return { ok: true, def };
  } catch (e) {
    if (e instanceof Unreadable) return { ok: false, error: `「${e.message}」の部分が読めませんでした。` };
    throw e;
  }
}
