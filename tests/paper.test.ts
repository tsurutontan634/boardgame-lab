import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  SHEET_MAX_ROUNDS,
  buildSheet,
  createTable,
  describeFinish,
  describeRevealed,
  describeTimes,
  endTable,
  replayTable,
  stepTable,
  type CardDef,
  type GameDef,
  type GameState,
} from '../src/engine';
import { sampleTwoPiles } from '../src/games/sample-two-piles';
import { sampleVillage } from '../src/games/sample-village';
import { PaperHost } from '../src/ui/paper/PaperHost';
import { SheetPage } from '../src/ui/paper/SheetPage';
import { parseRoute, routeToHash } from '../src/ui/route';

const onReveal = (value: number) =>
  ({ when: 'onReveal', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value } } }) as const;

function card(id: string, extra: Partial<CardDef> = {}): CardDef {
  return { id, name: id, copies: 20, effects: [onReveal(1)], ...extra };
}

function makeDef(overrides: Partial<GameDef> = {}): GameDef {
  return {
    schema: 1,
    id: 'paper',
    name: '紙のテスト',
    summary: '',
    players: { min: 1, max: null },
    counters: [
      { id: 'coin', name: 'コイン', initial: 0 },
      { id: 'point', name: '得点', initial: 0 },
    ],
    cards: [card('a')],
    deck: { whenEmpty: 'continue' },
    phases: [{ type: 'trigger', count: 2 }, { type: 'reveal', count: 3 }, { type: 'choose' }, { type: 'clear' }],
    end: { rounds: 3 },
    victory: { counter: 'point' },
    ...overrides,
  };
}

const total = (s: GameState) =>
  s.deck.length + s.field.length + s.discard.length + s.effectDeck.length + s.effectField.length + s.effectDiscard.length;

