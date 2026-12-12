// オンライン対戦で、各自の端末と部屋（サーバー）がやり取りする内容の形。
//
// 端末 → 部屋：ClientMessage（入る、選ぶ、締め切る など）
// 部屋 → 端末：ServerMessage（いまの様子、自分の手元 など）
//
// 外から届いたものは、ここの parse 系の関数で形を確かめてから使う。

import type { Choice, GameDef, ManualTodo, Visibility } from '../engine';
import { ADJUST_MAX } from '../engine/engine';
import { VISIBILITIES } from '../engine/schema';

/** ゲーム中に、ほかの人の様子をどこまで見せるか。ゲームの設計が最初の値を持ち、部屋ごとに変えられる。 */
export { VISIBILITIES };
export type { Visibility };

export const ROOM_LIMITS = {
  /** 部屋に入れる人数（見るだけの人も含む）。 */
  members: 300,
  /** ゲームに参加できる人数。 */
  players: 250,
  /** 名前の長さ（文字数）。 */
  nameLength: 16,
  /** 全員の場と数値を全員に見せるのは、この人数まで。超えたら順位表だけにする。 */
  smallTable: 12,
  /** 大人数のときに順位表へ載せる人数。 */
  boardTop: 10,
  /** 名前の一覧に載せる人数。 */
  people: 40,
  /** 部屋に入れるゲーム定義の大きさ（文字数）。 */
  defChars: 1_500_000,
  /** 端末から届く1通の大きさ（文字数）。 */
  messageChars: 4000,
} as const;

/** 部屋番号に使う文字。読みまちがえやすい 0 O 1 I L は入れない。 */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;

/** 選べる制限時間（秒）。0 は制限なし。 */
export const TIME_LIMITS = [0, 30, 60, 90, 120, 180] as const;

export interface RoomSettings {
  /** 1回の選択の制限時間（秒）。0 は制限なしで、進行役が締め切る。 */
  timeLimit: number;
  visibility: Visibility;
  /** ゲームが始まってから来た人を、次のラウンドから入れるか。 */
  lateJoin: boolean;
}

export const DEFAULT_SETTINGS: RoomSettings = { timeLimit: 0, visibility: 'all', lateJoin: true };

/** そのゲームで部屋を作るときの最初の設定。見える範囲は、ゲームの設計で決めた値にする。 */
export function settingsFor(def: Pick<GameDef, 'visibility'>, base: RoomSettings = DEFAULT_SETTINGS): RoomSettings {
  return { ...base, visibility: def.visibility ?? 'all' };
}

export type RoomPhase = 'lobby' | 'playing' | 'ended';

// ---------------------------------------------------------------------------
// 部屋 → 端末
// ---------------------------------------------------------------------------

export interface Counts {
  /** 部屋にいる人（見るだけの人も含む）。 */
  members: number;
  /** 参加する人。 */
  players: number;
  /** いまつながっている人。 */
  online: number;
  /** ゲーム中：席の数と、選び終えた人数。 */
  seats: number;
  chosen: number;
}

export interface PersonView {
  id: string;
  name: string;
  play: boolean;
  online: boolean;
  host: boolean;
}

/** 自分の場に置いたカード1枚。 */
export interface OwnedCard {
  cardId: string;
  acquiredRound: number;
}

/** 少人数のときの、席ごとの様子。counters と tableau は、見せる設定のときだけ入る。 */
export interface SeatView {
  seat: number;
  name: string;
  chosen: boolean;
  online: boolean;
  counters?: Record<string, number>;
  /** 直前の処理の前の数値。増減の表示に使う。 */
  before?: Record<string, number>;
  tableau?: OwnedCard[];
  /** 持っている特殊カードと、効果の山の拡張枠の数（特殊カードや拡張枠を使うゲームで、見せる設定のときだけ入る）。 */
  specials?: OwnedCard[];
  slots?: number;
}

export interface BoardEntry {
  seat: number;
  name: string;
  rank: number;
  score: number;
  tiebreak: number | null;
}

export interface LogLine {
  round: number;
  /** 誰の記録か（席の番号）。全体の記録なら省く。 */
  seat?: number;
  text: string;
}

/** 直前のラウンドで、どのカードを何人が選んだか。 */
export interface Picks {
  round: number;
  cards: { cardId: string; count: number }[];
  pass: number;
}

