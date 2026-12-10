import { useEffect, useState } from 'react';
import { isRoomCode, normalizeCode } from '../online/protocol';

// 画面の切り替えは URL の # 以降で行う（例: #/game/sample-village）。
// 再読み込みしても同じ画面に戻れる。

export type Route =
  | { screen: 'home' }
  | { screen: 'game'; gameId: string }
  | { screen: 'edit'; gameId: string }
  | { screen: 'test'; gameId: string }
  | { screen: 'play'; gameId: string; players: number; seed: number }
  /** オンライン対戦の部屋を作る準備。 */
  | { screen: 'host'; gameId: string }
  /** オンライン対戦の部屋。 */
  | { screen: 'room'; code: string }
  /** 紙とペンで遊ぶときの、印刷するシート。 */
  | { screen: 'sheet'; gameId: string }
  /** 紙とペンで遊ぶときの、進行役の画面。steps は「次へ」を押した回数。 */
  | { screen: 'paper'; gameId: string; seed: number; steps: number };

function decodeSafely(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'game' && parts[1]) return { screen: 'game', gameId: parts[1] };
  if (parts[0] === 'edit' && parts[1]) return { screen: 'edit', gameId: parts[1] };
  if (parts[0] === 'test' && parts[1]) return { screen: 'test', gameId: parts[1] };
  if (parts[0] === 'host' && parts[1]) return { screen: 'host', gameId: parts[1] };
  if (parts[0] === 'sheet' && parts[1]) return { screen: 'sheet', gameId: parts[1] };
  if (parts[0] === 'paper' && parts[1]) {
    const seed = Number(parts[2]);
    const steps = parts[3] === undefined ? 0 : Number(parts[3]);
    if (Number.isInteger(seed) && Number.isInteger(steps) && steps >= 0 && steps <= 100_000) {
      return { screen: 'paper', gameId: parts[1], seed, steps };
    }
    return { screen: 'game', gameId: parts[1] };
  }
  if (parts[0] === 'room' && parts[1]) {
    const code = normalizeCode(decodeSafely(parts[1]));
    // 番号の形がおかしくても部屋の画面を出し、そこで「見つかりません」と伝える
    return { screen: 'room', code: isRoomCode(code) ? code : 'XXXXX' };
  }
  if (parts[0] === 'play' && parts[1]) {
    const players = Number(parts[2]);
    const seed = Number(parts[3]);
    if (Number.isInteger(players) && players >= 1 && Number.isInteger(seed)) {
      return { screen: 'play', gameId: parts[1], players, seed };
    }
    return { screen: 'game', gameId: parts[1] };
  }
  return { screen: 'home' };
}

export function routeToHash(route: Route): string {
  switch (route.screen) {
    case 'home':
      return '#/';
    case 'game':
      return `#/game/${route.gameId}`;
    case 'edit':
      return `#/edit/${route.gameId}`;
    case 'test':
      return `#/test/${route.gameId}`;
    case 'play':
      return `#/play/${route.gameId}/${route.players}/${route.seed}`;
    case 'host':
      return `#/host/${route.gameId}`;
    case 'room':
      return `#/room/${route.code}`;
    case 'sheet':
      return `#/sheet/${route.gameId}`;
    case 'paper':
      return `#/paper/${route.gameId}/${route.seed}/${route.steps}`;
  }
}

export function navigate(route: Route): void {
  window.location.hash = routeToHash(route);
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(window.location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export function newSeed(): number {
  return Math.floor(Math.random() * 900000) + 100000;
}
