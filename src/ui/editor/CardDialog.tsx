import { useEffect, useRef, useState } from 'react';
import {
  LIMITS,
  TIMINGS,
  describeEffect,
  tagList,
  timingLabel,
  type Action,
  type Amount,
  type CardDef,
  type CardEffect,
  type GameDef,
} from '../../engine';
import { GameCard } from '../table/GameCard';
import { ColorPicker, CounterSelect, EMOJI_CHOICES, Field, Stepper } from './fields';

interface Props {
  def: GameDef;
  card: CardDef;
  /** 特殊カードを編集しているか。言い方と、選べる「いつ」が変わる。 */
  special?: boolean;
  /** カードの種類が上限に達していると複製できない。 */
  canDuplicate: boolean;
  onChange: (card: CardDef) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
}

/** カード1枚を編集するダイアログ。左で入力し、右に仕上がりを出す。変更はすぐ反映される。 */
export function CardDialog({ def, card, special = false, canDuplicate, onChange, onDuplicate, onDelete, onClose }: Props) {
  const what = special ? '特殊カード' : 'カード';
  const pile = special ? '特殊カードの山' : '山札';
  const ref = useRef<HTMLDialogElement>(null);
  // 入力欄の中から外へドラッグして離しただけでは閉じないよう、押し始めた場所も見る
  const pressedOutside = useRef(false);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const set = (patch: Partial<CardDef>) => onChange({ ...card, ...patch });
  const firstCounter = def.counters[0]?.id ?? '';
  const tags = tagList(def);

  const setEffect = (index: number, effect: CardEffect) =>
    set({ effects: card.effects.map((e, i) => (i === index ? effect : e)) });

  return (
    <dialog
      ref={ref}
      className="card-dialog"
      aria-label={`${what}「${card.name}」を編集`}
      onClose={onClose}
      onMouseDown={(e) => {
        pressedOutside.current = e.target === ref.current;
      }}
      onClick={(e) => {
        // 外側の暗いところを押したら閉じる
        if (e.target === ref.current && pressedOutside.current) ref.current?.close();
      }}
    >
      <div className="card-dialog-inner">
        <header className="card-dialog-head">
          <h2>{what}を編集</h2>
          <button type="button" className="button is-primary" onClick={() => ref.current?.close()}>
            できた
          </button>
        </header>

        <div className="card-dialog-body">
          <div className="card-dialog-preview" aria-hidden="true">
            <GameCard def={def} card={card} footer={`${pile}に${card.copies}枚`} />
          </div>

          <div className="card-dialog-form">
            <div className="ed-row">
              <Field label="名前">
                <input
                  type="text"
                  value={card.name}
                  maxLength={LIMITS.nameLength}
                  onChange={(e) => set({ name: e.target.value })}
                />
              </Field>
              <Field label={`${pile}に入る枚数`}>
                <Stepper label="枚数" value={card.copies} max={LIMITS.copies} onChange={(copies) => set({ copies })} />
              </Field>
            </div>

            <div className="ed-row">
              <Field label="種類" hint="「建物」「人物」など。効果で「建物1枚ごとに」のように数えられます。">
                <input
                  type="text"
                  list="card-tags"
                  value={card.tags?.[0] ?? ''}
                  maxLength={12}
                  placeholder="なし"
                  onChange={(e) => {
                    const tag = e.target.value.trim();
                    const { tags: _old, ...rest } = card;
                    onChange(tag ? { ...rest, tags: [tag] } : rest);
                  }}
                />
                <datalist id="card-tags">
                  {tags.map((tag) => (
                    <option key={tag} value={tag} />
                  ))}
                </datalist>
              </Field>
              <Field label="色">
                <ColorPicker value={card.color ?? 'gray'} onChange={(color) => set({ color })} />
              </Field>
            </div>

            <ArtField card={card} onChange={onChange} />

            <Field label="コスト" hint="このカードを選ぶときに払うもの。">
              <div className="sentence">
                <CounterSelect
                  def={def}
                  label="コストに使う数値"
                  none="無料"
                  value={card.cost && card.cost.amount > 0 ? card.cost.counter : ''}
                  onChange={(counter) => {
                    const { cost: _old, ...rest } = card;
                    onChange(counter ? { ...rest, cost: { counter, amount: Math.max(1, card.cost?.amount ?? 1) } } : rest);
                  }}
                />
                {card.cost && card.cost.amount > 0 && (
                  <>
                    <span>を</span>
                    <Stepper
                      label="コストの量"
                      value={card.cost.amount}
                      min={1}
                      max={LIMITS.amount}
                      onChange={(amount) => set({ cost: { counter: card.cost!.counter, amount } })}
                    />
                    <span>払う</span>
                  </>
                )}
              </div>
            </Field>

            <div className="ed-field">
              <span className="ed-label">効果</span>
              {card.effects.length === 0 && <p className="ed-hint">まだ効果がありません。下のボタンで足せます。</p>}
              <ol className="effect-list">
                {card.effects.map((effect, i) => (
                  <li key={i}>
                    <EffectEditor
                      def={def}
                      effect={effect}
                      tags={tags}
                      special={special}
                      onChange={(next) => setEffect(i, next)}
                      onRemove={() => set({ effects: card.effects.filter((_, j) => j !== i) })}
                    />
                  </li>
                ))}
              </ol>
              {card.effects.length < LIMITS.effects && (
                <button
                  type="button"
                  className="button is-small"
                  disabled={!firstCounter}
                  onClick={() =>
                    set({
                      effects: [
                        ...card.effects,
                        {
                          when: 'onAcquire',
                          action: { type: 'gain', counter: firstCounter, amount: { type: 'fixed', value: 1 } },
                        },
                      ],
                    })
                  }
                >
                  ＋ 効果を足す
                </button>
              )}
            </div>

            <div className="card-dialog-foot">
              <button type="button" className="button is-small" disabled={!canDuplicate} onClick={onDuplicate}>
                この{what}を複製
              </button>
              <button type="button" className="button is-small is-danger" onClick={onDelete}>
                この{what}を削除
              </button>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}

// ---------------------------------------------------------------------------
// 絵
// ---------------------------------------------------------------------------

/** 選んだ画像を、カードの絵に合う小さな正方形に縮める。 */
async function fileToArt(file: File, size = 256): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画像を扱えませんでした');
  ctx.fillStyle = '#fffcf3';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  const webp = canvas.toDataURL('image/webp', 0.85);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85);
}

