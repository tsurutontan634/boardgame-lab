import { describe, expect, it } from 'vitest';
import {
  LIMITS,
  copyGame,
  counterUses,
  freshId,
  newCard,
  newCounter,
  describeRules,
  parseGameDef,
  simulate,
  starterGame,
  tagList,
  validateDef,
  type GameDef,
} from '../src/engine';
import { sampleVillage } from '../src/games/sample-village';
import {
  createCopy,
  createStarter,
  exportFileName,
  exportGame,
  importGame,
  newGameId,
  readGames,
  removeGame,
  uniqueName,
  upsertGame,
  writeGames,
  type StorageLike,
} from '../src/store/library';

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

const KEY = 'boardgame-lab:games:v1';

describe('ひな形（starterGame）', () => {
  const def = starterGame('g-test01', '新しいゲーム');

  it('そのまま遊べる：定義チェックで指摘が出ない', () => {
    expect(validateDef(def)).toEqual([]);
  });

  it('ボットが最後まで遊べる', () => {
    const report = simulate(def, { players: 3, games: 20, seed: 1 });
    expect(report.games).toBe(20);
    expect(report.endCodes.limit).toBe(0);
  });

  it('読み直しても同じ定義になる', () => {
    const result = parseGameDef(JSON.parse(JSON.stringify(def)));
    expect(result).toEqual({ ok: true, def });
  });
});

describe('読み込みチェック（parseGameDef）', () => {
  it('サンプルをそのまま読める', () => {
    const result = parseGameDef(JSON.parse(JSON.stringify(sampleVillage)));
    expect(result).toEqual({ ok: true, def: sampleVillage });
  });

  it('知らない項目は捨てる', () => {
    const raw = JSON.parse(JSON.stringify(sampleVillage));
    raw.extra = 'x';
    raw.cards[0].script = 'alert(1)';
    raw.counters[0].secret = 1;
    const result = parseGameDef(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.def).toEqual(sampleVillage);
    expect('extra' in result.def).toBe(false);
    expect('script' in result.def.cards[0]).toBe(false);
  });

  it.each([
    ['ゲームでないもの', 'hello'],
    ['配列', []],
    ['形式の番号が違う', { ...sampleVillage, schema: 2 }],
    ['番号に使えない文字', { ...sampleVillage, id: 'a/b' }],
    ['名前が文字でない', { ...sampleVillage, name: 5 }],
    ['カードが配列でない', { ...sampleVillage, cards: {} }],
    ['枚数が整数でない', { ...sampleVillage, cards: [{ ...sampleVillage.cards[0], copies: 1.5 }] }],
    ['知らない効果', { ...sampleVillage, cards: [{ ...sampleVillage.cards[0], effects: [{ when: 'onAcquire', action: { type: 'steal' } }] }] }],
    ['知らないフェーズ', { ...sampleVillage, phases: [{ type: 'trade' }] }],
    ['知らない色', { ...sampleVillage, cards: [{ ...sampleVillage.cards[0], color: 'black' }] }],
    ['人数がない', { ...sampleVillage, players: undefined }],
  ])('%s は断る', (_label, value) => {
    const result = parseGameDef(JSON.parse(JSON.stringify(value)));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.length).toBeGreaterThan(0);
  });

  it('途中まで入力した状態（名前が空など）は読める', () => {
    const def = { ...starterGame('g-a', ''), summary: '' };
    expect(parseGameDef(JSON.parse(JSON.stringify(def)))).toEqual({ ok: true, def });
  });
});

describe('見える範囲（ゲームの設計に持たせる最初の設定）', () => {
  it('決めた値を読み直せる。決めていなければ項目ごとない', () => {
    const withVisibility = { ...JSON.parse(JSON.stringify(sampleVillage)), visibility: 'scores' };
    const parsed = parseGameDef(withVisibility);
    expect(parsed.ok && parsed.def.visibility).toBe('scores');
    const plain = parseGameDef(JSON.parse(JSON.stringify(sampleVillage)));
    expect(plain.ok && 'visibility' in plain.def).toBe(false);
  });

  it('知らない値は読まない', () => {
    expect(parseGameDef({ ...JSON.parse(JSON.stringify(sampleVillage)), visibility: 'secret' }).ok).toBe(false);
  });

  it('見せない設計のときだけ、ルール文に一言そえる', () => {
    const lines = (def: GameDef) => describeRules(def).flatMap((s) => s.lines).join('\n');
    expect(lines(sampleVillage)).not.toContain('見ない');
    expect(lines({ ...sampleVillage, visibility: 'all' })).not.toContain('見ない');
    expect(lines({ ...sampleVillage, visibility: 'scores' })).toContain('取ったカードは見ない');
    expect(lines({ ...sampleVillage, visibility: 'hidden' })).toContain('終わったときにまとめて発表する');
  });
});

