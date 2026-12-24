# S4SA Field ゲームルール・ノードグラフ IR・VFX 仕様書

本ドキュメントは、**S4SA Field** のコアゲームルール、公式・自作を同一土台で実行するプラグイン式ノードグラフ IR (`EffectGraphV1`)、バランス評価エンジン（80% キャップ + 例外ロマン枠）、VFX 宣言スキーマ (`VfxPresetV1`)、および常駐 LLM エージェントのツール仕様を定義する。

関連ドキュメント:
- [アーキテクチャ & 通信・設定仕様](./01-architecture.md)
- [データ設計 & 段階的ロードマップ](./03-data-and-roadmap.md)

---

## 1. コアゲームルール（God Field オマージュ + 集団戦拡張）

### 1.1 既定パラメータ（環境変数で変更可能）

| パラメータ | 既定値 | 対応環境変数 |
|---|---|---|
| 初期 HP / 最大 HP 上限 | `40` / `99` | `GAME_DEFAULT_HP` / `GAME_MAX_HP_CAP` |
| 初期 MP / 最大 MP 上限 | `10` / `99` | `GAME_DEFAULT_MP` / `GAME_MAX_MP_CAP` |
| 初期所持金（¥） | `20` | `GAME_DEFAULT_GOLD` |
| 初期手札 / 最大手札 | `6` / `9` | `GAME_INITIAL_HAND_SIZE` / `GAME_MAX_HAND_SIZE` |
| 最大参加人数 | `8` | `GAME_MAX_PLAYERS` |
| 行動 / 防御タイムアウト | `45s` / `20s` | `GAME_TURN_TIMEOUT_SEC` / `GAME_DEFENSE_TIMEOUT_SEC` |

### 1.2 属性（7 種）と相性

- 属性一覧: `none`（無）, `fire`（火）, `water`（水）, `wood`（木）, `earth`（土）, `light`（光）, `dark`（闇）
- **基本原則**:
  - `fire > wood > earth > water > fire`（有利属性でダメージ増 / 防御時軽減）
  - `light <-> dark`（相互に高火力・対抗関係）
  - 攻撃属性に対応する防具・属性無効効果で **防御（軽減）/ 弾き（無効化）/ 反射（攻撃者へ返却）** が発生する。

### 1.3 ターン進行フェーズ

1. **`turn_start`**: 持続ステータス・毎ターン効果（`turn.start` フック）を実行。
2. **`action_select`**: 手番プレイヤーが「カード使用（武器 / 奇跡 / 雑貨）」「売買 / 両替」「祈る（ドロー）」等から選択。
3. **`target_resolve`**: 選択対象に対し `target.resolve` フックを実行し、集団戦ギミック（挑発・かばう・隠密・分散）を解決。
4. **`defense_prompt`**: ダメージや状態異常の対象プレイヤーが防具・弾き・反射を選択（タイムアウト時は無防御で進行）。
5. **`resolution`**: `damage.calculate` → `defense.resolve` → `damage.before_apply` → HP/MP/¥/状態異常適用 → `damage.after_apply` → 脱落判定（`player.defeated`）。
6. **`turn_end`**: 残ターン減少・`turn.end` フック実行・手札補充・次手番へ遷移。

**重ね出し**: 武器どうし、防具どうしは 3 枚まで重ねて一度に出せる（判定は `packages/shared/src/engine/stack.ts`）。

- 費用は合計を払う。奇跡・雑貨・例外枠・即死・割合ダメージの札は重ねられない。
- 攻撃はダメージと追加効果をすべて合わせる。違う属性が混ざると無属性になる（無属性の札は相手の属性に合わせる）。貫通するのは、全部が貫通のときだけ。
- 防御は固定の軽減を足し、割合の軽減は残りに順に掛ける。1 枚でも反射・弾きが成功すれば、その効果になる。
- 手札は祈るか引く効果でしか増えないため、重ねるほど後の手が減る。

