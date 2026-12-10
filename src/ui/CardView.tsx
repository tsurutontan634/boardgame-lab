import { describeCost, describeEffect, type CardDef, type GameDef } from '../engine';

interface Props {
  def: GameDef;
  card: CardDef;
  /** 山札に入っている枚数を表示するか。 */
  showCopies?: boolean;
}

export function CardView({ def, card, showCopies }: Props) {
  const free = !card.cost || card.cost.amount <= 0;
  return (
    <div className="card">
      <div className="card-head">
        <span className="card-name">{card.name}</span>
        <span className={free ? 'cost is-free' : 'cost'}>{describeCost(def, card)}</span>
      </div>
      <ul className="card-effects">
        {card.effects.map((effect, i) => (
          <li key={i}>{describeEffect(def, effect)}</li>
        ))}
        {card.effects.length === 0 && <li className="muted">効果なし</li>}
      </ul>
      <div className="card-foot">
        {card.tags?.map((tag) => (
          <span className="tag" key={tag}>
            {tag}
          </span>
        ))}
        {showCopies && <span className="copies">山札に{card.copies}枚</span>}
      </div>
    </div>
  );
}
