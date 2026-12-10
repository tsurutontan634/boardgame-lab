// 部屋の設定（締め切り方、見える範囲、途中参加）を選ぶ部品と、その説明文。

import { DEFAULT_SETTINGS, TIME_LIMITS, VISIBILITIES, parseSettings, type RoomSettings, type Visibility } from '../../online/protocol';

export function timeLabel(seconds: number): string {
  if (seconds === 0) return '時間制限なし';
  return seconds < 120 ? `${seconds}秒` : `${seconds / 60}分`;
}

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  all: 'ぜんぶ見える',
  scores: '得点だけ見える',
  hidden: '最後まで見えない',
};

const VISIBILITY_HINT: Record<Visibility, string> = {
  all: 'ほかの人の得点・持ち物・取ったカードを、いつでも見られます。人数が多いときは、上位の人と自分の順位を表示します。',
  scores: '順位表（得点）は見えますが、ほかの人が取ったカードは見えません。',
  hidden: 'ゲーム中は自分の分だけが見えます。終わったときに、結果をまとめて発表します。',
};

const SLOT = 'boardgame-lab:room-settings:v1';

/** 前に部屋を作ったときの設定。なければ既定の設定。 */
export function savedSettings(): RoomSettings {
  try {
    return parseSettings(JSON.parse(window.localStorage.getItem(SLOT) ?? 'null')) ?? DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function rememberSettings(settings: RoomSettings): void {
  try {
    window.localStorage.setItem(SLOT, JSON.stringify(settings));
  } catch {
    // 覚えられなくても困らない
  }
}

interface FieldsProps {
  value: RoomSettings;
  onChange: (next: RoomSettings) => void;
  disabled?: boolean;
}

export function SettingsFields({ value, onChange, disabled }: FieldsProps) {
  return (
    <div className="room-settings">
      <div className="ed-field">
        <label className="ed-label" htmlFor="room-time">
          1回の選択にかける時間
        </label>
        <select
          id="room-time"
          value={value.timeLimit}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, timeLimit: Number(e.target.value) })}
        >
          {TIME_LIMITS.map((s) => (
            <option key={s} value={s}>
              {s === 0 ? '時間制限なし（進行役が締め切る）' : `${timeLabel(s)}たったら自動で締め切る`}
            </option>
          ))}
        </select>
        <span className="ed-hint">
          全員が選び終えると、すぐ次へ進みます。進行役はいつでも締め切れます。締め切られた人は、そのラウンドはパスになります。
        </span>
      </div>

      <fieldset className="room-choice" disabled={disabled}>
        <legend className="ed-label">ゲーム中に見える範囲</legend>
        {VISIBILITIES.map((v) => (
          <label key={v} className={`room-option${value.visibility === v ? ' is-on' : ''}`}>
            <input
              type="radio"
              name="room-visibility"
              checked={value.visibility === v}
              onChange={() => onChange({ ...value, visibility: v })}
            />
            <span>
              <b>{VISIBILITY_LABEL[v]}</b>
              <span className="ed-hint">{VISIBILITY_HINT[v]}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="ed-field">
        <label className="check">
          <input
            type="checkbox"
            checked={value.lateJoin}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, lateJoin: e.target.checked })}
          />
          途中から来た人も、次のラウンドから参加できる
        </label>
        <span className="ed-hint">オフにすると、ゲームが始まってから来た人は見学になり、次のゲームから参加します。</span>
      </div>
    </div>
  );
}

/** 設定を短い言葉で並べる。進行役でない人に見せる。 */
export function SettingsSummary({ settings }: { settings: RoomSettings }) {
  return (
    <dl className="room-summary">
      <div>
        <dt>締め切り</dt>
        <dd>{settings.timeLimit === 0 ? '進行役が締め切る' : `${timeLabel(settings.timeLimit)}で自動`}</dd>
      </div>
      <div>
        <dt>見える範囲</dt>
        <dd>{VISIBILITY_LABEL[settings.visibility]}</dd>
      </div>
      <div>
        <dt>途中参加</dt>
        <dd>{settings.lateJoin ? '次のラウンドから' : '次のゲームから'}</dd>
      </div>
    </dl>
  );
}
