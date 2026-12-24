# ルールとカードの仕様

- [構成、通信、設定](01-architecture.md)
- [見た目と言葉の決まり](05-design.md)

## 1. ルール

数値はすべて既定値で、環境変数で変えられる（[一覧](01-architecture.md#対戦の数値)）。

### はじめの状態

HP 40、MP 10、¥20、手札6枚。山札はなく、カードは「引きやすさ」の重みに従ってそのつど選ばれる。標準カード、遊ぶ人が作ったカード、例外枠のカードは、いつも全部が対象になる。

### 自分の番

番のはじめに**1枚引き、MPと¥が1ずつ増える**。そのあと、次のどれか1つをして番を終える。

| 行動 | 内容 |
|---|---|
| カードを使う | カードに書かれた MP と ¥ を払う |
| 祈る | もう1枚引き、MP と ¥ が2ずつ増える。手札が9枚なら、いちばん古い1枚と取り替える |
| 両替 | MP と ¥ を同じ数だけ入れ替える |

手札は使ったら減り、上の引き方でしか増えない。上限は9枚。

### 攻撃を受けたら

狙われた人は、防具を出すか、そのまま受けるかを選ぶ。防具には、数を引く「軽減」、割合で減らす「軽減」、攻撃を消す「弾き」、攻撃した人に返す「反射」がある。貫通の攻撃には軽減が効かない。

### 重ね出し

武器どうし、防具どうしは3枚まで一度に出せる（判定は `packages/shared/src/engine/stack.ts`）。

- 費用は全部の分を払う。
- 武器はダメージと追加効果をすべて合わせる。違う属性が混ざると無属性になる。無属性の札は、ほかの札の属性に合わせる。貫通になるのは、全部が貫通のときだけ。
- 防具は、数の軽減を足してから、割合の軽減を順に掛ける。1枚でも弾きか反射が成功すれば、その効果になる。
- 奇跡、雑貨、例外枠、即死、割合ダメージの札は重ねられない。

### 属性

- 火は木に、木は土に、土は水に、水は火に強い（1.25倍。逆は0.8倍）。
- 光と闇は、互いに1.3倍。
- 同じ属性か、攻撃に強い属性の防具で受けると、軽減が15ポイント増える。

### 勝ち負け

- HPが0になった人は脱落する。最後に残った人、または最後に残ったチームの勝ち。同時に全員が倒れたら引き分け。
- **武器の反動では倒れない。** HPは必ず1残る。とどめを刺した側が反動で先に倒れることはない。
- 途中でぬけると、その場で脱落になる。攻撃を受けている途中でも、残りの人で対戦が続く。

### 状態

| 状態 | 内容 |
|---|---|
| 毒 | 番の終わりに3ダメージを受ける |
| 風邪 | 行動が35%で不発になる |
| 霧 | 攻撃が35%で外れる |
| 閃光 | 1人を狙う攻撃が、だれに当たるか分からなくなる |
| 地獄病 | HPの回復がダメージに変わる |
| 挑発 | 1人を狙う攻撃を自分に引き寄せる |
| 隠密 | 1人を狙う攻撃の対象にならない。全員への攻撃は当たる |
| 分散 | 受けるダメージを、個人戦では全員、チーム戦では味方と分け合う |

### 遊び方の種類

| 種類 | 人数 | 持ち時間 |
|---|---|---|
| 練習 | コンピューター1人か3人と | なし |
| 友だちと遊ぶ | 2〜8人。個人戦かチーム戦 | 行動45秒、防御20秒 |
| 大会 | 1試合2人。勝ち抜き戦か総当たり戦 | 同上 |

- 持ち時間が切れると、行動は「祈る」、防御は「そのまま受ける」になる。
- 練習で人が先に倒れたら、残りの戦いは最後まで一気に進めて、結果を見せる。
- 友だちとの対戦が終わったら、同じ合言葉でもう一度集まれる。先に来た人が主催者になる。
- 勝ち抜き戦が引き分けたら、同じ組み合わせでもう一度戦う。
- 大会の結果は、終わった対戦から自動で記録する。

## 2. カード

標準カードも、遊ぶ人が作ったカードも、同じ `buildCard()` で組み立て、同じ検証を通し、同じ処理で動く。

### 工房で作る

「カードをつくる」を押すと、そのカードは公式カードになり、次に始まるすべての対戦で全員の山札に入る。作者は「変更を反映する」「山札から外す」でいつでも直せる。始まっている対戦には影響しない。

- **かんたん**: 絵、名前、効果の数字、費用だけ
- **くわしい**: 効果の配線図、演出、試し撃ち、助手

費用が強さの目安を下回るときは、注意を出すだけで止めない。

### 標準カードを足す

1. `packages/shared/src/presets/standard/` の該当ファイルに1件足す。書くのは名前、説明、種類、属性、費用、引きやすさ、効果、演出だけ。攻撃か防御か、だれを狙うかなどは効果から自動で決まる。
2. 配線の誤りや基準の違反があれば、テストと起動のときにカード名つきで止まる。
3. 絵は、`card_iron_sword` なら `iron-sword.png` の名前で取り込む（[画像プロンプト集](04-art-prompts.md)）。無い間は線画で表示する。

## 3. 効果の配線図（`EffectGraphV1`）

効果は、部品（ノード）と線（エッジ）の図として保存し、`packages/shared/src/engine/interpreter.ts` が順にたどる。文字列をプログラムとして実行することはない。形の正は `packages/shared/src/ir/index.ts`。

- 輪になる配線は保存できない。
- 1手で処理する部品の数と、反射などが連なる深さに上限がある。
- 乱数は種から作るので、同じ種と同じ操作からは必ず同じ結果になる。
- `irVersion` を持ち、形を変えるときも古いカードを動かせるようにする。

### きっかけ

`trigger.on_event` がどの時点で動くかを決める。カードは主に `action.declared`（使ったとき）と `defense.resolve`（防いだとき）、状態は `turn.end` などを使う。

`turn.start`、`turn.end`、`action.declared`、`target.resolve`、`damage.calculate`、`defense.prompt`、`defense.resolve`、`damage.before_apply`、`damage.after_apply`、`status.apply`、`status.tick`、`resource.change`、`player.defeated`

### 部品

| 種類 | 部品 |
|---|---|
| 条件 | `cond.chance`（確率）、`cond.compare`（数の比較）、`cond.element_is`、`cond.has_status`、`cond.alive_count` |
| 論理 | `logic.and`、`logic.or`、`logic.not`、`logic.if` |
| 計算 | `math.op` |
| 対象 | `target.select`（自分、選んだ相手、攻撃した人、敵全員、全員、敵をランダム）、`target.redirect`、`target.exclude` |
| 働き | `action.deal_damage`、`action.heal`、`action.resource`、`action.draw`、`action.discard`、`action.mitigate`、`action.reflect`、`action.negate`、`action.instant_defeat` |
| 状態 | `status.apply`、`status.remove`、`status.decrement` |
| 演出 | `vfx.emit` |

線がつなぐのは `flow`（順番）、`number`、`boolean`、`target`、`element` の5種類で、同じ種類どうしだけをつなげる。

### 例: 火の10ダメージと、30%で毒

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

## 4. カードの強さ

`packages/shared/src/balance/index.ts` が効果を点数にして、カードを2つに分ける。

**通常枠** — 1手で動かせるHPは32まで（はじめのHPの80%）、点数は24まで。

| 効果 | 点数 |
|---|---|
| ダメージ1 | 1（貫通は1.4） |
| 回復1 | 0.9 |
| 状態を1ターン | 2.5〜4.5 |
| MP1 / ¥1 | 0.8 / 0.4 |
| 自分へのダメージ1 | −0.8（合計の半分まで） |
| 敵全員が対象 / 敵をランダム | 1.8倍 / 0.85倍 |
| 確率つき | 確率を掛ける |

費用（MP + ¥）の目安は「点数 − 6」、引きやすさの目安は「100 − 点数 × 3.2」（15〜100）。

**例外枠** — 即死を含むか、通常枠の上限を超えるカードは、自動的に例外枠になる。発動率は20%まで、費用は12以上、引きやすさは10までが条件で、外れると保存できない。通常枠と同じように、いつも山札に入る。

### 対戦の長さの目安

コンピューターどうしで1,500回ずつ戦わせたときの中央値は、2人で17〜26ターン、4人で52ターン。決着しない対戦は0。ルールや標準カードを変えたら、大きく崩れていないかを同じ方法で確かめる。

## 5. 演出（`VfxPresetV1`）

粒子、揺れ、光を数値で表す。重ねられる層は3つ、粒は1層120個、長さは2.5秒まで。出し方は `burst`、`beam`、`slash`、`ring`、`rain`、`aura`。形の正は `packages/shared/src/vfx/index.ts`。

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

## 6. 工房の助手

サーバーの `modules/ai` が LiteLLM を呼び、途中経過を順に画面へ流す。鍵は画面に渡さない。使える道具は次の4つ。

| 道具 | 内容 |
|---|---|
| `get_editor_catalog` | 使える部品、状態、演出、基準を調べる |
| `evaluate_balance` | 強さを見積もる |
| `simulate_card` | 試し撃ちをする |
| `propose_card_patch` | カードの案を出す |

助手がカードを直接書き換えることはない。案はカードの姿で見せ、「この案を使う」を押したときだけ反映する。反映したあとも「元に戻す」で取り消せる。
