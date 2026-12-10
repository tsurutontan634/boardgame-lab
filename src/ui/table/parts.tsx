// 卓の上に並ぶ部品。一人回しとオンライン対戦の両方で使う。

import { useMemo } from 'react';
import { PHASE_LABEL, getCard, type Choice, type ChoiceOption, type GameDef } from '../../engine';
import { GameCard } from './GameCard';
import { CounterIcon, Meeple, playerColor } from './pieces';

export function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

/** いま何ラウンド目か。ラウンド数が決まっていれば、マスを並べて見せる。 */
export function RoundTrack({ def, round }: { def: GameDef; round: number }) {
  const total = def.end.rounds;
  if (total === undefined || total > 20) {
    return (
      <div className="round-plain">
        ラウンド <b>{round}</b>
      </div>
    );
  }
  return (
    <div className="round-track" role="img" aria-label={`ラウンド ${round} / ${total}`}>
      <span className="round-track-label">ラウンド</span>
      <ol>
        {Array.from({ length: total }, (_, i) => {
          const n = i + 1;
          const cls = n < round ? 'is-done' : n === round ? 'is-current' : '';
          return (
            <li key={n} className={cls}>
              {n}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function Pile({ label, count, flat }: { label: string; count: number; flat?: boolean }) {
  return (
    <div className={`pile${flat ? ' is-flat' : ''}${count === 0 ? ' is-empty' : ''}`}>
      <span className="pile-stack" aria-hidden="true" />
      <span className="pile-text">
        {label}
        <b>{count}</b>
      </span>
    </div>
  );
}

/** 1ラウンドの流れ。いまどこにいるかに印を付ける。 */
export function PhaseStrip({ def, phaseIndex, playing }: { def: GameDef; phaseIndex: number; playing: boolean }) {
  return (
    <ol className="phase-strip" aria-label="1ラウンドの流れ">
      {def.phases.map((phase, i) => {
        const cls = !playing || i < phaseIndex ? 'is-done' : i === phaseIndex ? 'is-current' : '';
        return (
          <li key={i} className={cls} aria-current={cls === 'is-current' ? 'step' : undefined}>
            {PHASE_LABEL[phase.type]}
          </li>
        );
      })}
    </ol>
  );
}

/** カードやパスの下の縁に並ぶコマ。誰が選んだかは席の「済」でも分かるので、ここでは飾りとして扱う。 */
export function MeepleRow({ players }: { players: number[] }) {
  if (players.length === 0) return null;
  return (
    <span className="meeple-row">
      {players.map((i) => (
        <Meeple key={i} color={playerColor(i)} size={26} />
      ))}
    </span>
  );
}

interface FieldSlotProps {
  def: GameDef;
  option: ChoiceOption;
  /** 配るアニメーションの順番。 */
  order: number;
  selected: boolean;
  /** 選ぶ人の席。コマと枠の色に使う。 */
  seat: number;
  meeples: number[];
  onChoose: (choice: Choice) => void;
}

/** 場のカード1枚。押すと選ぶ。 */
export function FieldSlot({ def, option, order, selected, seat, meeples, onChoose }: FieldSlotProps) {
  const card = option.card!;
  const cls = ['field-slot', `p-${playerColor(seat)}`];
  if (selected) cls.push('is-selected');
  if (!option.legal) cls.push('is-locked');
  return (
    <button
      type="button"
      className={cls.join(' ')}
      style={{ animationDelay: `${order * 90}ms` }}
      aria-pressed={selected}
      disabled={!option.legal}
      onClick={() => onChoose(option.choice)}
    >
      <GameCard def={def} card={card} />
      {!option.legal && <span className="lock-note">{option.reason}</span>}
      <MeepleRow players={meeples} />
    </button>
  );
}

interface PassSlotProps {
  def: GameDef;
  /** パスしたときにもらえるもの。なければ何も得ない。 */
  reward?: { counter: string; amount: number };
  selected: boolean;
  seat: number;
  meeples: number[];
  onChoose: () => void;
}

export function PassSlot({ def, reward, selected, seat, meeples, onChoose }: PassSlotProps) {
  return (
    <button
      type="button"
      className={`pass-slot p-${playerColor(seat)}${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      onClick={onChoose}
    >
      <span className="pass-title">パス</span>
      <span className="pass-sub">
        {reward ? (
          <>
            <CounterIcon def={def} counter={reward.counter} />
            {signed(reward.amount)}
          </>
        ) : (
          '何も得ない'
        )}
      </span>
      <MeepleRow players={meeples} />
    </button>
  );
}

interface MatProps {
  def: GameDef;
  name: string;
  /** 席の番号。色に使う。 */
  seat: number;
  tableau: readonly { cardId: string; acquiredRound: number }[];
  /** このラウンドに置いたカードに NEW を付ける。 */
  newestRound: number;
}

/** 自分の場。選んだカードが、種類ごとにまとまって並ぶ。 */
export function Mat({ def, name, seat, tableau, newestRound }: MatProps) {
  const groups = useMemo(() => {
    const map = new Map<string, { count: number; isNew: boolean }>();
    for (const inst of tableau) {
      const g = map.get(inst.cardId) ?? { count: 0, isNew: false };
      g.count++;
      if (inst.acquiredRound === newestRound) g.isNew = true;
      map.set(inst.cardId, g);
    }
    return [...map.entries()].map(([cardId, g]) => ({ card: getCard(def, cardId), ...g }));
  }, [def, tableau, newestRound]);

  return (
    <section className={`mat p-${playerColor(seat)}`} role="tabpanel" aria-label={`${name}の場`}>
      <h2 className="mat-title">
        {name}の場
        <span className="mat-count">{tableau.length}枚</span>
      </h2>
      {groups.length === 0 ? (
        <p className="mat-empty">まだカードがありません。選んだカードがここに並びます。</p>
      ) : (
        <div className="mat-cards">
          {groups.map(({ card, count, isNew }) => (
            <GameCard
              key={card.id}
              def={def}
              card={card}
              size="sm"
              badge={
                isNew || count > 1 ? (
                  <>
                    {isNew && <span className="new">NEW</span>}
                    {count > 1 && <span className="times">×{count}</span>}
                  </>
                ) : undefined
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}