describe('編集のための関数', () => {
  const def = starterGame('g-a', 'テスト');

  it('freshId は使われていない番号を返す', () => {
    expect(freshId('c', [])).toBe('c1');
    expect(freshId('c', ['c1', 'c2', 'c4'])).toBe('c3');
  });

  it('新しいカードと数値は、ほかと重ならない番号になる', () => {
    expect(def.cards.map((c) => c.id)).not.toContain(newCard(def).id);
    expect(def.counters.map((c) => c.id)).not.toContain(newCounter(def).id);
  });

  it('copyGame は元の定義とつながっていない写しを作る', () => {
    const copy = copyGame(def, 'g-b', '写し');
    expect(copy.id).toBe('g-b');
    expect(copy.name).toBe('写し');
    copy.cards[0].name = '変えた';
    expect(def.cards[0].name).toBe('畑');
  });

  it('counterUses は数値が使われている場所を挙げる', () => {
    const coin = counterUses(def, 'n1');
    expect(coin).toContain('カード「畑」の効果');
    expect(coin).toContain('カード「屋台」のコスト');
    expect(coin).toContain('パスでもらえるもの');
    expect(coin).toContain('同点のときに比べる数値');
    expect(counterUses(def, 'n2')).toContain('勝敗');
    expect(counterUses(def, 'nope')).toEqual([]);
  });

  it('counterUses は「たまるごとに」と交換の数値も見る', () => {
    const extra: GameDef = {
      ...def,
      counters: [...def.counters, { id: 'n3', name: '木', initial: 0 }, { id: 'n4', name: '石', initial: 0 }],
      cards: [
        {
          id: 'x1',
          name: '製材所',
          copies: 1,
          effects: [
            { when: 'gameEnd', action: { type: 'gain', counter: 'n2', amount: { type: 'perCounter', counter: 'n3', per: 2, value: 1 } } },
          ],
        },
        {
          id: 'x2',
          name: '石切り場',
          copies: 1,
          effects: [{ when: 'everyRound', action: { type: 'convert', from: 'n1', fromAmount: 1, to: 'n4', toAmount: 1 } }],
        },
      ],
    };
    expect(counterUses(extra, 'n3')).toEqual(['カード「製材所」の効果']);
    expect(counterUses(extra, 'n4')).toEqual(['カード「石切り場」の効果']);
  });

  it('tagList は種類を出てきた順に重複なく並べる', () => {
    expect(tagList(def)).toEqual(['生産', 'お店', '建物']);
  });
});

describe('定義チェック：エディタで起こりうる入力', () => {
  const def = starterGame('g-a', 'テスト');
  const messages = (d: GameDef, level: 'error' | 'warning') =>
    validateDef(d)
      .filter((i) => i.level === level)
      .map((i) => i.message);

  it('上限を超えた数はエラーにする', () => {
    expect(messages({ ...def, players: { min: LIMITS.players + 1, max: null } }, 'error')).toHaveLength(1);
    expect(messages({ ...def, end: { rounds: LIMITS.rounds + 1 } }, 'error')).toHaveLength(1);
    expect(messages({ ...def, phases: [{ type: 'reveal', count: LIMITS.reveal + 1 }, ...def.phases.slice(1)] }, 'error')).toHaveLength(1);
    const many = { ...def, cards: [{ ...def.cards[0], copies: LIMITS.copies + 1 }, ...def.cards.slice(1)] };
    expect(messages(many, 'error')).toHaveLength(1);
    const rich = { ...def, counters: [{ ...def.counters[0], initial: LIMITS.amount + 1 }, def.counters[1]] };
    expect(messages(rich, 'error')).toHaveLength(1);
  });

  it('空の名前や、同じ名前の数値は注意にする', () => {
    expect(messages({ ...def, name: '  ' }, 'warning')).toContain('ゲームの名前が空です。');
    const noName = { ...def, cards: [{ ...def.cards[0], name: '' }, ...def.cards.slice(1)] };
    expect(messages(noName, 'warning')).toContain('名前が空のカードがあります。');
    const twins = { ...def, counters: [def.counters[0], { ...def.counters[1], name: 'コイン' }] };
    expect(messages(twins, 'warning').some((m) => m.includes('「コイン」という名前の数値が2つ'))).toBe(true);
    expect(messages(noName, 'error')).toEqual([]);
  });
});

