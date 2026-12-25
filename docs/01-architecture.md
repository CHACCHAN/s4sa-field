# 構成、通信、設定

- [ルールとカードの仕様](02-game-and-ir-spec.md)
- [保存するデータ](03-data.md)
- [見た目と言葉の決まり](05-design.md)

## 1. 使っているもの

| 役割 | 技術 |
|---|---|
| 実行・パッケージ管理 | Bun（Workspaces） |
| サーバー | Hono |
| 画面 | React、Vite、Tailwind CSS v4 |
| 効果の配線図 | @xyflow/react |
| 検証 | Zod |
| データベース | PostgreSQL、Prisma |
| 進行中の対戦、セッション、中継 | Redis |
| 画像 | SeaweedFS（S3互換）、sharp |
| ログイン | Authentik（OIDC + PKCE） |
| 助手 | LiteLLM（OpenAI互換API） |
| 書式と書き方 | Biome |

## 2. 構成

```text
packages/shared/src/      画面とサーバーが共有する、入出力のない純粋な処理
  engine/                 対戦の進行、手札の決まり、病と加護、コンピューターの判断、試し撃ち
  ir/                     効果の配線図の形と検証
  vfx/                    演出の数値の形と検証
  balance/                カードの強さの見積もり
  catalog/                カードの組み立て（標準も自作も同じ）
  presets/                標準カード、状態、練習の相手

apps/server/src/
  config/                 環境変数の検証、対戦の数値、画面に渡す設定
  infra/                  データベース、Redis、鍵、S3、WebSocket、ログ
  modules/                auth / card / editor / ai / match / room / tournament / asset

apps/web/src/
  pages/                  1ページ1ファイル
  components/             どのページでも使う部品（枠、ボタン、小窓、肖像、絵、線画）
  cards/                  カードの見た目
  battle/                 対戦画面
  tournaments/ editor/    大会と工房の部品
  sound/                  効果音
```

守ること:

1. 対戦の進み方と強さの計算は `packages/shared` だけに書く。本番の判定、コンピューターの先読み、工房の試し撃ち、テストが同じものを使う。
2. サーバーの `modules/<名前>/` は、`index.ts` から出したものだけをほかから使う。表を直接読み書きするのは、その表を持つモジュールだけにする。
3. 本番では、`apps/web` を作った結果をサーバーが配る。コンテナは1つ、ポートも1つ。
4. 部屋、対戦、大会のように、何人もが同時に触るものを変えるときは、`infra/lock.ts` の鍵の中で読んでから書く。

対戦画面（`apps/web/src/battle/`）の分担:

| ファイル | 受け持ち |
|---|---|
| `useMatch.ts` | 通信。最新の盤面を受け取り、行動を送る |
| `usePlayback.ts`、`playback.ts` | 届いた出来事を順に見せる |
| `stage.ts`、`headline.ts` | いま中央に出すカードと1行の言葉を決める |
| `hand.ts` | どの札を使えるか、重ねられるか、どの防具を薦めるか |
| `split.ts` | 両替のつまみの計算 |
| `BattleArena.tsx` ほか | 表示だけ |

工房（`apps/web/src/editor/`）の分担:

| ファイル | 受け持ち |
|---|---|
| `partOps.ts` | 部品を足す、消す、写す、直すときと、カードの種類を変えるときの、配線と説明文の計算 |
| `layout.ts` | 流れに沿った並べ方 |
| `advice.ts` | 作れるカードに出す、MPや値段の目安 |
| `parts.ts` | 輪に並べる部品の一覧 |
| `EditorCanvas.tsx`、`RadialMenu.tsx` | 台と、長押しで開く輪 |
| `CardDetails.tsx`、`NodeParamEditor.tsx`、`StrengthPane.tsx`、`VfxPane.tsx`、`TrialPane.tsx`、`CardPicker.tsx`、`AiAssistantPane.tsx` | 引き出しの中身 |

## 3. 通信

- **知らせは WebSocket、中身は REST。** WebSocket で送るのは「変わった」ことと版の番号だけで、手札や盤面は送らない。
- **行動はすべて REST の `POST`。** 盤面は `GET` で、その人に見えてよい形にして返す。
- つなぎ直したときは、必ず `GET /api/matches/:id/state?sinceEventSeq=…` で追いつく。
- 知らせは Redis で中継するので、サーバーを複数並べても動く。