function ArtField({ card, onChange }: { card: CardDef; onChange: (card: CardDef) => void }) {
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const image = await fileToArt(file);
      setError(null);
      onChange({ ...card, image });
    } catch {
      setError('この画像は読み込めませんでした。別の画像で試してください。');
    }
  };

  return (
    <Field label="絵" hint="絵文字を選ぶか、自分の画像を使えます。画像は正方形に切り抜いて小さくします。">
      <div className="emoji-grid" role="radiogroup" aria-label="絵文字">
        {EMOJI_CHOICES.map((emoji) => (
          <button
            key={emoji}
            type="button"
            role="radio"
            aria-checked={!card.image && card.icon === emoji}
            className={!card.image && card.icon === emoji ? 'emoji is-on' : 'emoji'}
            onClick={() => {
              const { image: _old, ...rest } = card;
              onChange({ ...rest, icon: emoji });
            }}
          >
            {emoji}
          </button>
        ))}
      </div>
      <div className="sentence">
        <label className="inline-label">
          ほかの絵文字
          <input
            type="text"
            className="emoji-input"
            value={card.icon ?? ''}
            maxLength={8}
            onChange={(e) => onChange({ ...card, icon: e.target.value })}
          />
        </label>
        <button type="button" className="button is-small" onClick={() => fileRef.current?.click()}>
          画像を選ぶ
        </button>
        {card.image && (
          <button
            type="button"
            className="button is-small"
            onClick={() => {
              const { image: _old, ...rest } = card;
              onChange(rest);
            }}
          >
            画像を外す
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void pickFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      {error && <span className="ed-error">{error}</span>}
    </Field>
  );
}

// ---------------------------------------------------------------------------
// 効果：「いつ」「何を」「どれだけ」の3つの枠を埋める
// ---------------------------------------------------------------------------

interface EffectEditorProps {
  def: GameDef;
  effect: CardEffect;
  tags: string[];
  /** 特殊カードの効果なら true。特殊カードは効果の山に入らないので「効果の山から出たとき」は出さない。 */
  special?: boolean;
  onChange: (effect: CardEffect) => void;
  onRemove: () => void;
}

function EffectEditor({ def, effect, tags, special = false, onChange, onRemove }: EffectEditorProps) {
  const timings = special ? TIMINGS.filter((t) => t !== 'onReveal' || effect.when === 'onReveal') : TIMINGS;
  const first = def.counters[0]?.id ?? '';
  const second = def.counters[1]?.id ?? first;
  const { action } = effect;
  const setAction = (next: Action) => onChange({ ...effect, action: next });

  const changeKind = (kind: Action['type']) => {
    if (kind === action.type) return;
    setAction(
      kind === 'gain'
        ? { type: 'gain', counter: first, amount: { type: 'fixed', value: 1 } }
        : kind === 'convert'
          ? { type: 'convert', from: first, fromAmount: 1, to: second, toAmount: 1 }
          : kind === 'slot'
            ? { type: 'slot' }
            : kind === 'extraPick'
              ? { type: 'extraPick' }
              : { type: 'manual', text: '' },
    );
  };

  return (
    <div className={`effect-block ew-${effect.when}`}>
      <button type="button" className="icon-button effect-remove" aria-label="この効果を消す" title="この効果を消す" onClick={onRemove}>
        ✕
      </button>
      <div className="sentence effect-head">
        <label className="slot">
          <span className="slot-name">いつ</span>
          <select value={effect.when} onChange={(e) => onChange({ ...effect, when: e.target.value as CardEffect['when'] })}>
            {timings.map((timing) => (
              <option key={timing} value={timing}>
                {timingLabel(timing)}
              </option>
            ))}
          </select>
        </label>
        <label className="slot">
          <span className="slot-name">何を</span>
          <select value={action.type} onChange={(e) => changeKind(e.target.value as Action['type'])}>
            <option value="gain">数値を増やす・減らす</option>
            <option value="convert">数値を払って、別の数値を得る</option>
            <option value="manual">文章で書く（各自が手で処理する）</option>
            <option value="slot">効果の山の拡張枠を1つ増やす</option>
            <option value="extraPick">次のラウンドに、もう1枚選べる</option>
          </select>
        </label>
      </div>

      {action.type === 'slot' ? (
        <p className="option-help">
          効果の山をめくるたびに、拡張枠の数だけ余分にめくって別の枠に置きます。別の枠のカードの効果を得るのは、拡張枠を持っていて、
          かつそのカードを選んでいた人だけです。「いつ」は「選んだとき」にしてください。
        </p>
      ) : action.type === 'extraPick' ? (
        <p className="option-help">
          次のラウンドに、全員の選択を公開したあとで、同じ場から別のカードをもう1枚選べます（そのラウンドに選んだカードは選べません）。
          「いつ」は「選んだとき」にしてください。
        </p>
      ) : action.type === 'manual' ? (
        <div className="manual-editor">
          <label className="slot is-wide">
            <span className="slot-name">効果の文章</span>
            <input
              type="text"
              value={action.text}
              maxLength={LIMITS.manualText}
              placeholder="例：となりの人とじゃんけんをして、勝ったら得点+2"
              onChange={(e) => setAction({ type: 'manual', text: e.target.value })}
            />
          </label>
          <p className="option-help">
            サイトはこの文章を見せるだけです。効果が出た人が、自分の数値を「＋」「−」で動かします（紙なら自分で書く）。
            ボットのテストでは、何も起きない効果として扱います。
          </p>
        </div>
      ) : action.type === 'gain' ? (
        <GainEditor def={def} action={action} tags={tags} onChange={setAction} />
      ) : (
        <div className="sentence">
          <CounterSelect def={def} label="払う数値" value={action.from} onChange={(from) => setAction({ ...action, from })} />
          <span>を</span>
          <Stepper
            label="払う量"
            value={action.fromAmount}
            min={1}
            max={LIMITS.amount}
            onChange={(fromAmount) => setAction({ ...action, fromAmount })}
          />
          <span>払って、</span>
          <CounterSelect def={def} label="得る数値" value={action.to} onChange={(to) => setAction({ ...action, to })} />
          <span>を</span>
          <Stepper
            label="得る量"
            value={action.toAmount}
            min={1}
            max={LIMITS.amount}
            onChange={(toAmount) => setAction({ ...action, toAmount })}
          />
          <span>得る</span>
        </div>
      )}

      <p className="effect-text">{describeEffect(def, effect)}</p>
    </div>
  );
}

interface GainEditorProps {
  def: GameDef;
  action: Extract<Action, { type: 'gain' }>;
  tags: string[];
  onChange: (action: Action) => void;
}

function GainEditor({ def, action, tags, onChange }: GainEditorProps) {
  const { amount } = action;
  const first = def.counters[0]?.id ?? '';
  const setAmount = (next: Amount) => onChange({ ...action, amount: next });

  const changeAmountKind = (kind: Amount['type']) => {
    if (kind === amount.type) return;
    const value = amount.value;
    if (kind === 'fixed') setAmount({ type: 'fixed', value });
    if (kind === 'perOwnCard') setAmount({ type: 'perOwnCard', value });
    if (kind === 'perCounter') setAmount({ type: 'perCounter', counter: first, per: 3, value });
  };

  const valueStepper = (
    <Stepper
      label="増やす量（マイナスなら減らす）"
      value={amount.value}
      min={-LIMITS.amount}
      max={LIMITS.amount}
      onChange={(value) => setAmount({ ...amount, value })}
    />
  );

  return (
    <>
      <div className="sentence">
        <CounterSelect
          def={def}
          label="増やす数値"
          value={action.counter}
          onChange={(counter) => onChange({ ...action, counter })}
        />
        <span>を</span>
        <label className="slot">
          <span className="slot-name">どれだけ</span>
          <select value={amount.type} onChange={(e) => changeAmountKind(e.target.value as Amount['type'])}>
            <option value="fixed">決まった数だけ</option>
            <option value="perOwnCard">自分の場のカード1枚ごとに</option>
            <option value="perCounter">数値がたまるごとに</option>
          </select>
        </label>
      </div>
      <div className="sentence">
        {amount.type === 'fixed' && (
          <>
            {valueStepper}
            <span>増やす（マイナスなら減らす）</span>
          </>
        )}
        {amount.type === 'perOwnCard' && (
          <>
            <select
              aria-label="数えるカード"
              value={amount.tag ?? ''}
              onChange={(e) => {
                const tag = e.target.value;
                setAmount(tag ? { type: 'perOwnCard', tag, value: amount.value } : { type: 'perOwnCard', value: amount.value });
              }}
            >
              <option value="">すべてのカード</option>
              {amount.tag && !tags.includes(amount.tag) && <option value={amount.tag}>「{amount.tag}」のカード</option>}
              {tags.map((tag) => (
                <option key={tag} value={tag}>
                  「{tag}」のカード
                </option>
              ))}
            </select>
            <span>1枚ごとに</span>
            {valueStepper}
          </>
        )}
        {amount.type === 'perCounter' && (
          <>
            <CounterSelect
              def={def}
              label="たまる数値"
              value={amount.counter}
              onChange={(counter) => setAmount({ ...amount, counter })}
            />
            <span>が</span>
            <Stepper
              label="いくつたまるごとか"
              value={amount.per}
              min={1}
              max={LIMITS.amount}
              onChange={(per) => setAmount({ ...amount, per })}
            />
            <span>たまるごとに</span>
            {valueStepper}
          </>
        )}
      </div>
    </>
  );
}