export interface SharedGame {
  /** この部屋で何回目のゲームか。 */
  number: number;
  status: 'playing' | 'ended';
  round: number;
  phaseIndex: number;
  field: string[];
  /** 次のラウンドに場に出るカード。先に見せておく設定のゲームのときだけ入る。 */
  upcoming?: string[];
  deck: number;
  discard: number;
  /**
   * 効果の山を使うゲームのときだけ入る。いま表になっているカードと、山・捨て札の枚数。
   * extra は拡張枠に置かれたカード（拡張枠のあるときだけ）。
   */
  effect: { field: string[]; deck: number; discard: number; extra?: string[] } | null;
  /** 特殊カードの山を使うゲームのときだけ入る。いま表になっている特殊カードと、山の残り枚数。 */
  special?: { field: string[]; deck: number };
  /** 「もう1枚」を選んでいる最中なら、選んでいる人の名前。ふだんは省く。 */
  extraPick?: string[];
  /** 締め切りの時刻（ミリ秒）。制限なしは null。 */
  deadline: number | null;
  /** 全員の席。大人数のときは null。 */
  table: SeatView[] | null;
  /** 順位表。見せない設定のあいだは null。 */
  board: BoardEntry[] | null;
  /** 順位表に載っていない人数。 */
  boardRest: number;
  picks: Picks | null;
  /** 直前に起きたことの記録（全体に関するもの。少人数で全部見せる設定なら全員分）。 */
  log: LogLine[];
  endReason: string | null;
}

/** 部屋にいる全員に同じものを送る部分。 */
export interface Shared {
  code: string;
  phase: RoomPhase;
  settings: RoomSettings;
  gameName: string;
  hostId: string;
  /** 進行役がいまつながっているか。いないあいだは、参加者が締め切れる。 */
  hostOnline: boolean;
  counts: Counts;
  /** 名前の一覧（多いときは先に来た人だけ）。 */
  people: PersonView[];
  /** 部屋のサーバーの時計（ミリ秒）。端末の時計とのずれを直すために使う。 */
  now: number;
  game: SharedGame | null;
}

/** 自分の手元。席についている人にだけ送る。 */
export interface Mine {
  seat: number;
  counters: Record<string, number>;
  before: Record<string, number> | null;
  tableau: OwnedCard[];
  /** 持っている特殊カードと、効果の山の拡張枠の数（特殊カードを使うゲームのときだけ入る）。 */
  specials?: OwnedCard[];
  slots?: number;
  /** 「もう1枚」の数。usable はこのラウンドに使える数、next は次のラウンドから使える数（あるときだけ入る）。 */
  extraPicks?: { usable: number; next: number };
  /**
   * 「もう1枚」の最中だけ入る。picking は自分が選ぶ番か。taken はこのラウンドに選んだもの（もう選べない）。
   * 選ぶ番でない人の choice には「パス」が入っているが、処理では無視される。
   */
  extraPick?: { picking: boolean; taken: Choice[] };
  choice: Choice | null;
  /** いまの順位。見せない設定のあいだは null。 */
  rank: { rank: number; of: number } | null;
  log: LogLine[];
  /** 手で処理する効果のうち、いま出ているもの（文章で書いた効果のあるゲームだけ）。 */
  todo: ManualTodo[];
}

/** その人だけに送る部分。まだ部屋に入っていない（名前を入れていない）人は null。 */
export interface You {
  id: string;
  name: string;
  play: boolean;
  host: boolean;
  /** 参加するつもりだが、まだ席がない。'round' は次のラウンドから、'game' は次のゲームから。 */
  waitingFor: 'round' | 'game' | null;
  mine: Mine | null;
}

export type ServerMessage =
  | { t: 'def'; def: GameDef }
  | { t: 'state'; shared: Shared; you: You | null }
  | { t: 'counts'; counts: Counts; hostOnline: boolean }
  | { t: 'notice'; text: string }
  | { t: 'error'; text: string }
  | { t: 'gone' };

// ---------------------------------------------------------------------------
// 端末 → 部屋
// ---------------------------------------------------------------------------

