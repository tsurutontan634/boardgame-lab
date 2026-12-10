// 自分で作ったゲームの置き場所。いまはこのブラウザの中（localStorage）に保存する。
// 仲間と共有する保存先は、オンライン対戦を作る段階で足す。
//
// 画面からは useLibrary / useGame（ui/useLibrary.ts）を通して使う。
// ここは React に依存しないので、テストでは保存先を差し替えて確かめられる。

import { copyGame, parseGameDef, starterGame, type GameDef } from '../engine';

const KEY = 'boardgame-lab:games:v1';

/** localStorage のうち、ここで使う部分だけ。 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type SaveResult = { ok: true } | { ok: false; error: string };

/** 保存してあるゲームを読む。壊れているものは飛ばす。 */
export function readGames(storage: StorageLike): GameDef[] {
  let raw: string | null;
  try {
    raw = storage.getItem(KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const games: GameDef[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    const result = parseGameDef(item);
    if (result.ok && !seen.has(result.def.id)) {
      seen.add(result.def.id);
      games.push(result.def);
    }
  }
  return games;
}

export function writeGames(storage: StorageLike, games: GameDef[]): SaveResult {
  try {
    storage.setItem(KEY, JSON.stringify(games));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'このブラウザに保存できませんでした。保存できる量を超えたかもしれません。カードの画像を減らすと保存できることがあります。',
    };
  }
}

/** 同じ番号のゲームがあれば置き換え、なければ先頭に足す。 */
export function upsertGame(games: GameDef[], def: GameDef): GameDef[] {
  return games.some((g) => g.id === def.id) ? games.map((g) => (g.id === def.id ? def : g)) : [def, ...games];
}

export function removeGame(games: GameDef[], id: string): GameDef[] {
  return games.filter((g) => g.id !== id);
}

/** 自分のゲーム用の、ほかと重ならない番号。サンプルと区別できるよう g- で始める。 */
export function newGameId(taken: Iterable<string>, random: () => number = Math.random): string {
  const used = new Set(taken);
  for (;;) {
    const id = `g-${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, '0')}`;
    if (!used.has(id)) return id;
  }
}

/** ほかと重ならない名前にする（「村づくり」→「村づくり 2」）。 */
export function uniqueName(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** ひな形から新しいゲームを作る。 */
export function createStarter(games: GameDef[]): GameDef {
  return starterGame(
    newGameId(games.map((g) => g.id)),
    uniqueName(
      '新しいゲーム',
      games.map((g) => g.name),
    ),
  );
}

/** 既存のゲーム（サンプルを含む）を複製して、自分のゲームにする。 */
export function createCopy(games: GameDef[], source: GameDef): GameDef {
  return copyGame(
    source,
    newGameId(games.map((g) => g.id)),
    uniqueName(
      `${source.name}（改造）`,
      games.map((g) => g.name),
    ),
  );
}

/** オンライン対戦の部屋で遊んだゲームを、自分のゲームとして持ち帰る。名前はそのまま（重なるときだけ番号を付ける）。 */
export function createTakeHome(games: GameDef[], source: GameDef): GameDef {
  return copyGame(
    source,
    newGameId(games.map((g) => g.id)),
    uniqueName(
      source.name,
      games.map((g) => g.name),
    ),
  );
}

export type ImportResult = { ok: true; def: GameDef } | { ok: false; error: string };

/** 書き出したファイルの中身から、自分のゲームを作る。番号は付け直す。 */
export function importGame(games: GameDef[], fileText: string): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fileText);
  } catch {
    return { ok: false, error: 'ファイルを読めませんでした。このサイトで書き出したファイルか確かめてください。' };
  }
  const result = parseGameDef(parsed);
  if (!result.ok) return result;
  const def = copyGame(
    result.def,
    newGameId(games.map((g) => g.id)),
    uniqueName(
      result.def.name,
      games.map((g) => g.name),
    ),
  );
  return { ok: true, def };
}

/** ファイルに書き出す中身。 */
export function exportGame(def: GameDef): string {
  return JSON.stringify(def, null, 2);
}

/** 書き出すファイルの名前。ファイル名に使えない文字は置き換える。 */
export function exportFileName(def: GameDef): string {
  const base = def.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return `${base || 'game'}.json`;
}
