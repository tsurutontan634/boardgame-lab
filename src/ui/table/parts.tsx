// 卓の上に並ぶ部品。一人回しとオンライン対戦の両方で使う。

import { useMemo } from 'react';
import {
  DEFAULT_STACK,
  PHASE_LABEL,
  getCard,
  triggerTimes,
  usesEffectPile,
  usesPreview,
  usesSpecials,
  type Choice,
  type ChoiceOption,
  type GameDef,
  type ManualTodo,
} from '../../engine';
import { ArtSvg } from './art';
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

export function Pile({
  label,
  count,
  flat,
  kind,
}: {
  label: string;
  count: number;
  flat?: boolean;
  kind?: 'effect' | 'special';
}) {
  return (
    <div className={`pile${flat ? ' is-flat' : ''}${kind ? ` is-${kind}` : ''}${count === 0 ? ' is-empty' : ''}`}>
      <span className="pile-stack" aria-hidden="true" />
      <span className="pile-text">
        {label}
        <b>{count}</b>
      </span>
    </div>
  );
}

interface PilesProps {
  def: GameDef;
  deck: number;
  discard: number;
  /** 効果の山を使うゲームのときだけ渡す。 */
  effect?: { deck: number; discard: number } | null;
  /** 特殊カードの山の残り枚数。特殊カードを使うゲームのときだけ渡す。 */
  special?: number;
}

/** 卓の右上に並ぶ山。効果の山を使うゲームでは、選ぶ山・効果の山・その捨て札を並べる。 */
export function Piles({ def, deck, discard, effect, special }: PilesProps) {
  const specialPile =
    usesSpecials(def) && special !== undefined ? <Pile label="特殊カードの山" count={special} kind="special" /> : null;
  if (usesEffectPile(def) && effect) {
    return (
      <div className="piles">
        <Pile label="選ぶ山" count={deck} />
        <Pile label="効果の山" count={effect.deck} kind="effect" />
        <Pile label="効果の捨て札" count={effect.discard} kind="effect" flat />
        {specialPile}
      </div>
    );
  }
  return (
    <div className="piles">
      <Pile label="山札" count={deck} />
      <Pile label="捨て札" count={discard} flat />
      {specialPile}
    </div>
  );
}

interface EffectRowProps {
  def: GameDef;
  /** 効果の山からめくられて、いま表になっているカード。 */
  cards: readonly string[];
  /** 拡張枠に置かれたカード。1枚目が拡張枠1つ目。 */
  extra?: readonly string[];
  /** 見ている人が選んだカード。効果が出たカードに印を付けるのに使う。いなければ省く。 */
  tableau?: readonly { cardId: string }[];
  /** 見ている人の拡張枠の数。 */
  slots?: number;
  /** 見ている人の呼び方（「あなた」「プレイヤー1」など）。 */
  who?: string;
}

/**
 * 効果の山からこのラウンドに出たカード。同じカードはまとめて、見ている人に効果が出た回数を添える。
 * 拡張枠に置かれたカードは、別の段に1枚ずつ並べる（拡張枠を持つ人だけが効果を得られる）。
 */
