# 保存するデータ

## PostgreSQL

表と列の正は `apps/server/prisma/schema.prisma`。変えるときは、このファイルを直してマイグレーションを作る（`bun run db:generate`、`bun run db:migrate:dev`）。サーバーは起動時に、まだ当たっていないマイグレーションを当てる。

| 表 | 入れるもの |
|---|---|
| `users` | ログインした人。ゲストは入らない |
| `assets` | 画像の置き場所、大きさ、指紋（本体は画像置き場にある） |
| `cards` | カードの最新の姿。`status` が `published` なら山札に入り、`archived` なら入らない。`draft` は古いデータのためだけに残している。`price` は「売る」「買う」での値段で、`cost_mp` は奇跡だけが使う。`image_card_id` は、標準カードを写したときに絵を借りている元のカードの id |
| `card_revisions` | カードの効果と演出の履歴。上書きせず、直すたびに1件増える |
| `rulesets` | 大会ごとのルール |
| `tournaments` / `tournament_participants` / `tournament_matches` | 大会、参加者、組み合わせと結果 |
| `match_logs` | 終わった対戦の記録。乱数の種と出来事の要約を含む |
| `rankings` | 勝敗とレーティング |

同梱の標準カードは表に入れない。`packages/shared/src/presets/standard/` のコードから読み込む。

### 対戦中のカードは変わらない

対戦を始めるとき、使うカードの定義をすべて対戦の状態に写し取る。途中でカードが直されたり外されたりしても、その対戦には影響しない。ルールが変わる前に始まった対戦は続けられないので、無かったものとして扱う。

### 大会の結果はひとまとまりで書く

勝敗、ランキング、次の試合の組み合わせは、1つのトランザクションで書く。途中で失敗したら何も残らず、参加者がその試合の「試合に入る」を押したときに、もう一度記される。対戦の記録が期限切れで消えていたら、同じ組み合わせで始め直す。

## Redis

| キー | 期限 | 用途 |
|---|---|---|
| `session:guest:{id}` | `GUEST_SESSION_TTL_SEC` | ゲスト |
| `session:auth:{id}` | 7日 | ログインした人 |
| `room:pass:{hash}` | 6時間 | 合言葉（ハッシュ）から部屋を引く |
| `room:{id}:state` | 6時間 | 部屋の設定、集まった人、準備の状態 |
| `match:{id}:state` | 4時間 | 進行中の対戦と、写し取ったカード |
| `match:{id}:events` | 4時間 | 番号つきの出来事 |
| `match:{id}:idempotency:{key}` | 2分 | 同じ操作の二重送信を防ぐ |
| `match:active` | なし | 持ち時間のある対戦の一覧。時間切れの見回りに使う |
| `match:{id}:lock` / `room:{id}:lock` / `room-pass:{hash}:lock` / `tournament:{id}:lock` | 5秒 | 同じ相手への操作を1つずつにする（`infra/lock.ts`） |
| `pubsub:room:{id}` / `pubsub:match:{id}` / `pubsub:tournament:{id}` | — | 「変わった」という知らせの中継 |

## 画像置き場（S3互換）

バケット名は `S3_BUCKET`。

```text
cards/{userId}/{assetId}.webp      カードの絵
avatars/{userId}/{assetId}.webp    アカウントの絵
```

標準カードや情景の絵は `apps/web/src/assets/art/` に同梱していて、ここには置かない。元の絵は `apps/web/art/` にある。
