// ゲーム定義（GameDef）と進行中の状態（GameState）の型。
//
// GameDef は「部品の組み合わせ」を表す純粋なデータで、JSON として保存できる。
// 一人回し・オンライン対戦・ボット自動プレイ・ルール矛盾チェックは、
// すべてこの同じ定義を読んで動く。

// ---------------------------------------------------------------------------
// ゲーム定義
// ---------------------------------------------------------------------------

export interface GameDef {
  /** 定義形式のバージョン。形式を変えたときに古い定義を変換するために使う。 */
  schema: 1;
  id: string;
  name: string;
  summary: string;
  players: {
    min: number;
    /** null は上限なし。 */
    max: number | null;
  };
  /** 各プレイヤーが持つ数値（コイン、得点など）。 */
  counters: CounterDef[];
  /** 共通の山札に入るカード。 */
  cards: CardDef[];
  /**
   * 特殊カード。選ぶ山とは別の「特殊カードの山」に入る。
   * 「特殊カードを表にする」フェーズで毎ラウンド1枚表になり、各自は場の1枚か特殊カードのどちらか1つを選ぶ。
   * 選んだ人だけが、その特殊カードを持ち、効果を得る。表にした特殊カードは、ラウンドの終わりにゲームから除く。
   * id は cards と重ならないようにする。
   */
  specials?: CardDef[];
  deck: {
    /**
     * 山札が足りなくなったとき：捨て札を切り直す / ゲームを終了する / 出せるぶんだけ出して続ける。
     * 「効果の山」を使うゲームでは、場のカードは効果の山へ行くので、切り直す捨て札はできない。
     */
    whenEmpty: WhenEmpty;
  };
  /** 1ラウンドの中で、上から順に行うフェーズ。順番を入れ替えると別のゲームになる。 */
  phases: PhaseDef[];
  end: EndDef;
  victory: VictoryDef;
  /**
   * みんなで遊ぶとき、ほかの人の様子をどこまで見せるか（このゲームの最初の設定）。
   * 部屋を作るときにこの値が選ばれた状態になり、部屋ごとに変えることもできる。省略すると「ぜんぶ見える」。
   * ルールの処理には影響しない。
   */
  visibility?: Visibility;
}

export type WhenEmpty = 'reshuffle' | 'end' | 'continue';

/** all: ぜんぶ見える / scores: 得点だけ見える / hidden: 最後まで見えない。 */
export type Visibility = 'all' | 'scores' | 'hidden';

/**
 * 同じカードを何度も選んでいた人に、効果の山から出たカードの効果が何回出るか。
 * single: 1枚出るごとに1回 / match: 選んだ回数まで（同じラウンドに出た枚数ぶん） / multiply: 1枚出るごとに、選んだ回数ぶん。
 */
export type StackRule = 'single' | 'match' | 'multiply';

/** 駒やカードの色。木のコマによくある色から選ぶ。 */
export type PaletteColor =
  | 'red'
  | 'blue'
  | 'green'
  | 'yellow'
  | 'purple'
  | 'orange'
  | 'pink'
  | 'gray'
  | 'cyan'
  | 'brown';

/** 数値を表すトークンの形。 */
export type TokenKind = 'coin' | 'star' | 'heart' | 'cube' | 'gem';

export interface CounterDef {
  id: string;
  name: string;
  initial: number;
  /** 画面で使うトークンの形。省略すると四角いコマ。動きには影響しない。 */
  token?: TokenKind;
  /** トークンの色。省略すると形ごとの色。動きには影響しない。 */
  color?: PaletteColor;
  /** 上限。これより大きくならない（超えたぶんは捨てる）。省略すると上限なし。 */
  max?: number;
  /**
   * この数値を、ほかの数値の合計にする（例：10色の点の合計）。
   * 自分では増減せず、ここに並べた数値が増減したぶんだけ動く。最初の数も、並べた数値の最初の数の合計になる。
   */
  sumOf?: string[];
}

