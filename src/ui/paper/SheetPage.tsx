// 紙とペンで遊ぶときに、各自が書き込むシート。ゲーム定義から自動で作る。
// 画面ではA4の見た目で確かめ、「印刷する」でそのまま紙に出す。

import { useMemo, useState } from 'react';
import { buildSheet, type GameDef } from '../../engine';
import { routeToHash } from '../route';
import { CardArt } from '../table/GameCard';

export function SheetPage({ def }: { def: GameDef }) {
  const sheet = useMemo(() => buildSheet(def), [def]);
  const [withRules, setWithRules] = useState(true);
  const rows = Array.from({ length: sheet.rounds }, (_, i) => i + 1);

  return (
    <div className="stack-lg sheet-page">
      <section className="stack no-print">
        <a className="back" href={routeToHash({ screen: 'game', gameId: def.id })}>
          ← {def.name}
        </a>
        <h1>書き込みシート</h1>
        <p className="lead">
          紙とペンで遊ぶときに、1人1枚ずつ配るシートです。カードや数値を変えると、シートも一緒に変わります。
        </p>
        <div className="sheet-tools">
          <button type="button" className="button is-primary" onClick={() => window.print()}>
            印刷する
          </button>
          <label className="check">
            <input type="checkbox" checked={withRules} onChange={(e) => setWithRules(e.target.checked)} />
            ルールも載せる
          </label>
          <span className="small muted">A4・縦向きで印刷します。必要な人数ぶんを印刷してください。</span>
        </div>
      </section>

      <div className="sheet-scroll">
        <article className="sheet" aria-label={`${sheet.title}の書き込みシート`}>
          <header className="sheet-head">
            <h2 className="sheet-title">{sheet.title}</h2>
            <span className="sheet-name">
              なまえ
              <span className="sheet-line" />
            </span>
          </header>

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
                            {cost && <span className="sheet-cost">コスト {cost}</span>}
                          </span>
                        </span>
                      </th>
                      <td>
                        {effects.length === 0 && <span className="sheet-when">効果なし</span>}
                        {effects.map((e, i) => (
                          <span className="sheet-effect" key={i}>
                            <span className="sheet-when">{e.when}</span>
                            {e.text}
                          </span>
                        ))}
                      </td>
                      <td>
                        <span className="sheet-marks" aria-label={`印の欄 ${marks}個`}>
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
            </section>

            <section className="sheet-block">
              <h3 className="sheet-h">ラウンドの記録（終わったときの数を書く）</h3>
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
              {sheet.roundsOpen && <p className="sheet-small">ラウンドが足りなくなったら、裏に続けて書く。</p>}
              <div className="sheet-final">
                <span>最後の{sheet.scoreName}</span>
                <span className="sheet-final-box" />
              </div>
            </section>
          </div>

          {withRules && (
            <section className="sheet-block sheet-rules">
              <h3 className="sheet-h">ルール</h3>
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
            </section>
          )}
        </article>
      </div>
    </div>
  );
}