### 1.4 状態異常 & 集団戦ギミック

| 種別 | ID 例 | 効果概要 |
|---|---|---|
| クラシック系 | `poison`（毒） | ターン終了時にスリップダメージ |
| | `cold`（風邪） | 一定確率で攻撃不発 / 行動制限 |
| | `fog`（霧） | 攻撃の命中低下・回避発生 |
| | `flash`（閃光） | 手番時の対象指定がランダム化 |
| | `hell_disease`（地獄病） | 回復効果がダメージへ反転 / 悪化 |
| **集団戦ギミック** | **`taunt_redirect`（挑発 / かばう）** | 持続ターン中、他者へ向かう単体攻撃の対象を付与者へ強制リダイレクト |
| | **`stealth_untargetable`（隠密）** | 持続ターン中、単体攻撃の対象候補から自身を除外（全体攻撃は影響を受ける場合あり） |
| | **`damage_split`（ダメージ分散）** | 受けるダメージを味方 / 生存プレイヤー全員へ分配 |

> 公式カード・公式状態異常も、ユーザーがエディタで組む自作カードも **100% 同じ `EffectGraphV1` プラグイン基盤** 上で動作する。

### 1.5 ゲームモード

- **練習（CPU 対戦限定）**: ゲスト / Authentik 両対応。山札は他のモードと同じ公式カード。
- **オンライン（合言葉ルームのみ）**: 1v1 / 多人数バトルロイヤル / チーム戦。ルールセットで `allowExceptionCards` 等を切替可能。
- **トーナメント（+ ランキング）**: Authentik ユーザー限定。ブラケット自動進行とランキング永続化。

---

## 2. プラグイン式ノードグラフ IR (`EffectGraphV1`) 仕様

### 2.1 実行モデル（`eval` 禁止・純粋関数インタプリタ）

任意 JavaScript 文字列や `eval` は一切使用しない。ビジュアルエディタで配線されたノードグラフを `EffectGraphV1` JSON として PostgreSQL (`jsonb`) に保存し、純粋関数インタプリタで実行する。

```ts
export function step(
  state: MatchState,
  command: PlayerCommand,
  registry: EffectRegistry,
): { nextState: MatchState; events: BattleEvent[] }
```

**安全性・決定論ガードレール**
- **シード付き PRNG**（例: `mulberry32`）を `MatchState` に保持し、乱数結果を含め完全再現可能にする。
- **DAG 検証**: ノードグラフは非巡回有向グラフ（DAG）に限定し、保存時に閉路を拒否する。
- **実行上限**: 1 アクションあたりの最大ノード評価数を `GAME_ENGINE_MAX_STEPS`（既定 `64`）、イベント連鎖深度を `GAME_ENGINE_MAX_CHAIN_DEPTH`（既定 `8`）に制限し、反射×反射などの無限ループを遮断する。
- **後方互換性**: グラフに `irVersion: 1` を必須付与し、将来のエンジン拡張時はマイグレーション / バージョン別評価器で既存 DB データを壊さずに動かす。

- **手札の並び**: 攻める札・守る札・その他の順で固定し、使えない札は薄くするだけで動かさない。狭い画面でも横に送らず全部見せる。
- **結果の順送り表示**: 各 `BattleEvent` は、その直後の全員の公開状態（`players`: HP・MP・所持金・手札枚数・状態異常。手札の中身は含まない）を持つ。画面はこれを使い、「カードを出す → 防ぐ → 当たる → HP が減る」を 1 つずつ見せる。見せる時間は `apps/web/src/battle/playback.ts` にまとめてあり、一度の再生は最長 7 秒に収める。
- **効果音**: 音声ファイルは使わず、ブラウザ内で合成する。どの出来事でどの音を鳴らすかと、音の組み立ては `apps/web/src/sound/score.ts` にまとめてある。音量は「ふつう・小さめ・なし」から選べ、端末ごとに記憶する。
- **対戦画面に出す情報**: 常に見せるのは、全員の HP と状態異常、自分の MP・所持金、いま起きている出来事 1 つ、その場面で押すボタン 1 つ、手札だけにする。手札は `cardGist` で「攻撃 10」のような短い形にし、効果の全文と費用はカードを選んだときに出す。両替・降参・記録・設定・遊び方はメニューに置く。対戦中はサイトの見出しや行き先を隠し、ゲーム画面だけを画面いっぱいに出す。