```mermaid
sequenceDiagram
  participant A as 行動した人
  participant API as サーバー
  participant R as Redis
  participant B as 相手
  A->>API: POST /api/matches/:id/actions（Idempotency-Key、expectedVersion）
  API->>R: ロック、読み込み
  API->>API: step() で1手進める
  API->>R: 保存、出来事を追記、知らせを流す
  API-->>A: 自分から見た盤面と新しい出来事
  R-->>B: match.updated（版の番号だけ）
  B->>API: GET /api/matches/:id/state?sinceEventSeq=…
  API-->>B: 相手から見た盤面と新しい出来事
```

同じ対戦、部屋、大会への操作は、Redis の鍵で1つずつ処理する。同じ `Idempotency-Key` の再送には前と同じ返事を返す。`expectedVersion` が古ければ `409` を返し、画面は取り直す。

出来事（`BattleEvent`）は、その直後の全員の公開状態（HP、MP、¥、手札の枚数、状態）を持つ。画面はこれを使い、1つずつ順に見せながら盤面を進める。

### WebSocket

`/ws/rooms/:id`、`/ws/matches/:id`、`/ws/tournaments/:id`。形は `packages/shared/src/ws.ts`。画面から送るのは `ping` だけ。

### REST

| 分類 | パス | 内容 |
|---|---|---|
| 確認 | `GET /healthz`、`GET /readyz` | 動いているか、データベースと Redis につながるか |
| 設定 | `GET /api/config/public` | 画面に渡してよい設定 |
| ログイン | `GET /api/auth/me`、`POST /guest`、`PATCH /profile`、`GET /login`、`GET /callback`、`POST /logout` | `POST /dev-login` は開発用で、本番では使えない |
| 部屋 | `POST /api/rooms`、`POST /join`、`GET・PATCH /:id`、`POST /:id/ready`、`/start`、`/leave` | 合言葉で集まる。対戦が終わったあとは、同じ合言葉でもう一度集まれる |
| 対戦 | `POST /api/matches/practice`、`GET /:id/state`、`POST /:id/actions`、`/defenses`、`/leave` | |
| カード | `GET /api/cards`、`GET /:id`、`GET /:id/revisions`、`POST /`、`PATCH・DELETE /:id` | 直す、消すのは作者と管理者だけ |
| 工房 | `GET /api/editor/catalog`、`POST /validate`、`/evaluate-balance`、`/simulate` | |
| 助手 | `POST /api/ai/chat` | 途中経過を順に流す（SSE） |
| 画像 | `POST /api/assets/upload`、`GET /:id` | |
| 大会 | `GET・POST /api/tournaments`、`GET /:id`、`POST /:id/join`、`/start`、`/matches/:tmId/start` | 試合の `start` は、もう始まっていればその対戦を返す。結果は終わった対戦から自動で記録し、自己申告の口はない |
| 順位 | `GET /api/rankings` | |

### 画面の読み込み

最初の画面を早く出すために、次のようにしている。

- **読むのは要るときだけ。** 入口のほかのページと対戦画面は、別のファイルに分けてある（`App.tsx`、`battle/LazyBattleArena.tsx`）。最初の画面が落ち着いたら、次に開きそうなものを先に読む。
- **先に圧縮しておく。** ビルドのときに `.br` と `.gz` を作り、サーバーはそのまま送る（`vite.config.ts` の `precompress`）。API の返事はその場で圧縮する。
- **変わらないものは使い回す。** `/assets/` は中身が変わると名前も変わるので、1年間使い回してもらう。`index.html` は毎回新しいかを確かめてもらう。
- **絵は見せる大きさに合わせる。** 縦長の同梱画像には半分の大きさの版、横長の画像にはスマートフォンの縦画面用に切り抜いた版があり、ブラウザが選ぶ（`components/ArtImage.tsx`）。開いてすぐ目に入る絵には `first` を付けて、ほかより先に届ける。付けすぎると順番の意味がなくなるので、スクロールせずに見える分だけにする。
- **書体は画面に出る字の分だけ。** 書体ごとに、実際の画面に出る字を一覧にしてあり（`apps/web/vite/shownText.ts`）、その字だけを場面ごとのファイルにまとめて配る（`fonts.ts`）。`bun run dev` でも同じになる。標準カードの名前と、どの一覧にも無い新しい字は、自動でまとまりに入るので、文言やカードを足しても、することは何もない。人が入力した珍しい漢字など、まとまりに無い字は、もとの書体の細かい断片から届くので、見た目は変わらない。断片の一覧は大きいので、最初の画面が出てから読む（`src/rareFonts.ts`）。断片を CSS に埋め込まないよう、`assetsInlineLimit` は 0 にしておく。

