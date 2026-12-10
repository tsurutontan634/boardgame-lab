import type { GameDef } from '../engine';
import { sampleTwoPiles } from './sample-two-piles';
import { sampleVillage } from './sample-village';

// はじめから入っている見本。自分で作ったゲームは、ブラウザの中に保存される（store/library.ts）。
export const games: GameDef[] = [sampleVillage, sampleTwoPiles];

export function findGame(id: string): GameDef | undefined {
  return games.find((g) => g.id === id);
}