### 2.2 イベントパイプラインフック一覧

| イベントフック | 発火タイミング | 主な用途 |
|---|---|---|
| `turn.start` | ターン開始時 | 毎ターン回復、MP チャージ、オーラ効果 |
| `turn.end` | ターン終了時 | 毒ダメージ、状態異常残ターン減少 |
| `action.declared` | カード使用宣言時 | 事前コスト消費、行動キャンセル判定 |
| **`target.resolve`** | **対象確定直前** | **挑発/かばうリダイレクト、隠密による候補除外** |
| `damage.calculate` | ダメージ基礎算出時 | 属性相性・倍率・固定加算/減算 |
| `defense.prompt` | 防御選択提示時 | 防具使用可否・軽減候補提示 |
| `defense.resolve` | 防御確定時 | 軽減・弾き・反射・回避 |
| `damage.before_apply` | HP 適用直前 | 致死回避（食いしばり）・ダメージ分散・吸収 |
| `damage.after_apply` | HP 適用直後 | 反撃・被弾時状態異常付与・追加ドロー |
| `status.apply` | 状態異常付与時 | 耐性チェック・重ね掛け/上書き判定 |
| `status.tick` | 状態異常の周期処理時 | スリップダメージ・確率発動判定 |
| `resource.change` | HP/MP/¥/手札変動時 | 上下限クランプ・消費連動効果 |
| `player.defeated` | HP が 0 以下になった時 | 脱落演出・遺言効果・勝敗判定 |

### 2.3 型付きポート & ノードカタログ

ポート型: `flow`（実行順）, `number`, `boolean`, `target`, `element`

| カテゴリ | ノード `type` | 概要 |
|---|---|---|
| Trigger | `trigger.on_event` | 指定イベントフック（例: `action.declared`, `target.resolve`）を購読 |
| Condition | `cond.chance` | 確率（`0.0`〜`1.0`）判定（シード PRNG 使用） |
| | `cond.compare` | 数値比較（`==`, `!=`, `<`, `<=`, `>`, `>=`） |
| | `cond.element_is` | 攻撃/防具属性の一致判定 |
| | `cond.has_status` | 対象が指定状態異常を保持しているか判定 |
| | `cond.alive_count` | 生存プレイヤー数条件（集団戦向け） |
| Logic | `logic.and` / `logic.or` / `logic.not` | 真偽ゲート（レッドストーン回路相当） |
| | `logic.if` | 条件分岐（`then` / `else` 出力） |
| Math | `math.op` | 加減乗除・割合計算・`min`/`max`/`clamp` |
| Target | `target.select` | 対象選択（`self` / `selected` / `attacker` / `all_enemies` / `all_alive` / `random_enemy`） |
| | `target.redirect` | `target.resolve` 中に対象を別プレイヤーへ差し替え |
| | `target.exclude` | `target.resolve` 中に対象候補リストから自身を除外 |
| Action | `action.deal_damage` | 属性ダメージ付与（通常/貫通/割合指定可） |
| | `action.heal` | HP 回復 |
| | `action.resource` | MP / ¥ 増減 |
| | `action.draw` / `action.discard` | 手札ドロー / 捨札 |
| | `action.reflect` / `action.negate` | 防御時の反射 / 弾き無効化 |
| | `action.instant_defeat` | **例外枠専用**: 即死付与（`tier: "exception"` 必須） |
| Status | `status.apply` | 状態異常プラグインを付与（ターン数・スタック数指定） |
| | `status.remove` | 状態異常解除 |
| | `status.decrement` | 付与中ステータスの残ターン減少 |
| VFX | `vfx.emit` | 紐付いた `vfxPreset` または指定レイヤーをクライアント演出イベントへ送出 |