export function EffectRow({ def, cards, extra = [], tableau, slots = 0, who = 'あなた' }: EffectRowProps) {
  const { groups, extras } = useMemo(() => {
    const trigger = def.phases.find((p) => p.type === 'trigger');
    const stack = (trigger?.type === 'trigger' ? trigger.stack : undefined) ?? DEFAULT_STACK;
    const ownedOf = (cardId: string) => (tableau ? tableau.filter((c) => c.cardId === cardId).length : 0);
    const order: string[] = [];
    const revealed = new Map<string, number>();
    for (const id of cards) {
      if (!revealed.has(id)) order.push(id);
      revealed.set(id, (revealed.get(id) ?? 0) + 1);
    }
    const groups = order.map((cardId) => {
      const card = getCard(def, cardId);
      const count = revealed.get(cardId)!;
      const owned = ownedOf(cardId);
      const hasEffect = card.effects.some((e) => e.when === 'onReveal');
      let times = 0;
      if (hasEffect) for (let k = 1; k <= count; k++) times += triggerTimes(stack, owned, k);
      return { card, count, owned, times };
    });
    // 拡張枠のカードは、ふつうの枠のあとに出たものとして数える（エンジンと同じ数え方）
    const seen = new Map(revealed);
    const extras = extra.map((cardId, j) => {
      const card = getCard(def, cardId);
      const k = (seen.get(cardId) ?? 0) + 1;
      seen.set(cardId, k);
      const owned = ownedOf(cardId);
      const open = slots > j;
      const hasEffect = card.effects.some((e) => e.when === 'onReveal');
      const times = open && hasEffect ? triggerTimes(stack, owned, k) : 0;
      return { card, owned, open, times };
    });
    return { groups, extras };
  }, [def, cards, extra, tableau, slots]);

  if (!usesEffectPile(def)) return null;
  return (
    <section className="effect-row" aria-label="効果の山から出たカード">
      <h3 className="effect-row-title">
        効果の山から出たカード
        <span className="effect-row-count">{cards.length + extra.length}枚</span>
      </h3>
      {groups.length === 0 ? (
        <p className="effect-row-empty">まだ出ていません。場に出たカードが、あとで効果の山に加わります。</p>
      ) : (
        <ul className="effect-cards">
          {groups.map(({ card, count, owned, times }) => (
            <li key={card.id} className={times > 0 ? 'is-hit' : owned > 0 ? 'is-owned' : undefined}>
              <GameCard
                def={def}
                card={card}
                size="sm"
                badge={count > 1 ? <span className="times">×{count}</span> : undefined}
              />
              {tableau &&
                (times > 0 ? (
                  <span className="effect-hit">
                    {who}に効果{times > 1 ? ` ×${times}` : ''}
                  </span>
                ) : (
                  <span className="effect-miss">{owned > 0 ? '効果なし' : '選んでいない'}</span>
                ))}
            </li>
          ))}
        </ul>
      )}
      {extras.length > 0 && (
        <div className="effect-extra">
          <h4 className="effect-extra-title">拡張枠（拡張枠を持っている人だけ）</h4>
          <ul className="effect-cards">
            {extras.map(({ card, owned, open, times }, j) => (
              <li key={j} className={times > 0 ? 'is-hit' : owned > 0 && open ? 'is-owned' : undefined}>
                <GameCard def={def} card={card} size="sm" badge={<span className="times">枠{j + 1}</span>} />
                {tableau &&
                  (times > 0 ? (
                    <span className="effect-hit">
                      {who}に効果{times > 1 ? ` ×${times}` : ''}
                    </span>
                  ) : (
                    <span className="effect-miss">
                      {!open ? `拡張枠が${j + 1}つ要る` : owned > 0 ? '効果なし' : '選んでいない'}
                    </span>
                  ))}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

interface SpecialMatProps {
  def: GameDef;
  name: string;
  seat: number;
  specials: readonly { cardId: string; acquiredRound: number }[];
  slots: number;
  newestRound: number;
}

/** 持っている特殊カードと、効果の山の拡張枠の数。特殊カードを使うゲームだけで出す。 */
export function SpecialMat({ def, name, seat, specials, slots, newestRound }: SpecialMatProps) {
  if (!usesSpecials(def)) return null;
  const groups = new Map<string, { count: number; isNew: boolean }>();
  for (const inst of specials) {
    const g = groups.get(inst.cardId) ?? { count: 0, isNew: false };
    g.count++;
    if (inst.acquiredRound === newestRound) g.isNew = true;
    groups.set(inst.cardId, g);
  }
  return (
    <section className={`mat special-mat p-${playerColor(seat)}`} aria-label={`${name}が持っている特殊カード`}>
      <h2 className="mat-title">
        {name}が持っている特殊カード
        <span className="mat-count">{specials.length}枚</span>
        {slots > 0 && <span className="mat-count">拡張枠 {slots}</span>}
      </h2>
      {groups.size === 0 ? (
        <p className="mat-empty">まだありません。特殊カードを選ぶと、ここに並びます。</p>
      ) : (
        <div className="mat-cards">
          {[...groups.entries()].map(([cardId, { count, isNew }]) => (
            <GameCard
              key={cardId}
              def={def}
              card={getCard(def, cardId)}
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

interface UpcomingRowProps {
  def: GameDef;
  /** 次のラウンドに場に出るカード。 */
  cards: readonly string[];
  round: number;
}

/**
 * 次のラウンドに出るカード（先に見せておく設定のゲームだけ）。
 * 場のうしろに並べる。いまは選べないので、場のカードより小さく、控えめに見せる。
 */
export function UpcomingRow({ def, cards, round }: UpcomingRowProps) {
  if (!usesPreview(def)) return null;
  const pile = usesEffectPile(def) ? '選ぶ山' : '山札';
  const none =
    def.end.rounds !== undefined && round >= def.end.rounds
      ? 'このラウンドが最後なので、次に出るカードはありません。'
      : def.deck.whenEmpty === 'end'
        ? `${pile}がなくなりました。このラウンドでゲームが終わります。`
        : `${pile}に、次に出せるカードがありません。`;
  return (
    <section className="upcoming-row" aria-label="次のラウンドに出るカード">
      <h3 className="upcoming-title">
        次のラウンドに出るカード
        <span className="upcoming-note">いまは選べません</span>
      </h3>
      {cards.length === 0 ? (
        <p className="effect-row-empty">{none}</p>
      ) : (
        <ul className="upcoming-cards">
          {cards.map((cardId, i) => (
            <li key={`${round}-${i}`}>
              <GameCard def={def} card={getCard(def, cardId)} size="sm" />
            </li>
          ))}
        </ul>
      )}
    </section>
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
  const special = option.choice.type === 'special';
  const cls = ['field-slot', `p-${playerColor(seat)}`];
  if (special) cls.push('is-special');
  if (selected) cls.push('is-selected');
  if (!option.legal) cls.push('is-locked');
  return (
    <button
      type="button"
      className={cls.join(' ')}
      style={{ animationDelay: `${order * 90}ms` }}
      aria-pressed={selected}
      aria-label={special ? `特殊カード「${card.name}」` : undefined}
      disabled={!option.legal}
      onClick={() => onChoose(option.choice)}
    >
      {special && <span className="special-tag">特殊カード</span>}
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
  // 効果の山を使うゲームでは、カードそのものは山へ行き、手元に残るのは「選んだ」という記録
  const title = usesEffectPile(def) ? `${name}が選んだカード` : `${name}の場`;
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
    <section className={`mat p-${playerColor(seat)}`} role="tabpanel" aria-label={title}>
      <h2 className="mat-title">
        {title}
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

interface HandPanelProps {
  def: GameDef;
  name: string;
  seat: number;
  counters: Record<string, number>;
  /** いま出ている、手で処理する効果。 */
  todo: readonly ManualTodo[];
  onAdjust: (counter: string, delta: number) => void;
}

/**
 * 文章で書いた効果のあるゲームで出す。いま出ている効果と、自分の数値を動かすボタン。
 * サイトは文章の中身を数えないので、効果が出た本人がここで数値を動かす。
 */
export function HandPanel({ def, name, seat, counters, todo, onAdjust }: HandPanelProps) {
  return (
    <section className={`mat hand p-${playerColor(seat)}`} aria-label={`${name}が手で処理する効果`}>
      <h2 className="mat-title">
        <ArtSvg id="hand" /> 手で処理する効果
        <span className="mat-count">{name}</span>
      </h2>
      {todo.length === 0 ? (
        <p className="mat-empty">いま出ている効果はありません。</p>
      ) : (
        <ul className="hand-todo">
          {todo.map((t) => (
            <li key={`${t.cardId}/${t.text}`}>
              <b>
                「{[...def.cards, ...(def.specials ?? [])].find((c) => c.id === t.cardId)?.name ?? t.cardId}」
                {t.times > 1 && <span className="hand-times">×{t.times}</span>}
              </b>
              <span>{t.text}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="hand-counters">
        {def.counters.map((c) => {
          const value = counters[c.id] ?? 0;
          return (
            <div className="hand-counter" key={c.id}>
              <span className="hand-name">
                <CounterIcon def={def} counter={c.id} size={20} />
                {c.name}
              </span>
              <button type="button" className="hand-btn" aria-label={`${c.name}を1減らす`} disabled={value <= 0} onClick={() => onAdjust(c.id, -1)}>
                −
              </button>
              <output className="hand-value" aria-label={`${c.name}の数`}>
                {value}
              </output>
              <button type="button" className="hand-btn" aria-label={`${c.name}を1増やす`} onClick={() => onAdjust(c.id, 1)}>
                ＋
              </button>
            </div>
          );
        })}
      </div>
      <p className="hand-help">文章のとおりに、自分の数値を「＋」「−」で動かしてください（サイトは文章の中身を数えません）。</p>
    </section>
  );
}