export interface CardDef {
  id: string;
  name: string;
  /** 山札に入る枚数。 */
  copies: number;
  /** 選ぶときに払うコスト。省略すると無料。 */
  cost?: { counter: string; amount: number };
  tags?: string[];
  effects: CardEffect[];
  /** カードの絵として使う絵文字1つ。動きには影響しない。 */
  icon?: string;
  /**
   * カードの絵として使う画像の場所（URL）。あれば絵文字の代わりに表示する。
   * 動きには影響しない。自作のイラストや写真に差し替えるための項目。
   */
  image?: string;
  /** カードの帯の色。動きには影響しない。 */
  color?: PaletteColor;
}

/** 効果の「いつ」。 */
export type Timing =
  /** 選んだとき（その場で一度）。 */
  | 'onAcquire'
  /** 効果処理フェーズのたび。 */
  | 'everyRound'
  /** 選んだあと、最初の効果処理フェーズで1回だけ。 */
  | 'onceNext'
  /** 効果の山からこのカードが出たとき（選んでいた人だけ）。 */
  | 'onReveal'
  /**
   * 効果の山をめくるたび（持っている人に、毎ラウンド）。おもに特殊カードに、条件（if）と組み合わせて使う。
   * 効果の山からめくったカード（とその人の拡張枠のカード）を見て、条件を満たしていれば効果が出る。
   */
  | 'onTrigger'
  /** ゲーム終了時。 */
  | 'gameEnd';

export interface CardEffect {
  when: Timing;
  action: Action;
  /** 条件。満たしているときだけ効果が出る。省略すると、いつも出る。 */
  if?: Condition;
}

/**
 * 効果の条件。「場」（効果の山からめくられて表になっているカード。その人の拡張枠のカードも含む）を数えて比べる。
 * 色はカードの帯の色（CardDef.color）で数える。
 */
export interface Condition {
  measure: Measure;
  /** measure が 'color' のとき、どの色を数えるか。 */
  color?: PaletteColor;
  op: CompareOp;
  value: number;
}

/**
 * color: その色のカードの枚数 / colors: 何色あるか / singles: 1枚しかない色の数 / cards: カードの枚数。
 */
export type Measure = 'color' | 'colors' | 'singles' | 'cards';

/** eq: ちょうど / gte: 以上 / lte: 以下。 */
export type CompareOp = 'eq' | 'gte' | 'lte';

/** 効果の「何を」。 */
export type Action =
  /** カウンターを増やす（負の値なら減らす）。 */
  | { type: 'gain'; counter: string; amount: Amount }
  /** from を払って to を得る。払えないときは何も起きない。 */
  | { type: 'convert'; from: string; fromAmount: number; to: string; toAmount: number }
  /**
   * 文章で書いた効果。サイトは文章を見せるだけで、数値は各自が手で動かす。
   * 部品にない効果を、まず試すためのもの。ボットのテストでは「何も起きない効果」として扱う。
   */
  | { type: 'manual'; text: string }
  /**
   * 効果の山の「拡張枠」を1つ増やす。拡張枠1つにつき、効果の山をめくるたびに1枚余分にめくって別の枠に置く。
   * 別の枠のカードの効果を得るのは、拡張枠を持っていて、かつそのカードを選んでいた人だけ
   * （拡張枠を2つ持つ人は、別の枠の2枚目まで）。おもに特殊カードに使う。
   */
  | { type: 'slot' }
  /**
   * もう1枚選べる。全員の選択を公開したあとで、同じ場から別のカードをもう1枚選ぶ
   * （さっき選んだカードは選べない）。ふつうは次のラウンドから使える。
   * now が true なら、このあとの「全員が同時に選ぶ」で使える（選ぶ前に効果が出るときは、このラウンドに使える）。
   */
  | { type: 'extraPick'; now?: boolean }
  /** 並べた数値を、それぞれ value ずつ増やす（例：全色+1）。label は画面での呼び名（例：「全色」）。 */
  | { type: 'gainEach'; counters: string[]; value: number; label?: string }
  /**
   * 並べた数値のうち、好きなもの1つを value 増やす（例：好きな色+2）。
   * サイトでは、いちばん少ないもの（同じなら先に並べたもの、上限に届いているものは除く）に入る。紙なら本人が選ぶ。
   */
  | { type: 'gainLowest'; counters: string[]; value: number; label?: string };

/** 効果の「どれだけ」。 */
export type Amount =
  | { type: 'fixed'; value: number }
  /** 自分の場のカード1枚につき value。tag を指定すると、そのタグのカードだけ数える。 */
  | { type: 'perOwnCard'; tag?: string; value: number }
  /** 自分の counter が per たまるごとに value。 */
  | { type: 'perCounter'; counter: string; per: number; value: number };

