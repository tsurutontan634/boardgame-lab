// ゲーム定義を作り変えるための小さな関数。エディタの画面から使う。
// どれも元の定義は書き換えず、新しい定義を返す。

import type { CardDef, CounterDef, GameDef } from './types';

/** まだ使われていない番号を付けた id を作る（c1, c2, ...）。 */
export function freshId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let n = 1; ; n++) {
    const candidate = `${prefix}${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** 新しく作るときのひな形。そのまま遊べる小さなゲームにしてある。 */
export function starterGame(id: string, name: string): GameDef {
  return {
    schema: 1,
    id,
    name,
    summary: '共通の山札から毎ラウンド3枚が公開される。全員が同時に1枚を選び、最後に得点が多い人の勝ち。',
    players: { min: 2, max: null },
    counters: [
      { id: 'n1', name: 'コイン', initial: 2, token: 'coin' },
      { id: 'n2', name: '得点', initial: 0, token: 'star' },
    ],
    cards: [
      {
        id: 'c1',
        name: '畑',
        icon: 'art:wheat',
        color: 'green',
        copies: 8,
        tags: ['生産'],
        effects: [{ when: 'everyRound', action: { type: 'gain', counter: 'n1', amount: { type: 'fixed', value: 1 } } }],
      },
      {
        id: 'c2',
        name: '屋台',
        icon: 'art:dango',
        color: 'yellow',
        copies: 8,
        cost: { counter: 'n1', amount: 2 },
        tags: ['お店'],
        effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'n2', amount: { type: 'fixed', value: 2 } } }],
      },
      {
        id: 'c3',
        name: '塔',
        icon: 'art:tower',
        color: 'blue',
        copies: 6,
        cost: { counter: 'n1', amount: 4 },
        tags: ['建物'],
        effects: [{ when: 'gameEnd', action: { type: 'gain', counter: 'n2', amount: { type: 'fixed', value: 5 } } }],
      },
    ],
    deck: { whenEmpty: 'reshuffle' },
    phases: [
      { type: 'reveal', count: 3 },
      { type: 'resolve' },
      { type: 'choose', pass: { counter: 'n1', amount: 1 } },
    ],
    end: { rounds: 8 },
    victory: { counter: 'n2', tiebreak: 'n1' },
  };
}

/** 中身はそのままで、番号と名前だけ変えた写しを作る。 */
export function copyGame(def: GameDef, id: string, name: string): GameDef {
  return { ...structuredClone(def), id, name };
}

/** カードと特殊カードの id（どちらとも重ならない id を作るときに使う）。 */
export function allCardIds(def: GameDef): string[] {
  return [...def.cards, ...(def.specials ?? [])].map((c) => c.id);
}

/** 新しいカード。最初は効果なしの無料カード。 */
export function newCard(def: GameDef): CardDef {
  return {
    id: freshId('c', allCardIds(def)),
    name: '新しいカード',
    icon: 'art:card',
    color: 'gray',
    copies: 3,
    effects: [],
  };
}

/** 新しい特殊カード。最初は「選んだとき」に1つめの数値+1。 */
export function newSpecial(def: GameDef): CardDef {
  const counter = def.counters[0]?.id;
  return {
    id: freshId('s', allCardIds(def)),
    name: '新しい特殊カード',
    icon: 'art:sparkle',
    color: 'yellow',
    copies: 1,
    effects: counter
      ? [{ when: 'onAcquire', action: { type: 'gain', counter, amount: { type: 'fixed', value: 1 } } }]
      : [],
  };
}

/**
 * 特殊カードを足す。特殊カードを表にするフェーズがなければ、最初の「全員が同時に選ぶ」の前に足す
 * （選ぶ前に表になっていないと、特殊カードは選べないため）。
 */
export function addSpecial(def: GameDef, card: CardDef): GameDef {
  const specials = [...(def.specials ?? []), card];
  if (def.phases.some((p) => p.type === 'special')) return { ...def, specials };
  const choose = def.phases.findIndex((p) => p.type === 'choose');
  const at = choose === -1 ? def.phases.length : choose;
  const phases = [...def.phases.slice(0, at), { type: 'special' as const }, ...def.phases.slice(at)];
  return { ...def, specials, phases };
}

/** 新しい数値。 */
export function newCounter(def: GameDef): CounterDef {
  return { id: freshId('n', def.counters.map((c) => c.id)), name: '新しい数値', initial: 0, token: 'cube' };
}

/** その数値が定義のどこで使われているか。人が読める言い方で返す。使われていなければ空。 */
export function counterUses(def: GameDef, counterId: string): string[] {
  const uses: string[] = [];
  const specialIds = new Set((def.specials ?? []).map((c) => c.id));
  for (const card of [...def.cards, ...(def.specials ?? [])]) {
    const label = specialIds.has(card.id) ? '特殊カード' : 'カード';
    if (card.cost?.counter === counterId) uses.push(`${label}「${card.name}」のコスト`);
    const inEffect = card.effects.some(({ action }) => {
      if (action.type === 'manual' || action.type === 'slot' || action.type === 'extraPick') return false;
      if (action.type === 'convert') return action.from === counterId || action.to === counterId;
      if (action.type === 'gainEach' || action.type === 'gainLowest') return action.counters.includes(counterId);
      return action.counter === counterId || (action.amount.type === 'perCounter' && action.amount.counter === counterId);
    });
    if (inEffect) uses.push(`${label}「${card.name}」の効果`);
  }
  if (def.phases.some((p) => p.type === 'choose' && p.pass?.counter === counterId)) uses.push('パスでもらえるもの');
  if (def.end.goals?.some((g) => g.counter === counterId)) uses.push('終わり方');
  for (const c of def.counters) if (c.sumOf?.includes(counterId)) uses.push(`合計の数値「${c.name}」`);
  if (def.victory.counter === counterId) uses.push('勝敗');
  if (def.victory.tiebreak === counterId) uses.push('同点のときに比べる数値');
  return uses;
}

/** カードに付いている種類（タグ）を、出てきた順に重複なく並べる。 */
export function tagList(def: GameDef): string[] {
  const seen = new Set<string>();
  for (const card of def.cards) for (const tag of card.tags ?? []) seen.add(tag);
  return [...seen];
}