### 2.4 具体 JSON 例

#### 例 1: 通常枠・火属性武器（攻撃 + 30% で毒付与 + VFX）

```json
{
  "irVersion": 1,
  "id": "card_fire_blade",
  "nodes": [
    {
      "id": "n1",
      "type": "trigger.on_event",
      "params": { "event": "action.declared" }
    },
    {
      "id": "n2",
      "type": "target.select",
      "params": { "mode": "selected" }
    },
    {
      "id": "n3",
      "type": "action.deal_damage",
      "params": { "amount": 10, "element": "fire", "kind": "flat" }
    },
    {
      "id": "n4",
      "type": "vfx.emit",
      "params": { "presetRef": "self" }
    },
    {
      "id": "n5",
      "type": "cond.chance",
      "params": { "probability": 0.3 }
    },
    {
      "id": "n6",
      "type": "status.apply",
      "params": { "statusId": "poison", "turns": 2 }
    }
  ],
  "edges": [
    { "from": "n1", "fromPort": "flow", "to": "n3", "toPort": "flow" },
    { "from": "n2", "fromPort": "target", "to": "n3", "toPort": "target" },
    { "from": "n3", "fromPort": "flow", "to": "n4", "toPort": "flow" },
    { "from": "n4", "fromPort": "flow", "to": "n5", "toPort": "flow" },
    { "from": "n5", "fromPort": "true", "to": "n6", "toPort": "flow" },
    { "from": "n2", "fromPort": "target", "to": "n6", "toPort": "target" }
  ]
}
```

#### 例 2: 集団戦ステータスプラグイン「挑発 / かばう (`taunt_redirect`)」

```json
{
  "irVersion": 1,
  "id": "status_taunt_redirect",
  "nodes": [
    {
      "id": "t1",
      "type": "trigger.on_event",
      "params": { "event": "target.resolve" }
    },
    {
      "id": "c1",
      "type": "cond.compare",
      "params": { "op": "==", "left": "$event.targetScope", "right": "single" }
    },
    {
      "id": "r1",
      "type": "target.redirect",
      "params": { "newTarget": "$status.ownerId", "reason": "taunt_redirect" }
    },
    {
      "id": "t2",
      "type": "trigger.on_event",
      "params": { "event": "turn.end" }
    },
    {
      "id": "d1",
      "type": "status.decrement",
      "params": { "statusId": "taunt_redirect", "amount": 1 }
    }
  ],
  "edges": [
    { "from": "t1", "fromPort": "flow", "to": "c1", "toPort": "flow" },
    { "from": "c1", "fromPort": "true", "to": "r1", "toPort": "flow" },
    { "from": "t2", "fromPort": "flow", "to": "d1", "toPort": "flow" }
  ]
}
```

#### 例 3: 例外枠 (`tier: "exception"`)・低確率即死ロマンカード

```json
{
  "irVersion": 1,
  "id": "card_ascension_bow",
  "nodes": [
    {
      "id": "n1",
      "type": "trigger.on_event",
      "params": { "event": "action.declared" }
    },
    {
      "id": "n2",
      "type": "target.select",
      "params": { "mode": "selected" }
    },
    {
      "id": "n3",
      "type": "cond.chance",
      "params": { "probability": 0.15 }
    },
    {
      "id": "n4",
      "type": "action.instant_defeat",
      "params": { "bypassDefense": false }
    },
    {
      "id": "n5",
      "type": "action.deal_damage",
      "params": { "amount": 4, "element": "light", "kind": "flat" }
    },
    {
      "id": "n6",
      "type": "vfx.emit",
      "params": { "presetRef": "self" }
    }
  ],
  "edges": [
    { "from": "n1", "fromPort": "flow", "to": "n3", "toPort": "flow" },
    { "from": "n3", "fromPort": "true", "to": "n4", "toPort": "flow" },
    { "from": "n3", "fromPort": "false", "to": "n5", "toPort": "flow" },
    { "from": "n2", "fromPort": "target", "to": "n4", "toPort": "target" },
    { "from": "n2", "fromPort": "target", "to": "n5", "toPort": "target" },
    { "from": "n4", "fromPort": "flow", "to": "n6", "toPort": "flow" },
    { "from": "n5", "fromPort": "flow", "to": "n6", "toPort": "flow" }
  ]
}
```

