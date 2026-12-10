import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { starterGame } from '../src/engine';
import { sampleVillage } from '../src/games/sample-village';
import { EditorPage } from '../src/ui/editor/EditorPage';
import { GameCard, MiniCard } from '../src/ui/table/GameCard';

describe('カードの絵', () => {
  const field = sampleVillage.cards[0];

  it('画像が決めてなければ、絵文字を出す', () => {
    const html = renderToStaticMarkup(createElement(GameCard, { def: sampleVillage, card: field }));
    expect(html).toContain('🌾');
    expect(html).not.toContain('<img');
  });

  it('画像が決めてあれば、絵文字の代わりに画像を出す（大きいカードでも小さい札でも）', () => {
    const card = { ...field, image: '/art/field.png' };
    const big = renderToStaticMarkup(createElement(GameCard, { def: sampleVillage, card }));
    expect(big).toContain('<img class="card-art-img" src="/art/field.png"');
    expect(big).not.toContain('🌾');

    const mini = renderToStaticMarkup(createElement(MiniCard, { card }));
    expect(mini).toContain('src="/art/field.png"');
  });
});

describe('エディタの画面', () => {
  const def = starterGame('g-test01', 'テストのゲーム');

  it('ひな形を開くと、決めることが順に並び、指摘なしと出る', () => {
    const html = renderToStaticMarkup(createElement(EditorPage, { def }));
    for (const heading of ['ゲームの基本', '数値', 'カード', '1ラウンドの流れ', '終わり方と勝敗']) {
      expect(html).toContain(heading);
    }
    expect(html).toContain('テストのゲーム');
    expect(html).toContain('カード「畑」を編集');
    expect(html).toContain('指摘はありません');
    expect(html).not.toContain('エラーを直すと試せます');
  });

  it('エラーがあると、指摘を出して、試すボタンを押せなくする', () => {
    const broken = { ...def, end: {} };
    const html = renderToStaticMarkup(createElement(EditorPage, { def: broken }));
    expect(html).toContain('終了条件がありません');
    expect(html).toContain('エラーを直すと試せます');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>一人回しで試す/);
  });
});
