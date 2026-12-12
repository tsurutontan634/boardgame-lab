// 紙とペンで遊ぶときに、各自が書き込むシート。ゲーム定義から自動で作る。
// 画面では紙の見た目で確かめ、「印刷する」でそのまま紙に出す。
//
// 大きさは2つ：小さめ（A4に2人ぶん。まん中で切る）と、大きめ（A4に1人ぶん）。

import { useEffect, useMemo, useRef, useState } from "react";
import {
  SHEET_SMALL_ROUNDS,
  buildSheet,
  type GameDef,
  type Sheet,
} from "../../engine";
import { routeToHash } from "../route";
import { CardArt } from "../table/GameCard";

type Size = "small" | "large";

export function SheetPage({ def }: { def: GameDef }) {
  const sheet = useMemo(() => buildSheet(def), [def]);
  const [size, setSize] = useState<Size>("small");
  const [withRules, setWithRules] = useState(true);

  // 小さめのシートに収まらないゲーム（カードの種類が多いなど）は、印刷する前に知らせる
  const pairRef = useRef<HTMLElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    if (size !== "small") {
      setOverflow(false);
      return;
    }
    const halves =
      pairRef.current?.querySelectorAll<HTMLElement>(".sheet-half");
    setOverflow(
      [...(halves ?? [])].some((el) => el.scrollHeight > el.clientHeight + 1),
    );
  }, [size, sheet]);

  return (
    <div className="stack-lg sheet-page">
      <section className="stack no-print">
        <a
          className="back"
          href={routeToHash({ screen: "game", gameId: def.id })}
        >
          ← {def.name}
        </a>
        <h1>書き込みシート</h1>
        <p className="lead">
          紙とペンで遊ぶときに、1人1枚ずつ配るシートです。カードや数値を変えると、シートも一緒に変わります。
        </p>
        <div className="sheet-tools">
          <button
            type="button"
            className="button is-primary"
            onClick={() => window.print()}
          >
            印刷する
          </button>
          <div
            className="sheet-size"
            role="radiogroup"
            aria-label="シートの大きさ"
          >
            <label className="check">
              <input
                type="radio"
                name="sheet-size"
                checked={size === "small"}
                onChange={() => setSize("small")}
              />
              小さめ（A4に2人ぶん）
            </label>
            <label className="check">
              <input
                type="radio"
                name="sheet-size"
                checked={size === "large"}
                onChange={() => setSize("large")}
              />
              大きめ（A4に1人ぶん）
            </label>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={withRules}
              onChange={(e) => setWithRules(e.target.checked)}
            />
            {size === "small" ? "ルールを別の1枚に付ける" : "ルールも載せる"}
          </label>
        </div>
        <p className="small muted">
          {size === "small"
            ? "A4・縦向きで印刷して、まん中の点線で切ります。2人ぶんで1枚なので、人数の半分の枚数を印刷してください。"
            : "A4・縦向きで印刷します。必要な人数ぶんを印刷してください。"}
        </p>
        {overflow && (
          <p className="sheet-warning" role="alert">
            このゲームは内容が多く、小さめのシートには収まりません。「大きめ（A4に1人ぶん）」を選んでください。
          </p>
        )}
      </section>

      <div className="sheet-scroll">
        {size === "small" ? (
          <>
            <article
              className="sheet is-pair"
              ref={pairRef}
              aria-label={`${sheet.title}の書き込みシート（2人ぶん）`}
            >
              <div className="sheet-half">
                <SheetBody
                  sheet={sheet}
                  rounds={Math.min(sheet.rounds, SHEET_SMALL_ROUNDS)}
                />
              </div>
              <div className="sheet-half" aria-hidden="true">
                <SheetBody
                  sheet={sheet}
                  rounds={Math.min(sheet.rounds, SHEET_SMALL_ROUNDS)}
                />
              </div>
            </article>
            {withRules && (
              <article
                className="sheet is-rules-page"
                aria-label={`${sheet.title}のルール`}
              >
                <header className="sheet-head">
                  <h2 className="sheet-title">{sheet.title}</h2>
                  <span className="sheet-name">ルール（みんなで見る用）</span>
                </header>
                <SheetRules sheet={sheet} />
              </article>
            )}
          </>
        ) : (
          <article
            className="sheet"
            aria-label={`${sheet.title}の書き込みシート`}
          >
            <SheetBody sheet={sheet} rounds={sheet.rounds} />
            {withRules && (
              <section className="sheet-block sheet-rules">
                <h3 className="sheet-h">ルール</h3>
                <SheetRules sheet={sheet} />
              </section>
            )}
          </article>
        )}
      </div>
    </div>
  );
}