export type PhaseDef =
  /**
   * 場に残っているカードを片づけて、共通の山札からめくる。
   * 枚数は1ラウンド目が count、そのあと1ラウンドごとに grow ずつ増える（max があればそこまで）。
   * preview が true なら、次のラウンドに出すカードも先にめくって見せておく（選べるのは次のラウンドから）。
   * 先に見せるのは、流れの中で最初の「場を公開する」だけ。
   */
  | { type: 'reveal'; count: number; grow?: number; max?: number; preview?: boolean }
  /**
   * 効果の山からめくる。めくられたカードを選んでいた人に、そのカードの「効果の山から出たとき」の効果が出る。
   * このフェーズがあるゲームでは、片づけた場のカードは捨て札ではなく、効果の山の捨て札へ行く
   * （選ばれたかどうかにかかわらず、場に出たカードがすべて効果の山に加わっていく）。
   */
  | { type: 'trigger'; count: number; grow?: number; max?: number; stack?: StackRule }
  /** 場のカードと、効果の山から出ていたカードを片づける。表になっていた特殊カードは、ゲームから除く。 */
  | { type: 'clear' }
  /**
   * 特殊カードの山から1枚を表にする（前に表になっていたものは、ゲームから除く）。
   * 表になった特殊カードは、次の「全員が同時に選ぶ」で、場のカードの代わりに選べる。
   */
  | {
      type: 'special';
      /**
       * true なら、表になったのに誰も選ばなかった特殊カードを、ゲームから除かずに特殊カードの山のいちばん下に戻す
       * （特殊カードの山がなくなりにくくなる）。
       */
      recycle?: boolean;
    }
  /** 各自の場のカードの「毎ラウンド」「次に1回だけ」の効果を処理する。 */
  | { type: 'resolve' }
  /**
   * 全員が同時に、場から1枚選ぶかパスする。
   * 同じカードを複数人が選んでもよい（各自がそのカードを自分の場に置く）。
   */
  | { type: 'choose'; pass?: { counter: string; amount: number } };

/**
 * ゲームの終わり方（終了フラグ）。どれか1つでも当てはまったら、そこで終わる。
 * 「山札がなくなったら終わる」も終わり方の1つで、そちらは deck.whenEmpty で決める。
 */
export interface EndDef {
  /** このラウンド数を終えたら終了。 */
  rounds?: number;
  /** ラウンドの終わりに、誰かがこのうちどれか1つでも満たしていたら終了。 */
  goals?: EndGoal[];
  /**
   * true なら、目標に届いた時点で（ラウンドの終わりを待たずに）終わる。
   * 見るのはフェーズを1つ終えるたび。同時にめくった効果の山のカードや、全員の選択は、全部処理してから見る。
   */
  immediate?: boolean;
}

/** 誰かの counter が value 以上になる、という目標。 */
export interface EndGoal {
  counter: string;
  value: number;
}

export interface VictoryDef {
  /** この数値が最も大きい人の勝ち。 */
  counter: string;
  /** 同点のときに比べる数値。 */
  tiebreak?: string;
}

// ---------------------------------------------------------------------------
// 進行中の状態
// ---------------------------------------------------------------------------

export interface CardInstance {
  uid: number;
  cardId: string;
  acquiredRound: number;
  /** 「次に1回だけ」の効果を処理済みか。 */
  onceDone: boolean;
}

/** take: 場の何番目を選ぶ / special: 表になっている特殊カードの何番目を選ぶ / pass: 選ばない。 */
export type Choice = { type: 'take'; fieldIndex: number } | { type: 'special'; index: number } | { type: 'pass' };