describe('進行役の卓（プレイヤーなしで山だけを進める）', () => {
  it('用意しただけでは、まだ何もめくらない', () => {
    const s = createTable(makeDef(), 1);
    expect(s.players).toEqual([]);
    expect(s.deck).toHaveLength(20);
    expect(s.field).toEqual([]);
    expect(s.round).toBe(1);
    expect(s.phaseIndex).toBe(0);
  });

  it('押すたびに、見せる手順を1つずつ進める', () => {
    const def = makeDef();
    let p = stepTable(def, createTable(def, 1));
    expect(p.step).toMatchObject({ round: 1, phaseIndex: 0, phase: { type: 'trigger' } });
    expect(p.state.effectField).toEqual([]);

    p = stepTable(def, p.state);
    expect(p.step).toMatchObject({ round: 1, phaseIndex: 1, phase: { type: 'reveal' } });
    expect(p.state.field).toHaveLength(3);

    p = stepTable(def, p.state);
    expect(p.step).toMatchObject({ round: 1, phaseIndex: 2, phase: { type: 'choose' } });
    // 選ぶのは紙の上。サイトは場をそのままにして待つ
    expect(p.state.field).toHaveLength(3);
  });

  it('「場を片づける」とラウンドの区切りは、止まらずに通る', () => {
    const def = makeDef();
    let p = replayTable(def, 1, 3);
    p = stepTable(def, p.state);
    // 片づけ → ラウンド2 → 効果の山をめくる、まで一度に進む
    expect(p.step).toMatchObject({ round: 2, phaseIndex: 0, phase: { type: 'trigger' } });
    expect(p.state.field).toEqual([]);
    expect(p.state.effectField).toHaveLength(2);
    expect(p.state.effectDeck).toHaveLength(1);
    expect(total(p.state)).toBe(20);
  });

  it('決めたラウンド数で終わる。終わったあとは進まない', () => {
    const def = makeDef();
    const last = replayTable(def, 1, 9);
    expect(last.state.status).toBe('playing');
    expect(last.step).toMatchObject({ round: 3, phase: { type: 'choose' } });

    const end = stepTable(def, last.state);
    expect(end.state.status).toBe('ended');
    expect(end.state.endReason).toBe('3ラウンドが終わった');
    expect(end.step).toBeNull();
    expect(replayTable(def, 1, 50).state).toEqual(end.state);
  });

  it('同じ並び番号と回数なら、いつでも同じ様子になる', () => {
    expect(replayTable(sampleTwoPiles, 7, 11)).toEqual(replayTable(sampleTwoPiles, 7, 11));
    expect(replayTable(sampleTwoPiles, 7, 11).state.field).not.toEqual(replayTable(sampleTwoPiles, 8, 11).state.field);
    expect(replayTable(sampleTwoPiles, 7, 0).step).toBeNull();
  });

  it('見本「ふたつの山」は、36回押すと12ラウンドが終わり、選ぶ山がなくなって終わる', () => {
    // 1ラウンドに止まる手順は3つ（効果の山・場を公開・選ぶ）。選ぶ山は36枚で、毎ラウンド3枚使う
    const before = replayTable(sampleTwoPiles, 3, 36);
    expect(before.state.status).toBe('playing');
    expect(before.state.round).toBe(12);
    const end = replayTable(sampleTwoPiles, 3, 37).state;
    expect(end.status).toBe('ended');
    expect(end.endReason).toBe('選ぶ山が尽きた');
    expect(end.round).toBe(12);
  });

  it('効果の山を使わないゲームでも進められる（効果の処理は各自が紙で行う）', () => {
    const kinds: string[] = [];
    let p = { state: createTable(sampleVillage, 5), step: null } as ReturnType<typeof stepTable>;
    for (let i = 0; i < 4; i++) {
      p = stepTable(sampleVillage, p.state);
      kinds.push(`${p.step?.round}:${p.step?.phase.type}`);
    }
    expect(kinds).toEqual(['1:reveal', '1:resolve', '1:choose', '2:reveal']);
    expect(p.state.field).toHaveLength(3);
  });

  it('選ぶ山が尽きたら終わる設定では、そこで終わる', () => {
    const def = makeDef({ cards: [card('a', { copies: 5 })], deck: { whenEmpty: 'end' }, end: { rounds: 9 } });
    const p = replayTable(def, 1, 20);
    expect(p.state.status).toBe('ended');
    expect(p.state.endReason).toBe('選ぶ山が尽きた');
  });

  it('進行役が、途中で終わりにできる', () => {
    const def = makeDef();
    const mid = replayTable(def, 1, 4).state;
    const ended = endTable(def, mid, '進行役がここで終わりにした');
    expect(ended.status).toBe('ended');
    expect(ended.endReason).toBe('進行役がここで終わりにした');
    expect(mid.status).toBe('playing');
    expect(endTable(def, ended, 'もう一度')).toBe(ended);
  });

  it('終わらない定義でも固まらない', () => {
    const def = makeDef({ phases: [{ type: 'clear' }], end: { goals: [{ counter: 'point', value: 10 }] } });
    const p = stepTable(def, createTable(def, 1));
    expect(p.state.status).toBe('ended');
    expect(p.state.endCode).toBe('limit');
  });
});

