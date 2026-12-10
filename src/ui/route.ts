import { useEffect, useState } from 'react';

// 画面の切り替えは URL の # 以降で行う（例: #/game/sample-village）。
// 再読み込みしても同じ画面に戻れる。

export type Route =
  | { screen: 'home' }
  | { screen: 'game'; gameId: string }
  | { screen: 'edit'; gameId: string }
  | { screen: 'test'; gameId: string }
  | { screen: 'play'; gameId: string; players: number; seed: number };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'game' && parts[1]) return { screen: 'game', gameId: parts[1] };
  if (parts[0] === 'edit' && parts[1]) return { screen: 'edit', gameId: parts[1] };
  if (parts[0] === 'test' && parts[1]) return { screen: 'test', gameId: parts[1] };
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
