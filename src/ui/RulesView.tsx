import { useMemo } from 'react';
import { describeRules, type GameDef } from '../engine';

/** ゲーム定義から自動で作ったルールの文面。 */
export function RulesView({ def }: { def: GameDef }) {
  const rules = useMemo(() => describeRules(def), [def]);
  return (
    <div className="rules">
      {rules.map((section) => (
        <div className="rule-section" key={section.heading}>
          <h3>{section.heading}</h3>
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