describe('自分のゲームの保存（library）', () => {
  it('保存して読み直せる', () => {
    const storage = fakeStorage();
    const a = starterGame('g-a', 'A');
    const b = starterGame('g-b', 'B');
    expect(writeGames(storage, [a, b])).toEqual({ ok: true });
    expect(readGames(storage)).toEqual([a, b]);
  });

  it('何もなければ空、壊れたデータは飛ばす', () => {
    expect(readGames(fakeStorage())).toEqual([]);
    expect(readGames(fakeStorage({ [KEY]: 'not json' }))).toEqual([]);
    expect(readGames(fakeStorage({ [KEY]: '{"a":1}' }))).toEqual([]);
    const good = starterGame('g-a', 'A');
    const mixed = JSON.stringify([{ broken: true }, good, { ...good, name: '同じ番号' }]);
    expect(readGames(fakeStorage({ [KEY]: mixed }))).toEqual([good]);
  });

  it('保存先が使えなくても落ちない', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(readGames(broken)).toEqual([]);
    const result = writeGames(broken, []);
    expect(result.ok).toBe(false);
  });

  it('upsertGame は置き換えるか先頭に足す、removeGame は取り除く', () => {
    const a = starterGame('g-a', 'A');
    const b = starterGame('g-b', 'B');
    const list = upsertGame([a], b);
    expect(list.map((g) => g.id)).toEqual(['g-b', 'g-a']);
    const renamed = { ...a, name: 'A2' };
    expect(upsertGame(list, renamed).map((g) => g.name)).toEqual(['B', 'A2']);
    expect(removeGame(list, 'g-b')).toEqual([a]);
  });

  it('番号と名前は重ならないように付ける', () => {
    const id = newGameId([]);
    expect(id).toMatch(/^g-[0-9a-z]{6}$/);
    // 最初の候補が使われていたら、次の候補にする
    const rolls = [0.5, 0.5, 0.25];
    const first = newGameId([], () => 0.5);
    expect(newGameId([first], () => rolls.shift()!)).not.toBe(first);

    expect(uniqueName('村', [])).toBe('村');
    expect(uniqueName('村', ['村', '村 2'])).toBe('村 3');
  });

  it('ひな形と複製は、自分のゲームとして新しい番号になる', () => {
    const first = createStarter([]);
    const second = createStarter([first]);
    expect(second.id).not.toBe(first.id);
    expect(second.name).toBe('新しいゲーム 2');

    const copy = createCopy([first], sampleVillage);
    expect(copy.id).toMatch(/^g-/);
    expect(copy.name).toBe(`${sampleVillage.name}（改造）`);
    expect(copy.cards).toEqual(sampleVillage.cards);
    expect(copy.cards).not.toBe(sampleVillage.cards);
  });

  it('書き出したファイルを読み込める（番号は付け直す）', () => {
    const original = starterGame('g-a', 'わたしのゲーム');
    const result = importGame([original], exportGame(original));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.def.id).not.toBe('g-a');
    expect(result.def.name).toBe('わたしのゲーム 2');
    expect({ ...result.def, id: 'g-a', name: 'わたしのゲーム' }).toEqual(original);
  });

  it('読めないファイルは理由を返す', () => {
    expect(importGame([], 'これはゲームではない').ok).toBe(false);
    expect(importGame([], '{"schema":1}').ok).toBe(false);
    expect(importGame([], '[]').ok).toBe(false);
  });

  it('ファイル名に使えない文字は置き換える', () => {
    expect(exportFileName(starterGame('g-a', '村/町: 第2版?'))).toBe('村_町_ 第2版_.json');
    expect(exportFileName(starterGame('g-a', '   '))).toBe('game.json');
  });
});