### 2.5 標準カードの追加方法

標準カードと自作カードは同じ `buildCard()` で組み立てられ、同じ検証を受ける。

1. `packages/shared/src/presets/standard/` の該当ファイル（`weapons.ts` など）に1件足す。書くのは名前、説明、種類、属性、コスト、引きやすさ、効果グラフ、演出だけでよい。対象範囲、攻撃か防御か、例外枠かどうかは効果から自動で決まる。
2. 配線の誤りやバランス違反があれば、起動時とテスト時にカード名つきのエラーで止まる。
3. 絵は `card_iron_sword` なら `iron-sword.png` の名前で取り込む（[画像プロンプト集](04-art-prompts.md)）。無い間は線画で表示される。

工房で「カードをつくる」を押すと、そのカードはそのまま公式カードになり、次に始まる練習・オンライン・大会のすべてで全員の山札に入る。
同梱のカードとの区別はなく、作者は「変更を反映する」「山札から外す」で直せる。始まっている対戦には影響しない。
「公式カードを写して始める」を選ぶと、いまある公式カードを土台にできる。
工房は「かんたん」（絵・名前・効果の数字・コスト）で開き、効果の組み立てや演出の調整は「くわしい」に分ける。

---

## 3. バランス評価エンジン仕様

カードは **`tier: "standard" | "exception"`** の 2 区分で静的解析・評価する。上限値・係数は環境変数から注入される。

### 3.1 通常枠 (`standard`)

1. **80% ハードキャップ**
   - 単発アクションの HP ダメージ・回復・最大 HP 増減は、**基準上限 HP × `BALANCE_STANDARD_HP_RATIO_CAP`（既定 `40 * 0.80 = 32`）** を絶対上限とする。
   - 割合ダメージ / 割合回復も `0.80` を上限とする。
2. **パワーバジェット計算式**

$$\text{NetPower} = \sum (\text{PositiveEffectWeight}) - \sum (\text{DrawbackDiscount})$$

| 効果要素 | 基礎ポイント（期待値計算前） | 係数・備考 |
|---|---|---|
| 単体ダメージ（1 点） | `+1.0` | `kind: "pierce"` は `×1.4` |
| 全体対象（AoE） | 対象効果の `×1.8` | 集団戦での価値を反映 |
| ランダム敵対象 | 対象効果の `×0.85` | 不確実性割引 |
| HP 回復（1 点） | `+0.9` | |
| 状態異常付与（1 ターン） | `+2.5` 〜 `+4.5` | `poison`: 2.5, `hell_disease`: 4.5 等 |
| 挑発 / 隠密 / 分散（1 ターン） | `+3.0` | 集団戦対象操作コスト |
| MP / ¥ 増減（1 点） | `+0.8` / `+0.4` | |
| 自傷ダメージ（デメリット） | `-0.8 / 点` | 控除上限あり（完全無料化を防止） |
| 確率発動（`cond.chance`） | 分岐先スコア `× probability` | 期待値ベースで評価 |

3. **コスト・出現重みへの変換（初期基準）**
   - 最低必要コスト目安: `minCost = max(0, ceil(NetPower - 6))`
   - 上限チェック: `NetPower <= BALANCE_MAX_STANDARD_POWER`（既定 `24`）
   - ドロー出現重み（強いほど出にくい）:
     `drawWeight = clamp(round(100 - NetPower * 3.2), 15, 100)`

