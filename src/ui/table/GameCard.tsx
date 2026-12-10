import type { ReactNode } from 'react';
import { timingLabel, type Action, type CardDef, type GameDef } from '../../engine';
import { CounterIcon } from './pieces';

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

/** 効果の「何を・どれだけ」を、トークンの絵を使って短く表す。 */
function EffectBody({ def, action }: { def: GameDef; action: Action }) {
  if (action.type === 'convert') {
    return (
      <>
        <span className="qty">
          <CounterIcon def={def} counter={action.from} />
          {action.fromAmount}
        </span>
        <span className="arrow" aria-label="を払って">
          →
        </span>
        <span className="qty">
          <CounterIcon def={def} counter={action.to} />
          {signed(action.toAmount)}
        </span>
      </>
    );
  }
  const gain = (
    <span className="qty">
      <CounterIcon def={def} counter={action.counter} />
      {signed(action.amount.value)}
    </span>
  );
  switch (action.amount.type) {
    case 'fixed':
      return gain;
    case 'perOwnCard':
      return (
        <>
          <span className="per">{action.amount.tag ? `「${action.amount.tag}」` : 'カード'}1枚ごとに</span>
          {gain}
        </>
      );
    case 'perCounter':
      return (
        <>
          <span className="per">
            <span className="qty">
              <CounterIcon def={def} counter={action.amount.counter} />
              {action.amount.per}
            </span>
            ごとに
          </span>
          {gain}
        </>
      );
  }
}

interface Props {
  def: GameDef;
  card: CardDef;
  /** lg は場や一覧に並べる大きさ、sm は自分の場に並べる大きさ。 */
  size?: 'lg' | 'sm';
  /** 右上に付ける小さな札（×2、NEW など）。 */
  badge?: ReactNode;
  /** カードの下に添える一言（山札の枚数など）。 */
  footer?: ReactNode;
}

export function GameCard({ def, card, size = 'lg', badge, footer }: Props) {
  const free = !card.cost || card.cost.amount <= 0;
  return (
    <div className={`gcard is-${size} c-${card.color ?? 'gray'}`}>
      <div className="gcard-band">
        <span className="gcard-tag">{card.tags?.[0] ?? ''}</span>
        <span className={free ? 'gcard-cost is-free' : 'gcard-cost'}>
          {free ? (
            '無料'
          ) : (
            <>
              <CounterIcon def={def} counter={card.cost!.counter} size={size === 'lg' ? 18 : 14} />
              {card.cost!.amount}
            </>
          )}
        </span>
      </div>
      <div className="gcard-main">
        <span className="gcard-art" aria-hidden="true">
          {card.icon ?? '🃏'}
        </span>
        <span className="gcard-name">{card.name}</span>
      </div>
      <ul className="gcard-effects">
        {card.effects.map((effect, i) => (
          <li key={i}>
            <span className={`when w-${effect.when}`}>{timingLabel(effect.when)}</span>
            <span className="what">
              <EffectBody def={def} action={effect.action} />
            </span>
          </li>
        ))}
        {card.effects.length === 0 && <li className="none">効果なし</li>}
      </ul>
      {footer && <div className="gcard-foot">{footer}</div>}
      {badge && <span className="gcard-badge">{badge}</span>}
    </div>
  );
}
