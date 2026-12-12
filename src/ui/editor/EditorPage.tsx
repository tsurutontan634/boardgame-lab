import { useMemo, useRef, useState } from 'react';
import {
  DEFAULT_STACK,
  LIMITS,
  PHASE_LABEL,
  STACK_LABEL,
  STACK_RULES,
  VISIBILITIES,
  VISIBILITY_HINT,
  VISIBILITY_LABEL,
  addSpecial,
  allCardIds,
  counterUses,
  describeEndFlags,
  describePhase,
  describeStack,
  freshId,
  newCard,
  newCounter,
  newSpecial,
  usesEffectPile,
  validateDef,
  type CardDef,
  type CounterDef,
  type EndGoal,
  type GameDef,
  type Issue,
  type PhaseDef,
} from '../../engine';
import { RulesView } from '../RulesView';
import { navigate, newSeed, routeToHash } from '../route';
import { GameCard } from '../table/GameCard';
import { saveGame, useSaveError } from '../useLibrary';
import { CardDialog } from './CardDialog';
import { CounterSelect, Field, Stepper, TokenPicker } from './fields';

/** 一人回しを始めるときの人数。全員分を一人で操作するので、少なめにする。 */
function soloPlayers(def: GameDef): number {
  const min = Math.max(1, def.players.min);
  const max = Math.max(min, Math.min(8, def.players.max ?? 8));
  return Math.min(Math.max(3, min), max);
}

/** 指摘が定義のどこの話かから、画面のどの区切りへ案内するかを決める。 */
function issueTarget(where: string): { section: string; cardId?: string } {
  const [head, rest] = where.split('.');
  switch (head) {
    case 'name':
    case 'players':
      return { section: 'ed-basic' };
    case 'counters':
      return { section: 'ed-counters' };
    case 'cards':
      return { section: 'ed-cards', cardId: rest };
    case 'specials':
      return { section: 'ed-specials', cardId: rest };
    case 'phases':
      return { section: 'ed-flow' };
    default:
      return { section: 'ed-end' };
  }
}

function scrollToSection(id: string): void {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(id)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
}

/**
 * 変更を保存しつつ、ひとつ前の状態を覚えておく。
 * 同じ入力欄に続けて文字を打っているあいだは、打ち始める前の状態だけを覚える
 * （1文字ごとに「元に戻す」が1回分ずつ増えないように）。
 */
function useEditing(def: GameDef) {
  const past = useRef<GameDef[]>([]);
  const lastAt = useRef(0);
  const lastField = useRef<Element | null>(null);
  const [steps, setSteps] = useState(0);

  const update = (next: GameDef) => {
    const now = Date.now();
    const active = document.activeElement;
    const typing =
      (active instanceof HTMLInputElement && active.type === 'text') || active instanceof HTMLTextAreaElement;
    const continued = typing && active === lastField.current && now - lastAt.current < 1500;
    if (!continued) {
      past.current.push(def);
      if (past.current.length > 60) past.current.shift();
      setSteps(past.current.length);
    }
    lastAt.current = now;
    lastField.current = typing ? active : null;
    saveGame(next);
  };

  const undo = () => {
    const previous = past.current.pop();
    if (!previous) return;
    setSteps(past.current.length);
    lastField.current = null;
    saveGame(previous);
  };

  return { update, undo, canUndo: steps > 0 };
}

