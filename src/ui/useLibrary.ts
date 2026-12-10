// 自分のゲームの置き場所（store/library.ts）を、画面から使うための窓口。
// 変更はすぐ画面に反映し、ブラウザへの保存は少し待ってからまとめて行う。

import { useSyncExternalStore } from 'react';
import type { GameDef } from '../engine';
import { findGame as findSample } from '../games';
import { readGames, removeGame, upsertGame, writeGames, type StorageLike } from '../store/library';

let cache: GameDef[] | null = null;
let saveError: string | null = null;
let timer: number | undefined;
const listeners = new Set<() => void>();

// localStorage が使えない設定のブラウザでは、開いているあいだだけ覚えておく
const memory = new Map<string, string>();
const memoryStorage: StorageLike = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, value),
};

function storage(): StorageLike {
  try {
    return window.localStorage;
  } catch {
    return memoryStorage;
  }
}

function load(): GameDef[] {
  if (cache === null) cache = readGames(storage());
  return cache;
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

function persist(): void {
  timer = undefined;
  const result = writeGames(storage(), load());
  const next = result.ok ? null : result.error;
  if (next !== saveError) {
    saveError = next;
    emit();
  }
}

function schedule(): void {
  if (timer !== undefined) window.clearTimeout(timer);
  timer = window.setTimeout(persist, 250);
}

/** 待っている保存を、いますぐ行う。 */
export function flushLibrary(): void {
  if (timer === undefined) return;
  window.clearTimeout(timer);
  persist();
}

export function saveGame(def: GameDef): void {
  cache = upsertGame(load(), def);
  emit();
  schedule();
}

export function deleteGame(id: string): void {
  cache = removeGame(load(), id);
  emit();
  schedule();
}

/** いま保存してあるゲームの一覧（画面の外から読むとき用）。 */
export function currentGames(): GameDef[] {
  return load();
}

if (typeof window !== 'undefined') {
  // ページを離れる前に、待っている保存を済ませる
  window.addEventListener('pagehide', flushLibrary);
  // 別のタブで変更されたら、読み直す
  window.addEventListener('storage', () => {
    cache = null;
    emit();
  });
}

function readSaveError(): string | null {
  return saveError;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 自分のゲームの一覧。 */
export function useLibrary(): GameDef[] {
  return useSyncExternalStore(subscribe, load, load);
}

/** 保存に失敗しているときの説明。うまくいっていれば null。 */
export function useSaveError(): string | null {
  return useSyncExternalStore(subscribe, readSaveError, readSaveError);
}

/** 番号からゲームを探す。mine は自分のゲーム（編集できる）かどうか。 */
export function useGame(id: string | undefined): { def: GameDef | undefined; mine: boolean } {
  const games = useLibrary();
  if (id === undefined) return { def: undefined, mine: false };
  const own = games.find((g) => g.id === id);
  if (own) return { def: own, mine: true };
  return { def: findSample(id), mine: false };
}
