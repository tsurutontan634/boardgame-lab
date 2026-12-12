import type { ReactNode } from 'react';
import {
  describeCondition,
  timingLabel,
  type Action,
  type CardDef,
  type CardEffect,
  type Condition,
  type GameDef,
} from '../../engine';
import { ArtSvg, artIdFor } from './art';
import { CounterIcon } from './pieces';

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

/** 効果の「何を・どれだけ」を、トークンの絵を使って短く表す。 */
function EffectBody({ def, action }: { def: GameDef; action: Action }) {
  if (action.type === 'manual') {
    return (
      <span className="manual-text">
        <span className="manual-mark" role="img" aria-label="各自が手で処理する効果">
          <ArtSvg id="hand" />
        </span>
        {action.text.trim() || '（文章がまだありません）'}
      </span>
    );
  }
  if (action.type === 'slot') {
    return (
      <span className="manual-text">
        自分だけの拡張枠 +1
        <span className="sub-text">ずっと、効果の山を1枚多くめくる</span>
      </span>
    );
  }
  if (action.type === 'extraPick') {
    return <span className="manual-text">{action.now ? 'このラウンドに' : '次のラウンドに'} もう1枚選べる</span>;
  }
  if (action.type === 'gainEach' || action.type === 'gainLowest') {
    const names = action.counters.map((id) => def.counters.find((c) => c.id === id)?.name ?? id).join('・');
    const label = action.label ?? (action.type === 'gainEach' ? `${names} それぞれ` : `${names}のどれか`);
    return (
      <span className={`qty multi ${action.type === 'gainEach' ? 'is-each' : 'is-pick'}`}>
        <span className="rainbow" aria-hidden="true" />
        {label} {signed(action.value)}
      </span>
    );
  }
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

type EffectGroup = { when: CardEffect['when']; cond?: Condition; actions: Action[] };

/**
 * 続けて並んだ、同じタイミング・同じ条件の効果を1つにまとめる
 * （「選んだとき 赤+1 青+1」のように1行で見せる）。
 */
function groupByTiming(effects: CardDef['effects']): EffectGroup[] {
  const groups: EffectGroup[] = [];
  const key = (c?: Condition) => (c ? JSON.stringify(c) : '');
  for (const e of effects) {
    const last = groups[groups.length - 1];
    if (last && last.when === e.when && key(last.cond) === key(e.if)) last.actions.push(e.action);
    else groups.push({ when: e.when, cond: e.if, actions: [e.action] });
  }
  return groups;
}

/**
 * カードの絵。画像が決めてあれば画像、なければこのサイトのイラスト。
 * 対応するイラストのない絵文字だけは、そのまま文字で出す。
 */
export function CardArt({ card }: { card: CardDef }) {
  if (card.image) return <img className="card-art-img" src={card.image} alt="" loading="lazy" />;
  const art = artIdFor(card.icon);
  if (art) return <ArtSvg id={art} />;
  return <>{card.icon}</>;
}

/** 表や一覧の中で、どのカードの話かを示すための小さな札。 */
export function MiniCard({ card }: { card: CardDef }) {
  return (
    <span className={`mini-card c-${card.color ?? 'gray'}`} aria-hidden="true">
      <span className="mini-card-art">
        <CardArt card={card} />
      </span>
    </span>
  );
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
        <span className="gcard-tag">
          <span className="gcard-gem" aria-hidden="true" />
          {card.tags?.[0] ?? ''}
        </span>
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
          <CardArt card={card} />
        </span>
        <span className="gcard-name">{card.name}</span>
      </div>
      <ul className="gcard-effects">
        {groupByTiming(card.effects).map((group, i) => (
          <li key={i}>
            <span className={`when w-${group.when}`}>{timingLabel(group.when)}</span>
            {group.cond && (
              <span className="cond">
                <b>もし</b>
                {describeCondition(def, group.cond)}
              </span>
            )}
            <span className="what">
              {group.actions.map((action, j) => (
                <EffectBody key={j} def={def} action={action} />
              ))}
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