describe('読み上げの文章', () => {
  it('同じカードが何枚も出たときの回数を、重ね方に合わせて伝える', () => {
    expect(describeTimes('match', 1)).toBeNull();
    expect(describeTimes('match', 2)).toBe('2枚出たので、印の数だけ（多くても2回ぶん）');
    expect(describeTimes('single', 1)).toBeNull();
    expect(describeTimes('single', 3)).toContain('3回ぶん（印の数は関係なし）');
    expect(describeTimes('multiply', 1)).toBe('印1つにつき1回ぶん');
    expect(describeTimes('multiply', 2)).toBe('2枚出たので、印1つにつき2回ぶん');
  });

  it('出たカードを種類ごとにまとめ、印がある人のすることを書く', () => {
    const groups = describeRevealed(sampleTwoPiles, ['field', 'tower', 'field', 'market']);
    expect(groups.map((g) => [g.card.id, g.count])).toEqual([
      ['field', 2],
      ['tower', 1],
      ['market', 1],
    ]);
    expect(groups[0].effects).toEqual(['コイン+1']);
    expect(groups[0].times).toBe('2枚出たので、印の数だけ（多くても2回ぶん）');
    // 「ゲーム終了時」だけのカードは、出ても何も起きない
    expect(groups[1].effects).toEqual([]);
    expect(groups[1].times).toBeNull();
    expect(groups[2].effects).toEqual(['コイン2を払って得点+3']);
    expect(groups[2].times).toBeNull();
  });

  it('終わったあとにすることを書く', () => {
    const lines = describeFinish(sampleTwoPiles);
    expect(lines[0]).toBe('「塔」に印がある人：印1つにつき 得点+4');
    expect(lines.some((l) => l.includes('「金庫」に印がある人'))).toBe(true);
    expect(lines.at(-2)).toBe('得点を数えて、シートの「最後の得点」に書く。');
    expect(lines.at(-1)).toBe('得点がいちばん多い人の勝ち。同点ならコインが多い人。');
  });
});

describe('印刷するシート', () => {
  it('カードごとに、選べる回数ぶんの印の欄を用意する', () => {
    const sheet = buildSheet(sampleTwoPiles);
    expect(sheet.title).toBe('ふたつの山（見本）');
    expect(sheet.cards).toHaveLength(10);
    const marks = Object.fromEntries(sheet.cards.map((c) => [c.card.id, c.marks]));
    // 効果の山のゲームでは、枚数より多くは選べない
    expect(marks.field).toBe(6);
    expect(marks.storyteller).toBe(2);
    expect(sheet.cards[0].effects).toEqual([{ when: '効果の山から出たとき', text: 'コイン+1' }]);
    expect(sheet.cards[0].cost).toBeNull();
    expect(sheet.pickLabel).toBe('印を付けたカード');
  });

  it('記録欄は決めたラウンド数ぶん。数値の列と、勝敗を決める数値の欄がある', () => {
    const sheet = buildSheet(sampleTwoPiles);
    // 見本は選ぶ山（36枚）がなくなるまで：毎ラウンド3枚なので、長くても12ラウンド
    expect(sheet.rounds).toBe(12);
    expect(sheet.longest).toBe(12);
    expect(sheet.roundsOpen).toBe(false);
    expect(sheet.counters.map((c) => c.name)).toEqual(['コイン', '得点']);
    expect(sheet.scoreName).toBe('得点');
    expect(sheet.flow).toEqual(['効果の山をめくる', '場を公開する', '全員が同時に選ぶ', '場を片づける']);
  });

  it('山を切り直すゲームでは印を多めに、コストのあるカードにはコストを書く', () => {
    const sheet = buildSheet(sampleVillage);
    expect(sheet.pickLabel).toBe('取ったカード');
    for (const c of sheet.cards) expect(c.marks).toBeGreaterThanOrEqual(3);
    expect(sheet.cards.some((c) => c.cost !== null)).toBe(true);
  });

  it('長いゲームや、ラウンド数で終わらないゲームは、欄を上限までにして続きを裏に書いてもらう', () => {
    const long = buildSheet(makeDef({ end: { rounds: 40 } }));
    expect(long.rounds).toBe(SHEET_MAX_ROUNDS);
    expect(long.roundsOpen).toBe(true);
    const open = buildSheet(makeDef({ end: { goals: [{ counter: 'point', value: 20 }] } }));
    expect(open.rounds).toBe(12);
    expect(open.roundsOpen).toBe(true);
  });

  it('0枚のカードは載せない', () => {
    const sheet = buildSheet(makeDef({ cards: [card('a'), card('b', { copies: 0 })] }));
    expect(sheet.cards.map((c) => c.card.id)).toEqual(['a']);
  });
});