export function EditorPage({ def }: { def: GameDef }) {
  const { update, undo, canUndo } = useEditing(def);
  const saveError = useSaveError();
  const issues = useMemo(() => validateDef(def), [def]);
  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warning');
  const [editing, setEditing] = useState<string | null>(null);
  const specials = def.specials ?? [];
  const editingSpecial = specials.find((c) => c.id === editing);
  const editingCard = def.cards.find((c) => c.id === editing) ?? editingSpecial;

  const openIssue = (issue: Issue) => {
    const target = issueTarget(issue.where);
    scrollToSection(target.section);
    if (target.cardId && allCardIds(def).includes(target.cardId)) setEditing(target.cardId);
  };

  /** 編集しているカードが入っている並び（ふつうのカードか、特殊カードか）を書き換える。 */
  const withList = (special: boolean, change: (list: CardDef[]) => CardDef[]): GameDef =>
    special ? { ...def, specials: change(specials) } : { ...def, cards: change(def.cards) };

  const setCard = (card: CardDef) =>
    update(withList(specials.some((c) => c.id === card.id), (list) => list.map((c) => (c.id === card.id ? card : c))));
  const addCard = () => {
    const card = newCard(def);
    update({ ...def, cards: [...def.cards, card] });
    setEditing(card.id);
  };
  const addSpecialCard = () => {
    const card = newSpecial(def);
    update(addSpecial(def, card));
    setEditing(card.id);
  };
  const duplicateCard = (card: CardDef) => {
    const special = specials.some((c) => c.id === card.id);
    const copy: CardDef = {
      ...structuredClone(card),
      id: freshId(special ? 's' : 'c', allCardIds(def)),
      name: `${card.name}のコピー`.slice(0, LIMITS.nameLength),
    };
    update(
      withList(special, (list) => {
        const at = list.findIndex((c) => c.id === card.id);
        return [...list.slice(0, at + 1), copy, ...list.slice(at + 1)];
      }),
    );
    setEditing(copy.id);
  };
  const deleteCard = (card: CardDef) => {
    setEditing(null);
    const special = specials.some((c) => c.id === card.id);
    const next = withList(special, (list) => list.filter((c) => c.id !== card.id));
    if (special && next.specials?.length === 0) delete next.specials;
    update(next);
  };

  const totalCards = def.cards.reduce((sum, c) => sum + Math.max(0, c.copies), 0);
  const totalSpecials = specials.reduce((sum, c) => sum + Math.max(0, c.copies), 0);
  const canAddCard = def.cards.length < LIMITS.cardKinds;
  const canAddSpecial = specials.length < LIMITS.specialKinds;
  const blockedNote = errors.length > 0 ? 'エラーを直すと試せます。' : null;

  const play = () => navigate({ screen: 'play', gameId: def.id, players: soloPlayers(def), seed: newSeed() });

  return (
    <div className="editor">
      <header className="ed-head">
        <a className="back" href={routeToHash({ screen: 'game', gameId: def.id })}>
          ← ゲームのページ
        </a>
        <div className="ed-title">
          <div className="stack-sm">
            <span className="ed-kicker">編集中</span>
            <h1>{def.name.trim() || '名前のないゲーム'}</h1>
          </div>
          <button type="button" className="button is-small" disabled={!canUndo} onClick={undo}>
            ↶ 元に戻す
          </button>
        </div>
      </header>

      <div className="ed-cols">
        <div className="ed-main">
          <BasicSection def={def} update={update} />
          <CountersSection def={def} update={update} />

          <section className="ed-section" id="ed-cards">
            <SectionHead
              step={3}
              title="カード"
              note={`共通の山札に入るカード。いま${def.cards.length}種類・合計${totalCards}枚です。カードを押すと中身を変えられます。`}
            />
            <div className="card-grid">
              {def.cards.map((card) => (
                <div className="card-tile" key={card.id}>
                  <GameCard def={def} card={card} footer={`山札に${card.copies}枚`} />
                  <button
                    type="button"
                    className="card-tile-hit"
                    aria-label={`カード「${card.name}」を編集`}
                    onClick={() => setEditing(card.id)}
                  />
                </div>
              ))}
              {canAddCard && (
                <button type="button" className="card-add" onClick={addCard}>
                  <span className="card-add-plus" aria-hidden="true">
                    ＋
                  </span>
                  カードを足す
                </button>
              )}
            </div>
          </section>

          <section className="ed-section" id="ed-specials">
            <SectionHead
              step={3}
              title="特殊カード（なくてもよい）"
              note={
                specials.length === 0
                  ? '選ぶ山とは別の「特殊カードの山」に入るカード。毎ラウンド1枚が表になり、場のカードの代わりに選べます。選んだ人だけが持ち、効果を得ます。足すと、1ラウンドの流れに「特殊カードを表にする」も足します。'
                  : `特殊カードの山に入るカード。いま${specials.length}種類・合計${totalSpecials}枚です。表になった特殊カードは、ラウンドの終わりにゲームから除きます。`
              }
            />
            <div className="card-grid">
              {specials.map((card) => (
                <div className="card-tile" key={card.id}>
                  <GameCard def={def} card={card} footer={`特殊カードの山に${card.copies}枚`} />
                  <button
                    type="button"
                    className="card-tile-hit"
                    aria-label={`特殊カード「${card.name}」を編集`}
                    onClick={() => setEditing(card.id)}
                  />
                </div>
              ))}
              {canAddSpecial && (
                <button type="button" className="card-add" onClick={addSpecialCard}>
                  <span className="card-add-plus" aria-hidden="true">
                    ＋
                  </span>
                  特殊カードを足す
                </button>
              )}
            </div>
          </section>

          <FlowSection def={def} update={update} />
          <EndSection def={def} update={update} />

          <details className="ed-rules">
            <summary>できあがったルールの文面を見る</summary>
            <p className="small muted">上で決めた内容から自動で作っています。直したいときは、上の項目を変えてください。</p>
            <RulesView def={def} />
          </details>
        </div>

        <aside className="ed-side">
          <section className="panel" id="ed-checks">
            <div className="stack-sm">
              <h2>チェック</h2>
              <p className="small muted">変えるたびに、ルールの穴や食い違いを調べます。</p>
            </div>
            {issues.length === 0 ? (
              <p className="check-ok">指摘はありません。このまま遊べます。</p>
            ) : (
              <ul className="ed-issues">
                {[...errors, ...warnings].map((issue, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className={issue.level === 'error' ? 'ed-issue is-error' : 'ed-issue'}
                      onClick={() => openIssue(issue)}
                    >
                      <span className="issue-level">{issue.level === 'error' ? 'エラー' : '注意'}</span>
                      <span>{issue.message}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <h2>試す</h2>
            <div className="ed-try">
              <button type="button" className="button is-primary" disabled={errors.length > 0} onClick={play}>
                一人回しで試す
              </button>
              <button
                type="button"
                className="button"
                disabled={errors.length > 0}
                onClick={() => navigate({ screen: 'test', gameId: def.id })}
              >
                ボットにテストしてもらう
              </button>
            </div>
            {blockedNote && <p className="small issue-text is-error">{blockedNote}</p>}
          </section>

          {saveError ? (
            <p className="ed-save is-error" role="alert">
              {saveError}
            </p>
          ) : (
            <p className="ed-save">変更は自動で、このブラウザの中に保存されます。</p>
          )}
        </aside>
      </div>

      <div className="ed-dock">
        <button type="button" className="ed-dock-status" onClick={() => scrollToSection('ed-checks')}>
          {errors.length > 0 ? (
            <span className="dock-chip is-error">エラー {errors.length}</span>
          ) : warnings.length > 0 ? (
            <span className="dock-chip is-warn">注意 {warnings.length}</span>
          ) : (
            <span className="dock-chip is-ok">指摘なし</span>
          )}
          <span className="dock-link">チェックを見る</span>
        </button>
        <button type="button" className="button is-primary" disabled={errors.length > 0} onClick={play}>
          一人回しで試す
        </button>
      </div>

      {editingCard && (
        <CardDialog
          def={def}
          card={editingCard}
          special={editingSpecial !== undefined}
          canDuplicate={editingSpecial ? canAddSpecial : canAddCard}
          onChange={setCard}
          onDuplicate={() => duplicateCard(editingCard)}
          onDelete={() => deleteCard(editingCard)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 区切りの見出し
// ---------------------------------------------------------------------------

function SectionHead({ step, title, note }: { step: number; title: string; note: string }) {
  return (
    <div className="ed-section-head">
      <span className="ed-step" aria-hidden="true">
        {step}
      </span>
      <div className="stack-sm">
        <h2>{title}</h2>
        <p className="small muted">{note}</p>
      </div>
    </div>
  );
}

interface SectionProps {
  def: GameDef;
  update: (next: GameDef) => void;
}

// ---------------------------------------------------------------------------
// 1. 基本
// ---------------------------------------------------------------------------

function BasicSection({ def, update }: SectionProps) {
  const { min, max } = def.players;
  return (
    <section className="ed-section" id="ed-basic">
      <SectionHead step={1} title="ゲームの基本" note="名前と、何人で遊ぶゲームかを決めます。" />
      <Field label="名前">
        <input
          type="text"
          value={def.name}
          maxLength={LIMITS.nameLength}
          onChange={(e) => update({ ...def, name: e.target.value })}
        />
      </Field>
      <Field label="ひとことで言うと" hint="一覧に出る短い説明です。">
        <textarea
          rows={3}
          value={def.summary}
          maxLength={LIMITS.summaryLength}
          onChange={(e) => update({ ...def, summary: e.target.value })}
        />
      </Field>
      <Field label="人数">
        <div className="sentence">
          <Stepper
            label="最少人数"
            value={min}
            min={1}
            max={LIMITS.players}
            onChange={(next) => update({ ...def, players: { min: next, max: max === null ? null : Math.max(max, next) } })}
          />
          <span>人から</span>
          {max !== null && (
            <>
              <Stepper
                label="最多人数"
                value={max}
                min={min}
                max={LIMITS.players}
                onChange={(next) => update({ ...def, players: { min, max: next } })}
              />
              <span>人まで</span>
            </>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={max === null}
              onChange={(e) => update({ ...def, players: { min, max: e.target.checked ? null : Math.max(min, 6) } })}
            />
            何人でも（上限なし）
          </label>
        </div>
      </Field>
      <Field
        label="みんなで遊ぶとき、ほかの人の様子をどこまで見せるか"
        hint="部屋を作るときに、ここで選んだものが最初から選ばれています。部屋ごとに変えることもできます。一人回しとボットのテストには関係しません。"
      >
        <div className="ed-options" role="radiogroup" aria-label="ほかの人の様子をどこまで見せるか">
          {VISIBILITIES.map((v) => (
            <label className="check is-top" key={v}>
              <input
                type="radio"
                name="game-visibility"
                checked={(def.visibility ?? 'all') === v}
                onChange={() => update({ ...def, visibility: v })}
              />
              <span>
                <b>{VISIBILITY_LABEL[v]}</b>
                <span className="option-help">{VISIBILITY_HINT[v]}</span>
              </span>
            </label>
          ))}
        </div>
      </Field>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 2. 数値
// ---------------------------------------------------------------------------

/** 「合計の数値にする」：ほかの数値のどれを足すかを選ぶ。1つも選ばなければ、ふつうの数値。 */
function SumPicker({ def, counter, onChange }: { def: GameDef; counter: CounterDef; onChange: (c: CounterDef) => void }) {
  // 合計に入っている数値は、合計の数値にはできない（入れ子にしない）
  const partOfSum = def.counters.some((c) => c.sumOf?.includes(counter.id));
  const others = def.counters.filter((c) => c.id !== counter.id && !c.sumOf);
  if (partOfSum || others.length < 2) return null;
  const chosen = new Set(counter.sumOf ?? []);
  const toggle = (id: string) => {
    const next = others.map((c) => c.id).filter((x) => (x === id ? !chosen.has(x) : chosen.has(x)));
    const { sumOf: _old, max: _max, ...rest } = counter;
    onChange(next.length > 0 ? { ...rest, initial: 0, sumOf: next } : rest);
  };
  return (
    <details className="counter-sum" open={chosen.size > 0}>
      <summary>合計の数値にする</summary>
      <p className="option-help">選んだ数値の合計になります。カードの効果では動かず、選んだ数値が動いたぶんだけ動きます。</p>
      <div className="ed-options">
        {others.map((c) => (
          <label className="check" key={c.id}>
            <input type="checkbox" checked={chosen.has(c.id)} onChange={() => toggle(c.id)} />
            {c.name}
          </label>
        ))}
      </div>
    </details>
  );
}

function CountersSection({ def, update }: SectionProps) {
  const [blocked, setBlocked] = useState<string | null>(null);

  const setCounter = (counter: CounterDef) =>
    update({ ...def, counters: def.counters.map((c) => (c.id === counter.id ? counter : c)) });

  const remove = (counter: CounterDef) => {
    if (def.counters.length <= 1) {
      setBlocked('数値は1つ以上必要です。');
      return;
    }
    const uses = counterUses(def, counter.id);
    if (uses.length > 0) {
      const shown = uses.slice(0, 4).join('、');
      const more = uses.length > 4 ? ` ほか${uses.length - 4}か所` : '';
      setBlocked(`「${counter.name}」は ${shown}${more} で使われているので、消せません。先にそちらを別の数値に変えてください。`);
      return;
    }
    setBlocked(null);
    update({ ...def, counters: def.counters.filter((c) => c.id !== counter.id) });
  };

  return (
    <section className="ed-section" id="ed-counters">
      <SectionHead
        step={2}
        title="数値"
        note="プレイヤーがそれぞれ持つ数です。コイン、得点、体力など。カードのコストや効果、勝敗に使います。"
      />
      <ul className="counter-rows">
        {def.counters.map((counter) => (
          <li className="counter-row" key={counter.id}>
            <TokenPicker value={counter.token ?? 'cube'} onChange={(token) => setCounter({ ...counter, token })} />
            <label className="counter-name">
              <span className="ed-label">名前</span>
              <input
                type="text"
                value={counter.name}
                maxLength={12}
                onChange={(e) => setCounter({ ...counter, name: e.target.value })}
              />
            </label>
            {counter.sumOf ? (
              <div className="counter-initial">
                <span className="ed-label">合計の数値</span>
                <span className="option-help">
                  {counter.sumOf.map((id) => def.counters.find((c) => c.id === id)?.name ?? id).join('＋')}
                </span>
              </div>
            ) : (
              <>
                <div className="counter-initial">
                  <span className="ed-label">最初に持つ数</span>
                  <Stepper
                    label={`${counter.name}を最初に持つ数`}
                    value={counter.initial}
                    max={LIMITS.amount}
                    onChange={(initial) => setCounter({ ...counter, initial })}
                  />
                </div>
                <div className="counter-initial">
                  <span className="ed-label">上限（0はなし）</span>
                  <Stepper
                    label={`${counter.name}の上限`}
                    value={counter.max ?? 0}
                    max={LIMITS.amount}
                    onChange={(max) => {
                      const { max: _old, ...rest } = counter;
                      setCounter(max > 0 ? { ...rest, max } : rest);
                    }}
                  />
                </div>
              </>
            )}
            <SumPicker def={def} counter={counter} onChange={setCounter} />
            <button
              type="button"
              className="icon-button"
              aria-label={`数値「${counter.name}」を消す`}
              title="この数値を消す"
              onClick={() => remove(counter)}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      {blocked && (
        <p className="ed-error" role="alert">
          {blocked}
        </p>
      )}
      {def.counters.length < LIMITS.counters && (
        <button
          type="button"
          className="button is-small ed-add"
          onClick={() => {
            setBlocked(null);
            update({ ...def, counters: [...def.counters, newCounter(def)] });
          }}
        >
          ＋ 数値を足す
        </button>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// 4. 1ラウンドの流れ
// ---------------------------------------------------------------------------

const PHASE_HELP: Record<PhaseDef['type'], string> = {
  reveal: '山札からカードをめくって、全員が選べる場に並べる',
  choose: '全員が同時に、場から1枚選ぶかパスする',
  resolve: '各自が持っているカードの効果を処理する',
  trigger: '選ぶ山とは別の「効果の山」をめくる。出たカードを選んでいた人だけが効果を得る',
  clear: '場に出ているカードを片づける。効果の山を使うゲームでは、効果の山の捨て札に加わる',
  special: '特殊カードの山から1枚を表にする。全員が選ぶとき、場のカードの代わりに選べる',
};

/** 足すときの並び順と、足した直後の中身。 */
const NEW_PHASE: Record<PhaseDef['type'], PhaseDef> = {
  reveal: { type: 'reveal', count: 3 },
  choose: { type: 'choose' },
  resolve: { type: 'resolve' },
  trigger: { type: 'trigger', count: 1, grow: 1, stack: DEFAULT_STACK },
  clear: { type: 'clear' },
  special: { type: 'special' },
};

type CountPhase = Extract<PhaseDef, { type: 'reveal' | 'trigger' }>;

/** めくる枚数：最初の枚数と、ラウンドごとに増やすかどうか。 */
function CountControls({ lead, phase, onChange }: { lead: string; phase: CountPhase; onChange: (phase: CountPhase) => void }) {
  const grow = phase.grow ?? 0;
  const growing = grow > 0;
  const setGrow = (on: boolean) => {
    const { grow: _grow, max: _max, ...rest } = phase;
    onChange(on ? { ...rest, grow: 1 } : rest);
  };
  return (
    <>
      <div className="sentence">
        <span>{lead}</span>
        <Stepper
          label={growing ? '1ラウンド目にめくる枚数' : 'めくる枚数'}
          value={phase.count}
          min={1}
          max={LIMITS.reveal}
          onChange={(count) =>
            onChange({ ...phase, count, ...(phase.max !== undefined ? { max: Math.max(phase.max, count) } : {}) })
          }
        />
        <span>{growing ? '枚めくる（1ラウンド目）' : '枚めくる'}</span>
      </div>
      <label className="check">
        <input type="checkbox" checked={growing} onChange={(e) => setGrow(e.target.checked)} />
        ラウンドが進むごとに、めくる枚数を増やす
      </label>
      {growing && (
        <div className="sentence is-indented">
          <span>1ラウンドごとに</span>
          <Stepper label="1ラウンドごとに増やす枚数" value={grow} min={1} max={LIMITS.reveal} onChange={(next) => onChange({ ...phase, grow: next })} />
          <span>枚ずつ増やし、多くても</span>
          <Stepper
            label="めくる枚数の上限"
            value={phase.max ?? LIMITS.revealMax}
            min={phase.count}
            max={LIMITS.revealMax}
            onChange={(max) => onChange({ ...phase, max })}
          />
          <span>枚まで</span>
        </div>
      )}
    </>
  );
}

function FlowSection({ def, update }: SectionProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const twoPiles = usesEffectPile(def);
  const firstReveal = def.phases.findIndex((p) => p.type === 'reveal');
  const setPhase = (index: number, phase: PhaseDef) =>
    update({ ...def, phases: def.phases.map((p, i) => (i === index ? phase : p)) });

  const addPhase = (type: PhaseDef['type']) => {
    const phases = [...def.phases, NEW_PHASE[type]];
    // 効果の山を使うゲームでは、選ぶ山に切り直す捨て札がないので「そのまま続ける」にそろえる
    const deck = type === 'trigger' && def.deck.whenEmpty === 'reshuffle' ? { whenEmpty: 'continue' as const } : def.deck;
    update({ ...def, phases, deck });
  };

  const move = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= def.phases.length) return;
    const phases = [...def.phases];
    [phases[index], phases[to]] = [phases[to], phases[index]];
    update({ ...def, phases });
    // 動かしたブロックのボタンにフォーカスを付け直す（続けて押せるように）
    requestAnimationFrame(() => {
      const block = listRef.current?.children[to];
      const same = block?.querySelector<HTMLButtonElement>(`[data-move="${by}"]`);
      const other = block?.querySelector<HTMLButtonElement>(`[data-move="${-by}"]`);
      (same && !same.disabled ? same : other)?.focus();
    });
  };

  return (
    <section className="ed-section" id="ed-flow">
      <SectionHead
        step={4}
        title="1ラウンドの流れ"
        note="上から順に行います。ブロックを並べ替えると、別のゲームになります。"
      />
      <ol className="phase-blocks" ref={listRef}>
        {def.phases.map((phase, i) => (
          <li className={`phase-block ph-${phase.type}`} key={i}>
            <span className="phase-no" aria-hidden="true">
              {i + 1}
            </span>
            <div className="phase-body">
              <span className="phase-name">{PHASE_LABEL[phase.type]}</span>
              {phase.type === 'reveal' && (
                <>
                  <CountControls lead={twoPiles ? '選ぶ山から' : '山札から'} phase={phase} onChange={(next) => setPhase(i, next)} />
                  {/* 先に見せられるのは、最初の「場を公開する」だけ */}
                  {(i === firstReveal || phase.preview) && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={phase.preview === true}
                        onChange={(e) => {
                          const { preview: _old, ...rest } = phase;
                          setPhase(i, e.target.checked ? { ...rest, preview: true } : rest);
                        }}
                      />
                      次のラウンドに出るカードも、先に見せておく
                    </label>
                  )}
                </>
              )}
              {phase.type === 'trigger' && (
                <>
                  <CountControls lead="効果の山から" phase={phase} onChange={(next) => setPhase(i, next)} />
                  <div className="stack-rule" role="radiogroup" aria-label="同じカードを何度も選んだ人の効果">
                    <span className="ed-label">同じカードを何度も選んだ人は</span>
                    {STACK_RULES.map((rule) => (
                      <label className="check is-top" key={rule}>
                        <input
                          type="radio"
                          name={`stack-${i}`}
                          checked={(phase.stack ?? DEFAULT_STACK) === rule}
                          onChange={() => setPhase(i, { ...phase, stack: rule })}
                        />
                        <span>
                          <b>{STACK_LABEL[rule]}</b>
                          <span className="option-help">{describeStack(rule)}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </>
              )}
              {phase.type === 'choose' && (
                <div className="sentence">
                  <span>パスした人は</span>
                  <CounterSelect
                    def={def}
                    label="パスでもらえる数値"
                    none="何ももらえない"
                    value={phase.pass?.counter ?? ''}
                    onChange={(counter) =>
                      setPhase(
                        i,
                        counter
                          ? { type: 'choose', pass: { counter, amount: Math.max(1, phase.pass?.amount ?? 1) } }
                          : { type: 'choose' },
                      )
                    }
                  />
                  {phase.pass && (
                    <>
                      <span>を</span>
                      <Stepper
                        label="パスでもらえる量"
                        value={phase.pass.amount}
                        min={1}
                        max={LIMITS.amount}
                        onChange={(amount) => setPhase(i, { type: 'choose', pass: { counter: phase.pass!.counter, amount } })}
                      />
                      <span>もらえる</span>
                    </>
                  )}
                </div>
              )}
              <span className="phase-text">{describePhase(def, phase)}</span>
            </div>
            <div className="phase-tools">
              <button
                type="button"
                className="icon-button"
                data-move="-1"
                aria-label={`${i + 1}番目「${PHASE_LABEL[phase.type]}」を上へ`}
                title="上へ"
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                ▲
              </button>
              <button
                type="button"
                className="icon-button"
                data-move="1"
                aria-label={`${i + 1}番目「${PHASE_LABEL[phase.type]}」を下へ`}
                title="下へ"
                disabled={i === def.phases.length - 1}
                onClick={() => move(i, 1)}
              >
                ▼
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`${i + 1}番目「${PHASE_LABEL[phase.type]}」を外す`}
                title="外す"
                onClick={() => update({ ...def, phases: def.phases.filter((_, j) => j !== i) })}
              >
                ✕
              </button>
            </div>
          </li>
        ))}
      </ol>
      {def.phases.length < LIMITS.phases && (
        <div className="phase-add">
          <span className="ed-label">ブロックを足す</span>
          <div className="phase-add-list">
            {(Object.keys(NEW_PHASE) as PhaseDef['type'][]).map((type) => (
              <button
                key={type}
                type="button"
                className={`phase-add-item ph-${type}`}
                onClick={() => addPhase(type)}
              >
                <span className="phase-add-name">＋ {PHASE_LABEL[type]}</span>
                <span className="phase-add-help">{PHASE_HELP[type]}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// 5. 終わり方と勝敗
// ---------------------------------------------------------------------------

function EndSection({ def, update }: SectionProps) {
  const twoPiles = usesEffectPile(def);
  // 効果の山を使うゲームでは切り直せないので、「切り直す」は「そのまま続ける」と同じ扱い
  const whenEmpty = twoPiles && def.deck.whenEmpty === 'reshuffle' ? 'continue' : def.deck.whenEmpty;
  const { rounds } = def.end;
  const goals = def.end.goals ?? [];
  const flags = describeEndFlags(def);
  const firstCounter = def.counters[0]?.id ?? '';
  const known = (id: string) => def.counters.some((c) => c.id === id);

  const setEnd = (end: GameDef['end']) => update({ ...def, end });
  const setGoals = (next: EndGoal[]) => {
    const { goals: _old, ...rest } = def.end;
    setEnd(next.length > 0 ? { ...rest, goals: next } : rest);
  };
  const setGoal = (index: number, goal: EndGoal) => setGoals(goals.map((g, i) => (i === index ? goal : g)));
  const addGoal = () => {
    // まだ目標にしていない数値を先に選ぶ（勝ちを決める数値があれば、それから）
    const used = new Set(goals.map((g) => g.counter));
    const counter =
      known(def.victory.counter) && !used.has(def.victory.counter)
        ? def.victory.counter
        : (def.counters.find((c) => !used.has(c.id))?.id ?? firstCounter);
    setGoals([...goals, { counter, value: 20 }]);
  };

  return (
    <section className="ed-section" id="ed-end">
      <SectionHead step={5} title="終わり方と勝敗" note="いつゲームが終わり、誰が勝つかを決めます。" />

      <Field
        label="ゲームが終わるとき（終了フラグ）"
        hint="終わり方はいくつでも重ねられます。どれか1つでも当てはまった時点で、ゲームが終わります。"
      >
        <div className="end-flags" aria-label="いまの終わり方">
          {flags.length === 0 ? (
            <span className="end-flag is-none">終わり方がまだありません</span>
          ) : (
            flags.map((flag, i) => (
              <span className="end-flag" key={i}>
                <b>{i + 1}</b>
                {flag}
              </span>
            ))
          )}
        </div>
        <div className="ed-options">
          <div className="ed-option">
            <label className="check">
              <input
                type="checkbox"
                checked={rounds !== undefined}
                onChange={(e) => {
                  const { rounds: _old, ...rest } = def.end;
                  setEnd(e.target.checked ? { ...rest, rounds: 8 } : rest);
                }}
              />
              決めたラウンド数で終わる
            </label>
            {rounds !== undefined && (
              <div className="sentence is-indented">
                <Stepper
                  label="終わるラウンド数"
                  value={rounds}
                  min={1}
                  max={LIMITS.rounds}
                  onChange={(next) => setEnd({ ...def.end, rounds: next })}
                />
                <span>ラウンドを終えたら終了</span>
              </div>
            )}
          </div>
          <div className="ed-option">
            <span className="ed-label">誰かの数値が目標に届いたら終わる</span>
            {goals.length > 0 && (
              <ul className="goal-rows">
                {goals.map((goal, i) => (
                  <li className="sentence" key={i}>
                    <span>誰かの</span>
                    <CounterSelect
                      def={def}
                      label={`目標${i + 1}にする数値`}
                      value={goal.counter}
                      onChange={(counter) => setGoal(i, { ...goal, counter })}
                    />
                    <span>が</span>
                    <Stepper
                      label={`目標${i + 1}の数`}
                      value={goal.value}
                      min={1}
                      max={LIMITS.amount}
                      onChange={(value) => setGoal(i, { ...goal, value })}
                    />
                    <span>以上になったら{def.end.immediate ? '、その場で終了' : '、そのラウンドで終了'}</span>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`目標${i + 1}を外す`}
                      title="この目標を外す"
                      onClick={() => setGoals(goals.filter((_, j) => j !== i))}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {goals.length < LIMITS.goals && (
              <button type="button" className="button is-small ed-add" onClick={addGoal}>
                ＋ 目標を足す
              </button>
            )}
            {goals.length > 0 && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={def.end.immediate === true}
                  onChange={(e) => {
                    const { immediate: _old, ...rest } = def.end;
                    setEnd(e.target.checked ? { ...rest, immediate: true } : rest);
                  }}
                />
                ラウンドの終わりを待たずに、届いた時点で終わる
                <span className="ed-hint">
                  同時にめくった効果の山のカードや、全員の選択は、全部処理してから見ます。そのあとの手順は行いません。
                </span>
              </label>
            )}
          </div>
        </div>
      </Field>

      <Field
        label={twoPiles ? '選ぶ山がなくなったとき' : '山札がなくなったとき'}
        hint={twoPiles ? '効果の山は、なくなるたびに効果の山の捨て札を切り直して続けます。' : undefined}
      >
        <div className="ed-options" role="radiogroup" aria-label={twoPiles ? '選ぶ山がなくなったとき' : '山札がなくなったとき'}>
          {!twoPiles && (
            <label className="check">
              <input
                type="radio"
                name="when-empty"
                checked={whenEmpty === 'reshuffle'}
                onChange={() => update({ ...def, deck: { whenEmpty: 'reshuffle' } })}
              />
              捨て札を切り直して、新しい山札にする
            </label>
          )}
          <label className="check">
            <input
              type="radio"
              name="when-empty"
              checked={whenEmpty === 'continue'}
              onChange={() => update({ ...def, deck: { whenEmpty: 'continue' } })}
            />
            {twoPiles ? 'そのまま続ける（新しく選べるカードは出ないが、効果の山はめくり続ける）' : '切り直さずに続ける（めくれるぶんだけめくる）'}
          </label>
          <label className="check">
            <input
              type="radio"
              name="when-empty"
              checked={whenEmpty === 'end'}
              onChange={() => update({ ...def, deck: { whenEmpty: 'end' } })}
            />
            その時点でゲームを終了する（終わり方の1つになる）
          </label>
        </div>
      </Field>

      <Field label="勝敗">
        <div className="sentence">
          <CounterSelect
            def={def}
            label="勝ちを決める数値"
            value={def.victory.counter}
            onChange={(counter) => update({ ...def, victory: { ...def.victory, counter } })}
          />
          <span>が最も多い人の勝ち</span>
        </div>
        <div className="sentence">
          <span>同点のときは</span>
          <CounterSelect
            def={def}
            label="同点のときに比べる数値"
            none="比べない（同じ順位）"
            value={def.victory.tiebreak ?? ''}
            onChange={(tiebreak) => {
              const { tiebreak: _old, ...rest } = def.victory;
              update({ ...def, victory: tiebreak ? { ...rest, tiebreak } : rest });
            }}
          />
          {def.victory.tiebreak && <span>が多い人が上</span>}
        </div>
      </Field>
    </section>
  );
}