export interface PlayerState {
  id: string;
  name: string;
  counters: Record<string, number>;
  /** 自分の場（選んだカード）。 */
  tableau: CardInstance[];
  /** 持っている特殊カード。特殊カードを使わないゲームでは省く。 */
  specials?: CardInstance[];
  /** 効果の山の拡張枠の数。0 なら省く。 */
  slots?: number;
  /** このラウンドに使える「もう1枚」の数。 */
  extraPicks?: number;
  /** このラウンドにもらった「もう1枚」の数。次のラウンドから使える。 */
  extraPicksNext?: number;
  /** このラウンドの選ぶフェーズで、もう選んだもの（「もう1枚」で同じものを選ばないため）。 */
  taken?: Choice[];
  /** このラウンドの選択。全員そろうまで他の人には見せない。 */
  choice: Choice | null;
  /** 手で処理する効果のうち、前に選んでからいままでに出たもの。画面で「やること」として見せる。 */
  todo?: ManualTodo[];
}

/** 手で処理する効果が出た、という覚え書き。同じカードの同じ文章は、回数にまとめる。 */
export interface ManualTodo {
  cardId: string;
  text: string;
  times: number;
}

export interface LogEntry {
  round: number;
  /** プレイヤーに関する記録なら、その番号（0始まり）。 */
  player?: number;
  text: string;
  /** 数値を手で動かした記録。続けて動かしたときに、1行にまとめるために持つ。 */
  adjust?: { counter: string; delta: number };
}

export interface RankingEntry {
  player: number;
  rank: number;
  score: number;
  tiebreak: number | null;
}

export interface GameState {
  defId: string;
  seed: number;
  /** 乱数の内部状態。同じ seed なら同じ展開になる。 */
  rng: number;
  /** 1始まり。 */
  round: number;
  phaseIndex: number;
  /** 'choices' のあいだは全員の選択を待っている。 */
  awaiting: 'choices' | null;
  deck: string[];
  field: string[];
  /** 次のラウンドに場に出るカード（先に見せておく設定のときだけ入る）。 */
  upcoming: string[];
  /** upcoming が何ラウンド目のためのものか。まだめくっていなければ null。 */
  upcomingFor: number | null;
  discard: string[];
  /** 効果の山。使わないゲームでは空のまま。 */
  effectDeck: string[];
  /** 効果の山からめくられて、いま表になっているカード。 */
  effectField: string[];
  effectDiscard: string[];
  /** 拡張枠に置かれた、効果の山のカード。並びの1枚目が拡張枠1つ目、2枚目が2つ目。 */
  effectExtra: string[];
  /** 特殊カードの山。使わないゲームでは空のまま。表にして除いたカードは戻らない。 */
  specialDeck: string[];
  /** いま表になっている特殊カード。 */
  specialField: string[];
  /**
   * これまでに表になった、拡張枠を増やす特殊カードの数。
   * 紙で遊ぶとき（サイトが誰の持ち物も知らないとき）は、出た拡張枠は誰かが選んでいるものとして、この数だけ余分にめくる。
   */
  slotsShown: number;
  /**
   * いま表になっている特殊カードを表にしたときの nextUid。これ以降に持ち物になった特殊カードは、
   * このとき表になっていたものを選んだもの（誰も選ばなかったものを山に戻すときに使う）。
   */
  specialShownUid?: number;
  /**
   * 「もう1枚」を選んでいる最中なら、選べる人の席の番号。ふだんは省く。
   * このあいだ、ほかの人の選択は「パス」が入っていて、処理では無視する。
   */
  extraPick?: number[];
  players: PlayerState[];
  status: 'playing' | 'ended';
  /** 終わった理由（人が読む文）。 */
  endReason: string | null;
  /** 終わった理由の種類。集計に使う。 */
  endCode: EndCode | null;
  /** 誰かが目標に届いて終わったとき、どの目標か（end.goals の何番目か、0始まり）。 */
  endGoal?: number;
  ranking: RankingEntry[] | null;
  log: LogEntry[];
  nextUid: number;
  /** true のあいだは記録（log）を残さない。自動プレイで大量に回すときに使う。 */
  quiet?: boolean;
}

/**
 * ゲームが終わった理由の種類。
 * rounds: 決めたラウンド数が終わった / counter: 誰かの数値が目標に届いた /
 * deck: 山札が尽きた / limit: 終わらないので安全装置で打ち切った。
 */
export type EndCode = 'rounds' | 'counter' | 'deck' | 'limit';

// ---------------------------------------------------------------------------
// 定義チェックの結果
// ---------------------------------------------------------------------------

export interface Issue {
  level: 'error' | 'warning';
  /** 定義のどこに関する指摘か（例: cards.field）。 */
  where: string;
  message: string;
}
