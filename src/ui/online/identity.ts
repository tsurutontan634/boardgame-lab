// この端末が「誰か」を覚えておくための小さな道具。
// 登録はないので、端末ごとに合い札（でたらめな文字の並び）を1つ作ってブラウザに置き、
// 部屋につなぐたびに見せる。回線が切れても、同じ端末で開き直せば同じ席に戻れる。

import { cleanName, isMemberKey } from '../../online/protocol';

const KEY_SLOT = 'boardgame-lab:member-key:v1';
const NAME_SLOT = 'boardgame-lab:player-name:v1';

let memoryKey: string | null = null;

function read(slot: string): string | null {
  try {
    return window.localStorage.getItem(slot);
  } catch {
    return null;
  }
}

function write(slot: string, value: string): void {
  try {
    window.localStorage.setItem(slot, value);
  } catch {
    // 保存できないブラウザでも、開いているあいだは同じ合い札を使う
  }
}

export function memberKey(): string {
  if (memoryKey) return memoryKey;
  const saved = read(KEY_SLOT);
  if (isMemberKey(saved)) {
    memoryKey = saved;
    return saved;
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const key = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  write(KEY_SLOT, key);
  memoryKey = key;
  return key;
}

/** 前に使った名前。次に部屋へ入るときの入力欄に入れておく。 */
export function savedName(): string {
  return cleanName(read(NAME_SLOT)) ?? '';
}

export function rememberName(name: string): void {
  write(NAME_SLOT, name);
}