describe('画面', () => {
  it('アドレスに、山の並び番号と進めた回数が入る', () => {
    const route = { screen: 'paper', gameId: 'g-1', seed: 123456, steps: 7 } as const;
    expect(routeToHash(route)).toBe('#/paper/g-1/123456/7');
    expect(parseRoute('#/paper/g-1/123456/7')).toEqual(route);
    expect(parseRoute('#/paper/g-1/123456')).toEqual({ ...route, steps: 0 });
    expect(parseRoute('#/paper/g-1/abc')).toEqual({ screen: 'game', gameId: 'g-1' });
    expect(parseRoute('#/sheet/g-1')).toEqual({ screen: 'sheet', gameId: 'g-1' });
  });

  it('進行役の画面：はじめる前は、準備することを出す', () => {
    const html = renderToStaticMarkup(createElement(PaperHost, { def: sampleTwoPiles, seed: 7, steps: 0 }));
    expect(html).toContain('はじめる前に');
    expect(html).toContain('シートを印刷する');
    expect(html).toContain('はじめる');
    expect(html).toContain('選ぶ山');
  });

  it('進行役の画面：効果の山から出たカードと、印がある人のすることを出す', () => {
    // 3ラウンド目の「効果の山をめくる」（1・2ラウンドで3手順ずつ、そのあと1回）
    const html = renderToStaticMarkup(createElement(PaperHost, { def: sampleTwoPiles, seed: 7, steps: 7 }));
    expect(html).toContain('効果の山から 3枚');
    expect(html).toContain('に印がある人');
    expect(html).toContain('次へ');
  });

  it('進行役の画面：出たカードの種類が多いときは、小さい札にして1画面に収める', () => {
    const few = renderToStaticMarkup(createElement(PaperHost, { def: sampleTwoPiles, seed: 7, steps: 7 }));
    expect(few).toContain('paper-calls is-few');
    const many = renderToStaticMarkup(createElement(PaperHost, { def: sampleTwoPiles, seed: 7, steps: 28 }));
    expect(many).toContain('効果の山から 10枚');
    expect(many).toContain('paper-calls is-many');
    expect(many).toContain('mini-card');
    expect(many).toContain('×2');
  });

  it('進行役の画面：選ぶ時間には、することと時間の操作を出す', () => {
    const html = renderToStaticMarkup(createElement(PaperHost, { def: sampleTwoPiles, seed: 7, steps: 3 }));
    expect(html).toContain('選ぶ時間');
    expect(html).toContain('印を1つぬってください');
    expect(html).toContain('時間を計る');
  });

  it('進行役の画面：終わったら、得点の数え方を出す', () => {
    const html = renderToStaticMarkup(createElement(PaperHost, { def: sampleTwoPiles, seed: 7, steps: 37 }));
    expect(html).toContain('ゲーム終了');
    expect(html).toContain('選ぶ山が尽きた');
    expect(html).toContain('得点がいちばん多い人の勝ち');
    expect(html).toContain('新しい山でもう一度');
  });

  it('シート：カード、印の欄、記録欄、ルールが載る', () => {
    const html = renderToStaticMarkup(createElement(SheetPage, { def: sampleTwoPiles }));
    expect(html).toContain('印刷する');
    expect(html).toContain('なまえ');
    for (const c of sampleTwoPiles.cards) expect(html).toContain(c.name);
    // 最初は小さめ（A4に2人ぶん）なので、同じシートが2つ並ぶ
    expect(html).toContain('小さめ（A4に2人ぶん）');
    expect(html.match(/class="sheet-half"/g)).toHaveLength(2);
    expect(html.match(/class="sheet-box"/g)).toHaveLength(72);
    expect(html).toContain('ゲームが終わるとき（どれか1つ）');
    expect(html).toContain('誰かの得点が50以上になった');
    expect(html).toContain('選ぶ山がなくなった');
    expect(html).toContain('最後の得点');
    expect(html).toContain('1ラウンドの流れ');
    expect(html).toContain('印1つが、カード1枚ぶん');
  });
});