更新のあと、開いたままの画面が古い部品を読もうとしたときは、画面を1回だけ読み込み直す（`main.tsx`）。

## 4. だれが何をできるか

| | ゲスト | ログインした人 |
|---|---|---|
| 練習、合言葉の対戦、図鑑 | できる | できる |
| 大会、ランキング | 見るだけ | できる |
| カードをつくる、助手、画像 | できない | できる |

- ゲストの Cookie は `HttpOnly` で、`SESSION_SIGNING_SECRET` で署名する。
- ログインは Authorization Code + PKCE（S256）で、`state` と `nonce` を確かめる。確かめたあとは、Authentik のトークンの期限に関わらず7日続く。すぐに締め出したい人がいるときは、Redis の `session:auth:*` を消す。
- `AUTH_DEV_MOCK_ENABLED` と `AI_DEV_MOCK_ENABLED` は、本番で `true` にするとサーバーが起動しない。

### 画像の受け取り

ログインを確かめ、大きさを調べ、先頭のバイトで形式（PNG、JPEG、WebP、GIF）を見分ける。そのうえで縮小して WebP に作り直し、撮影場所などの付加情報を落としてから保存する。

## 5. 設定

環境変数で渡し、起動時に `apps/server/src/config/env.ts` で検証する。足りない値や誤った値があれば起動しない。画面側に数値を書き写さず、`GET /api/config/public` から受け取る。

「Secret」は外に出してはいけない値、「ConfigMap」はそれ以外。`*` は、対応する開発用の設定が `false` のときに必須。

### アプリケーション / サーバー

| 変数名 | 既定値 | 置き場所 | 説明 |
|---|---|---|---|
| `NODE_ENV` | `production` | ConfigMap | `development` / `test` / `production` |
| `PORT` | `3000` | ConfigMap | Hono リスンポート |
| `APP_BASE_URL` | `http://localhost:3000` | ConfigMap | 外部公開ベース URL |
| `LOG_LEVEL` | `info` | ConfigMap | `debug` / `info` / `warn` / `error` |
| `CORS_ORIGIN` | （空=同一オリジン） | ConfigMap | 分離開発時の許可オリジン |

### データストア（PostgreSQL / Redis / SeaweedFS）

| 変数名 | 既定値 | 置き場所 | 説明 |
|---|---|---|---|
| `DATABASE_URL` | （必須） | **Secret** | PostgreSQL 接続文字列 |
| `REDIS_URL` | （必須） | **Secret** | Redis 接続文字列 |
| `S3_ENDPOINT` | （必須） | ConfigMap | SeaweedFS S3 ゲートウェイ URL |
| `S3_REGION` | `us-east-1` | ConfigMap | S3 SDK 互換リージョン指定 |
| `S3_BUCKET` | `s4sa-field` | ConfigMap | 画像格納バケット名 |
| `S3_FORCE_PATH_STYLE` | `true` | ConfigMap | SeaweedFS 互換のため `true` 推奨 |
| `S3_ACCESS_KEY_ID` | （必須） | **Secret** | SeaweedFS S3 アクセスキー |
| `S3_SECRET_ACCESS_KEY` | （必須） | **Secret** | SeaweedFS S3 シークレットキー |

### 認証（ゲスト Cookie / Authentik OIDC）

| 変数名 | 既定値 | 置き場所 | 説明 |
|---|---|---|---|
| `SESSION_SIGNING_SECRET` | （必須・32文字以上） | **Secret** | Cookie / セッション署名秘密鍵 |
| `GUEST_SESSION_TTL_SEC` | `604800` | ConfigMap | ゲストセッション有効期間（秒・既定 7 日） |
| `AUTHENTIK_ISSUER_URL` | （必須*） | ConfigMap | Authentik OIDC Issuer URL |
| `AUTHENTIK_CLIENT_ID` | （必須*） | ConfigMap | Authentik OIDC Client ID |
| `AUTHENTIK_CLIENT_SECRET` | （必須*） | **Secret** | Authentik OIDC Client Secret |
| `AUTHENTIK_REDIRECT_URI` | （必須*） | ConfigMap | コールバック URL（`/api/auth/callback`） |
| `AUTH_DEV_MOCK_ENABLED` | `false` | ConfigMap | 開発用モック認証（`production` では禁止） |

### AI エージェント（LiteLLM / OpenAI 互換 API）