### 3.2 例外枠 (`exception`: 昇天・ロマン枠)

以下のいずれかを満たすカードは自動的に **`tier: "exception"`** に分類される:
- 80% ハードキャップを超えるダメージ / 回復 / 割合効果を含む
- `action.instant_defeat` などの特殊勝利・即死ノードを含む
- `NetPower > BALANCE_MAX_STANDARD_POWER`

**例外枠の必須制約（環境変数で調整可能）**
- 発動確率: `procRate <= BALANCE_EXCEPTION_MAX_PROC_RATE`（既定 `0.20`）
- 最低コスト: `cost >= BALANCE_EXCEPTION_MIN_COST`（既定 `12`）
- ドロー出現重み: `drawWeight <= BALANCE_EXCEPTION_MAX_DRAW_WEIGHT`（既定 `10`）
- 対戦ルーム設定 **`allowExceptionCards: false`** の場合、デッキ / ドロープールから自動除外される。

---

## 4. VFX 宣言スキーマ (`VfxPresetV1`) & LLM エージェント

### 4.1 `VfxPresetV1` 仕様

パーティクル・色変化・画面揺れ・フラッシュを **最大 3 レイヤーの数値定義 JSON** として表現する。エージェントもこのスキーマを通じて演出を生成・調整できる。

```json
{
  "vfxVersion": 1,
  "durationMs": 650,
  "screenShake": 0.45,
  "flashColor": "#fef08a",
  "soundPreset": "thunder_crack",
  "layers": [
    {
      "emitter": "burst",
      "count": 28,
      "speed": { "min": 140, "max": 320 },
      "size": { "min": 3, "max": 9 },
      "gravity": 120,
      "lifetimeMs": 550,
      "colorStart": "#e0f2fe",
      "colorEnd": "#3b82f6",
      "glow": 0.85
    },
    {
      "emitter": "ring",
      "count": 1,
      "speed": { "min": 0, "max": 0 },
      "size": { "min": 16, "max": 180 },
      "gravity": 0,
      "lifetimeMs": 420,
      "colorStart": "#fef08a",
      "colorEnd": "#60a5fa",
      "glow": 0.9
    }
  ]
}
```

- 対応 `emitter` 種別: `burst` / `beam` / `slash` / `ring` / `rain` / `aura`
- 上限ガードレール: `layers.length <= 3`, `count <= 120`, `durationMs <= 2500`

### 4.2 常駐 LLM エージェント（LiteLLM Tool Calling）

エディタ右ペインに常駐し、バックエンドの `modules/ai` 経由で **LiteLLM（OpenAI 互換 API）** を SSE ストリーミング呼び出しする（API キーはフロントに露出しない）。

| ツール名 | 役割 |
|---|---|
| `get_editor_catalog` | 利用可能な IR ノード・VFX エミッタ・状態異常・バランス定数を参照 |
| `propose_card_patch` | 現在のカードに対する `effectGraph` / `vfxPreset` / コスト / 説明文の差分提案を生成 |
| `evaluate_balance` | 共通バランスエンジンを実行し、`tier`・80% 上限違反・推奨コスト・`drawWeight` を返却 |
| `simulate_card` | 1v1 / 4 人戦の仮想盤面で 100 回試行し、平均与ダメ・発動率・ログ要約を返却 |

**安全な UX フロー**
- LLM はエディタ状態を直接上書きしない。
- チャット内に **変更差分 + バランス診断バッジ + VFX 試再生ボタン** を表示し、ユーザーが **「エディタに反映」** を押したときに適用する（Undo スタック対応）。
- レート制限は `AI_RATE_LIMIT_PER_MIN`、タイムアウトは `LITELLM_TIMEOUT_MS` で制御する。