/** シート1人ぶんの中身：名前、カードの印、ラウンドの記録、終わり方、最後の得点。 */
function SheetBody({ sheet, rounds }: { sheet: Sheet; rounds: number }) {
  const rows = Array.from({ length: rounds }, (_, i) => i + 1);
  // 記録欄より長く続くかもしれないときだけ、続きの書き方を添える
  const open =
    sheet.roundsOpen || (sheet.longest !== null && sheet.longest > rounds);
  return (
    <>
      <header className="sheet-head">
        <h2 className="sheet-title">{sheet.title}</h2>
        <span className="sheet-name">
          なまえ
          <span className="sheet-line" />
        </span>
      </header>

      {sheet.tracks.length > 0 && <SheetTracks sheet={sheet} />}

      <div className="sheet-cols">
        <section className="sheet-block">
          <h3 className="sheet-h">カード（選ぶたびに、印を1つぬる）</h3>
          <table className="sheet-table sheet-cards">
            <thead>
              <tr>
                <th scope="col">カード</th>
                <th scope="col">効果</th>
                <th scope="col">印</th>
              </tr>
            </thead>
            <tbody>
              {sheet.cards.map(({ card, marks, cost, effects }) => (
                <tr key={card.id}>
                  <th scope="row">
                    <span className="sheet-card">
                      <span className="sheet-art" aria-hidden="true">
                        <CardArt card={card} />
                      </span>
                      <span>
                        {card.name}
                        {cost && (
                          <span className="sheet-cost">コスト {cost}</span>
                        )}
                      </span>
                    </span>
                  </th>
                  <td>
                    {effects.length === 0 && (
                      <span className="sheet-when">効果なし</span>
                    )}
                    {effects.map((e, i) => (
                      <span className="sheet-effect" key={i}>
                        <span className="sheet-when">{e.when}</span>
                        {e.text}
                      </span>
                    ))}
                  </td>
                  <td>
                    <span
                      className="sheet-marks"
                      aria-label={`印の欄 ${marks}個`}
                    >
                      {Array.from({ length: marks }, (_, i) => (
                        <span className="sheet-box" key={i} />
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sheet-small">
            印1つが、カード1枚ぶん。効果やルールにある「自分の場のカード」は、印を付けたカードのこと。
          </p>
          {sheet.specials && <SheetSpecials sheet={sheet} />}
        </section>

        <section className="sheet-block">
          <h3 className="sheet-h">
            {sheet.counters.length > 0
              ? "ラウンドの記録（終わったときの数を書く）"
              : "ラウンドの記録（選んだカードを書く）"}
          </h3>
          <table className="sheet-table sheet-rounds">
            <thead>
              <tr>
                <th scope="col" className="is-narrow">
                  回
                </th>
                <th scope="col">{sheet.pickLabel}</th>
                {sheet.counters.map((c) => (
                  <th scope="col" key={c.id} className="is-num">
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="is-start">
                <th scope="row" className="is-narrow">
                  始
                </th>
                <td>―</td>
                {sheet.counters.map((c) => (
                  <td key={c.id} className="is-num">
                    {c.initial}
                  </td>
                ))}
              </tr>
              {rows.map((n) => (
                <tr key={n}>
                  <th scope="row" className="is-narrow">
                    {n}
                  </th>
                  <td />
                  {sheet.counters.map((c) => (
                    <td key={c.id} className="is-num" />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {open && (
            <p className="sheet-small">
              ラウンドが足りなくなったら、裏に続けて書く。
            </p>
          )}
          {sheet.endFlags.length > 0 && (
            <div className="sheet-flags">
              <span className="sheet-flags-h">
                {sheet.endFlags.length > 1
                  ? "ゲームが終わるとき（どれか1つ）"
                  : "ゲームが終わるとき"}
              </span>
              <ul>
                {sheet.endFlags.map((flag, i) => (
                  <li key={i}>{flag}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="sheet-final">
            <span>最後の{sheet.scoreName}</span>
            <span className="sheet-final-box" />
          </div>
          {sheet.sums.map(({ counter, parts }) => (
            <p className="sheet-small" key={counter.id}>
              {counter.name}は、{parts.join("・")}のマスの印の数を足したもの。
            </p>
          ))}
        </section>
      </div>
    </>
  );
}

/**
 * 上限ぶんのマス。増えるたびに左から1つずつぬる。5つごとに区切る。
 * シートの横幅いっぱいに、2列に分けて並べる。
 */
function SheetTracks({ sheet }: { sheet: Sheet }) {
  const half = Math.ceil(sheet.tracks.length / 2);
  const columns = [
    sheet.tracks.slice(0, half),
    sheet.tracks.slice(half),
  ].filter((c) => c.length > 0);
  return (
    <div className="sheet-tracks">
      <h3 className="sheet-h">点（増えるたびに、左から1つぬる）</h3>
      <div className="sheet-track-cols">
        {columns.map((column, ci) => (
          <table className="sheet-table" key={ci}>
            <tbody>
              {column.map(({ counter, boxes }) => (
                <tr key={counter.id}>
                  <th scope="row" className="sheet-track-name">
                    {counter.name}
                  </th>
                  <td>
                    <span
                      className="sheet-track"
                      aria-label={`${counter.name}のマス ${boxes}個`}
                    >
                      {Array.from({ length: Math.ceil(boxes / 5) }, (_, g) => (
                        <span className="sheet-track-group" key={g}>
                          {Array.from(
                            { length: Math.min(5, boxes - g * 5) },
                            (_, i) => (
                              <span className="sheet-box" key={i} />
                            ),
                          )}
                        </span>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
      <p className="sheet-small">マスが全部ぬれたら、それ以上は増えない。</p>
    </div>
  );
}

/**
 * 特殊カードの欄。種類が少なければ1種類ずつ並べて、選んだらチェックする。
 * 種類が多いゲームでは、選んだ特殊カードの名前を書きこむ空欄にする。
 * 1回きりの効果を使い終えたら「済」にチェックする。
 */
function SheetSpecials({ sheet }: { sheet: Sheet }) {
  const specials = sheet.specials!;
  return (
    <div className="sheet-specials">
      <h3 className="sheet-h">
        特殊カード（選んだらチェック）
        {sheet.slots && (
          <span className="sheet-slots">
            拡張枠
            <span className="sheet-marks" aria-label="拡張枠の数を書く欄">
              {Array.from({ length: 3 }, (_, i) => (
                <span className="sheet-box" key={i} />
              ))}
            </span>
          </span>
        )}
      </h3>
      {specials.mode === "list" ? (
        <table className="sheet-table sheet-cards">
          <tbody>
            {specials.cards.map(({ card, marks, cost, effects }) => (
              <tr key={card.id}>
                <th scope="row">
                  <span className="sheet-card">
                    <span className="sheet-art" aria-hidden="true">
                      <CardArt card={card} />
                    </span>
                    <span>
                      {card.name}
                      {cost && (
                        <span className="sheet-cost">コスト {cost}</span>
                      )}
                    </span>
                  </span>
                </th>
                <td>
                  {effects.map((e, i) => (
                    <span className="sheet-effect" key={i}>
                      <span className="sheet-when">{e.when}</span>
                      {e.text}
                    </span>
                  ))}
                </td>
                <td>
                  <span
                    className="sheet-marks"
                    aria-label={`チェックの欄 ${marks}個`}
                  >
                    {Array.from({ length: marks }, (_, i) => (
                      <span className="sheet-box" key={i} />
                    ))}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <table className="sheet-table sheet-special-blank">
          <thead>
            <tr>
              <th scope="col">選んだ特殊カードの名前</th>
              <th scope="col" className="is-narrow">
                済
              </th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: specials.rows }, (_, i) => (
              <tr key={i}>
                <td />
                <td className="is-narrow">
                  <span className="sheet-box" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="sheet-small">
        1回きりの効果は、使い終えたら名前に線を引く。
      </p>
    </div>
  );
}

function SheetRules({ sheet }: { sheet: Sheet }) {
  return (
    <div className="sheet-rule-cols">
      {sheet.rules.map((section) => (
        <div className="sheet-rule" key={section.heading}>
          <h4>{section.heading}</h4>
          {section.numbered ? (
            <ol>
              {section.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ol>
          ) : (
            <ul>
              {section.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