| 変数名 | 既定値 | 置き場所 | 説明 |
|---|---|---|---|
| `LITELLM_BASE_URL` | （必須*） | ConfigMap | LiteLLM OpenAI 互換ベース URL |
| `LITELLM_API_KEY` | （必須*） | **Secret** | LiteLLM API キー |
| `LITELLM_MODEL` | （必須*） | ConfigMap | 使用モデル名 |
| `LITELLM_TIMEOUT_MS` | `30000` | ConfigMap | API タイムアウト（ミリ秒） |
| `LITELLM_MAX_TOKENS` | `2048` | ConfigMap | 1回の返事の長さの上限 |
| `AI_RATE_LIMIT_PER_MIN` | `20` | ConfigMap | 1人が1分に呼べる回数 |
| `AI_DEV_MOCK_ENABLED` | `false` | ConfigMap | 開発用モック AI（`production` では禁止） |

### 対戦の数値

| 変数名 | 既定値 | 置き場所 | 説明 |
|---|---|---|---|
| `GAME_DEFAULT_HP` | `40` | ConfigMap | はじめの HP |
| `GAME_MAX_HP_CAP` | `99` | ConfigMap | HP の上限 |
| `GAME_DEFAULT_MP` | `10` | ConfigMap | はじめの MP |
| `GAME_MAX_MP_CAP` | `99` | ConfigMap | MP の上限 |
| `GAME_DEFAULT_GOLD` | `20` | ConfigMap | はじめの ¥ |
| `GAME_INITIAL_HAND_SIZE` | `9` | ConfigMap | はじめの手札 |
| `GAME_MAX_HAND_SIZE` | `12` | ConfigMap | 手札の上限 |
| `GAME_DOOM_ROUND` | `20` | ConfigMap | 終末が訪れるまでに、全員に番が回る回数 |
| `GAME_MAX_PLAYERS` | `8` | ConfigMap | 1つの対戦に入れる人数 |
| `GAME_TURN_TIMEOUT_SEC` | `45` | ConfigMap | 行動を選ぶ持ち時間（秒）。練習では使わない |
| `GAME_DEFENSE_TIMEOUT_SEC` | `20` | ConfigMap | 防ぐ札を選ぶ持ち時間（秒）。練習では使わない |
| `GAME_ENGINE_MAX_STEPS` | `64` | ConfigMap | 1手で処理する部品の数の上限 |
| `GAME_ENGINE_MAX_CHAIN_DEPTH` | `8` | ConfigMap | 反射などが連なる深さの上限 |

### カードの強さの基準

| 変数名 | 既定値 | 置き場所 | 説明 |
|---|---|---|---|
| `BALANCE_STANDARD_HP_RATIO_CAP` | `0.80` | ConfigMap | 通常枠の1手で動かせる HP（はじめの HP に対する割合） |
| `BALANCE_MAX_STANDARD_POWER` | `24` | ConfigMap | 通常枠の強さの上限 |
| `BALANCE_EXCEPTION_MAX_PROC_RATE` | `0.20` | ConfigMap | 例外枠の発動率の上限 |
| `BALANCE_EXCEPTION_MIN_MP` | `8` | ConfigMap | 例外枠の MP の下限 |
| `BALANCE_EXCEPTION_MAX_DRAW_WEIGHT` | `10` | ConfigMap | 例外枠の引きやすさの上限 |

### 画像と WebSocket

| 変数名 | 既定値 | 置き場所 | 説明 |
|---|---|---|---|
| `UPLOAD_MAX_BYTES` | `5242880` | ConfigMap | 受け取る大きさの上限（既定 5MB） |
| `UPLOAD_MAX_DIMENSION` | `1024` | ConfigMap | 縮小後の長いほうの辺（px） |
| `WS_HEARTBEAT_INTERVAL_MS` | `25000` | ConfigMap | 生きているかを確かめる間隔 |
| `WS_IDLE_TIMEOUT_MS` | `90000` | ConfigMap | 返事がないときに切るまでの時間 |

## 6. 本番に出す

`Dockerfile` で、画面とサーバーを1つのイメージにまとめる。中に入るのは、動かすのに要る依存だけ。`bun.lock` と `package.json` が合っていないと作れないので、依存を変えたら `bun install` の結果も一緒にコミットする。

サーバーは起動時にデータベースのマイグレーションを当てる。確認の口は、動いているかが `/healthz`、受け付けられるかが `/readyz`。

### Helm Chart

- 秘密でない値は `values.yaml` の `config.*`、秘密の値は `secret.existingSecret`（あれば優先）か `secret.data` から渡す。
- 足りない環境変数は `extraEnv`、`extraEnvFrom` で足せる。
- 設定が変わると、`helm upgrade` で自動的に入れ替わる。
