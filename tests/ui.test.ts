import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GameCard, MiniCard } from '../src/ui/table/GameCard';
import { sampleVillage } from '../src/games/sample-village';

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