export type ClientMessage =
  /** つないだ直後に送る。key はその端末の合い札。hasDef が true ならゲーム定義は送り直さない。 */
  | { t: 'hello'; key: string; hasDef: boolean }
  | { t: 'join'; name: string; play: boolean }
  | { t: 'play'; play: boolean }
  | { t: 'settings'; settings: RoomSettings }
  | { t: 'start' }
  | { t: 'choose'; game: number; round: number; choice: Choice | null }
  | { t: 'close'; game: number; round: number }
  /** 自分の数値を手で動かす（文章で書いた効果を処理するとき）。 */
  | { t: 'adjust'; counter: string; delta: number }
  | { t: 'stop' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;
}

/** 端末ごとの合い札。その端末の中だけに置き、同じ席に戻るために使う。 */
export function isMemberKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(value);
}

/** 入力された部屋番号を整える。使えない文字は捨てる。 */
export function normalizeCode(input: string): string {
  return [...input.normalize('NFKC').toUpperCase()].filter((ch) => ROOM_CODE_ALPHABET.includes(ch)).join('');
}

export function isRoomCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length === ROOM_CODE_LENGTH &&
    [...value].every((ch) => ROOM_CODE_ALPHABET.includes(ch))
  );
}

// 制御文字（U+0000〜001F、007F〜009F）と、幅のない文字や行区切りなどの見えない文字。
// ソースの中に見えない文字そのものを置かないよう、番号で書いている。
const INVISIBLE = new RegExp(
  '[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202f\\u2060-\\u206f\\ufeff]',
  'g',
);

/** 名前を整える。使えなければ null。 */
export function cleanName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  // 制御文字と、見えない書式文字を取り除く
  const visible = input.replace(INVISIBLE, ' ');
  const name = [...visible.replace(/\s+/g, ' ').trim()].slice(0, ROOM_LIMITS.nameLength).join('').trim();
  return name === '' ? null : name;
}

export function parseSettings(value: unknown): RoomSettings | null {
  if (!isRecord(value)) return null;
  const { timeLimit, visibility, lateJoin } = value;
  if (typeof timeLimit !== 'number' || !(TIME_LIMITS as readonly number[]).includes(timeLimit)) return null;
  if (typeof visibility !== 'string' || !(VISIBILITIES as string[]).includes(visibility)) return null;
  if (typeof lateJoin !== 'boolean') return null;
  return { timeLimit, visibility: visibility as Visibility, lateJoin };
}

function parseChoice(value: unknown): Choice | null | undefined {
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  if (value.type === 'pass') return { type: 'pass' };
  if (value.type === 'take' && isCount(value.fieldIndex, 1000)) return { type: 'take', fieldIndex: value.fieldIndex };
  if (value.type === 'special' && isCount(value.index, 1000)) return { type: 'special', index: value.index };
  return undefined;
}

/** 端末から届いた1通を読む。形がおかしければ null。 */
export function parseClientMessage(text: string): ClientMessage | null {
  if (text.length > ROOM_LIMITS.messageChars) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  switch (data.t) {
    case 'hello':
      return isMemberKey(data.key) ? { t: 'hello', key: data.key, hasDef: data.hasDef === true } : null;
    case 'join': {
      const name = cleanName(data.name);
      return name !== null && typeof data.play === 'boolean' ? { t: 'join', name, play: data.play } : null;
    }
    case 'play':
      return typeof data.play === 'boolean' ? { t: 'play', play: data.play } : null;
    case 'settings': {
      const settings = parseSettings(data.settings);
      return settings ? { t: 'settings', settings } : null;
    }
    case 'start':
      return { t: 'start' };
    case 'stop':
      return { t: 'stop' };
    case 'choose': {
      const choice = parseChoice(data.choice);
      if (choice === undefined || !isCount(data.game, 1e6) || !isCount(data.round, 1e6)) return null;
      return { t: 'choose', game: data.game, round: data.round, choice };
    }
    case 'close':
      return isCount(data.game, 1e6) && isCount(data.round, 1e6) ? { t: 'close', game: data.game, round: data.round } : null;
    case 'adjust': {
      const { counter, delta } = data;
      if (typeof counter !== 'string' || counter.length > 64) return null;
      if (typeof delta !== 'number' || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > ADJUST_MAX) return null;
      return { t: 'adjust', counter, delta };
    }
    default:
      return null;
  }
}
