# S4SA Field アーキテクチャ & 通信・設定仕様書

本ドキュメントは、God Field オマージュの独自カードゲーム **S4SA Field** の全体アーキテクチャ、モジュラモノリス構成、通信プロトコル（WebSocket Signal + REST Authoritative Sync）、認証・認可、画像ストレージ、および環境変数ドリブン設定（Docker Compose / k3s Helm 共通）を定義する。

関連ドキュメント:
- [ゲームルール & ノードグラフ IR 仕様](./02-game-and-ir-spec.md)
- [データ設計 & 段階的ロードマップ](./03-data-and-roadmap.md)

---

## 1. プロジェクト概要 & 技術スタック

| レイヤー | 技術選定 | 用途・備考 |
|---|---|---|
| ランタイム / パッケージ管理 | **Bun** (Workspaces) | サーバー実行・ビルド・テスト・ワークスペース管理 |
| 言語 | **TypeScript** (strict) | フロントエンド / バックエンド / 共通ドメインで型共有 |
| バックエンド | **Hono** (on Bun) | REST API・WebSocket シグナル・本番時の静的アセット配信 |
| フロントエンド | **React + Vite + Tailwind CSS v4** | 5 画面 UI・リアルタイム対戦盤面 |
| ビジュアルエディタ | **@xyflow/react** (React Flow) | レッドストーン風のノード配線エディタ |
| リンター / フォーマッタ | **Biome** | TS/TSX/JSON/CSS 統一（`tailwindDirectives: true`） |
| スキーマ検証 | **Zod** | 環境変数・API 入出力・ノードグラフ IR・VFX 定義検証 |
| ORM / DB | **Drizzle ORM + PostgreSQL** | 永続データ（ユーザー・カード IR リビジョン・大会・戦績） |
| インメモリ / Pub/Sub | **Redis** | 進行中マッチ状態・ロック・冪等性キー・タイマー・セッション・WS 通知 |
| オブジェクトストレージ | **SeaweedFS** (S3 互換ゲートウェイ) | `@aws-sdk/client-s3` (`forcePathStyle: true`) で接続 |
| 認証 | **Authentik** (OIDC + PKCE) / 署名 Cookie | 登録ユーザー永続化 + ゲスト一時参加 |
| AI エージェント | **LiteLLM** (OpenAI 互換 API) | エディタ常駐チャット + Tool Calling (SSE) |
| 本番 / ローカル検証 | **Docker Compose / k3s (Helm Chart)** | マルチステージビルドによる単一アプリコンテナ構成 |

---

## 2. モジュラモノリス構成

### 2.1 ディレクトリ構成

```text
s4sa-field/
├── docs/                          # 設計・仕様ドキュメント
├── packages/
│   └── shared/                    # 純粋関数ドメイン層（フロント・サーバー共通）
│       ├── ir/                    # ノードグラフ IR スキーマ (Zod) & バージョニング
│       ├── vfx/                   # パーティクル・色変化 VFX 定義スキーマ (Zod)
│       ├── engine/                # 決定論バトルエンジン (Pure Reducer + イベントパイプライン)
│       ├── balance/               # パワーバジェット計算・80%キャップ・例外枠判定
│       ├── catalog/               # buildCard / defineCardPack（標準・自作共通のカード組み立て）
│       └── presets/               # 標準カードパック & 公式状態異常
├── apps/
│   ├── server/                    # Hono on Bun（モジュラモノリス API + WebSocket）
│   │   └── src/
│   │       ├── config/            # env.ts (Zod 起動時バリデーション) & 公開設定ビルダー
│   │       ├── infra/             # db (Drizzle) / redis / s3 (SeaweedFS) / logger
│   │       └── modules/
│   │           ├── auth/          # Authentik OIDC (PKCE) + ゲスト署名 Cookie
│   │           ├── card/          # カード / リビジョン / ルールセット CRUD
│   │           ├── editor/        # IR 検証・バランス解析・仮想盤面シミュレーション
│   │           ├── ai/            # LiteLLM エージェント + Tool Calling (SSE)
│   │           ├── match/         # 権威対戦・WS シグナル・Redis 状態・CPU AI・タイマー
│   │           ├── tournament/    # トーナメント進行・ブラケット・ランキング集計
│   │           └── asset/         # SeaweedFS 画像検証・WebP 再エンコード・配信
│   └── web/                       # React + Vite + Tailwind CSS v4
│       └── src/
│           ├── assets/art/        # 同梱画像（docs/04-art-prompts.md）
│           ├── components/        # 共通部品（ui.tsx）と線画（emblems.tsx）
│           ├── cards/             # GameCard（全画面共通のカード表示）
│           ├── pages/             # 練習 / オンライン / 大会 / 図鑑 / 工房 / 設定
│           ├── editor/            # @xyflow/react ノードエディタ + 横並び AI チャット
│           └── battle/            # リアルタイム対戦 UI + Canvas パーティクル VFX 描画
├── charts/
│   └── s4sa-field/                # k3s 用 Helm Chart（全設定を values.yaml で外部化）
├── compose.yaml                   # ローカル動作確認・Compose 構成
├── Dockerfile                     # Bun マルチステージビルド
├── biome.json
└── package.json                   # Bun Workspaces ルート
```

### 2.2 モジュール境界ルール

1. **公開インターフェース経由の依存**: `apps/server/src/modules/<name>/` は `index.ts` で公開したサービス関数・型のみ他モジュールから参照する。
2. **DB テーブルの所有権分離**: 各モジュールは自分が所有するテーブルのみ直接クエリする。他モジュールのデータが必要な場合は公開サービスを経由する。
3. **ドメインロジックの完全分離**: バトル進行・状態異常フック・乱数処理・バランス計算は `packages/shared` に純粋関数として閉じ込め、**サーバー権威判定・CPU 先読み・エディタの試運転・単体テスト** で完全同一のコードを利用する。
4. **単一コンテナ配信**: 本番ビルドでは `apps/web` の Vite ビルド成果物を `apps/server` が静的ファイルとして配信し、API・WebSocket・UI を単一コンテナ・単一ポートで提供する。

```mermaid
flowchart LR
  Web["apps/web (React + Vite)"] -->|"REST (Authoritative) / WS (Signal)"| Server["apps/server (Hono on Bun)"]
  Web -.->|"型・エンジン・バランス試運転"| Shared["packages/shared"]
  Server --> Shared
  Server --> PG["PostgreSQL (永続データ・IR)"]
  Server --> Redis["Redis (進行状態・Pub/Sub・セッション)"]
  Server --> S3["SeaweedFS (S3互換画像)"]
  Server --> Authentik["Authentik (OIDC)"]
  Server --> LiteLLM["LiteLLM (OpenAI互換API)"]
```

---

## 3. 通信アーキテクチャ（WebSocket Signal + REST Authoritative Sync）

### 3.1 設計方針

- **WebSocket は軽量シグナル専用**: 盤面フルデータや他プレイヤーの手札など機密情報は **一切 WebSocket で送らない**。更新があったこと・バージョン番号・イベント連番・フェーズなどの通知のみ配信する。
- **REST API が唯一の正（Single Source of Truth）**: すべての状態変更は REST `POST` で実行し、状態同期は REST `GET` でユーザーごとにマスク済みビュー（相手の手札を除外）と差分イベント列を取得する。
- **水平スケール対応**: Hono インスタンス間は Redis Pub/Sub でシグナルを中継するため、k3s で複数レプリカ構成にしてもそのまま動作する。
- **再接続・取りこぼしゼロ保証**: WebSocket が切断→再接続された際、クライアントは `onopen` で必ず `GET /state?sinceEventSeq=<lastSeq>` を 1 回叩いて完全同期する。

### 3.2 対戦アクション & 同期シーケンス

```mermaid
sequenceDiagram
  autonumber
  participant A as Client A
  participant B as Client B
  participant API as Hono REST API
  participant WS as Hono WS Gateway
  participant Redis as Redis (State / Lock / PubSub)

  A->>API: POST /api/matches/:id/actions (Idempotency-Key, expectedVersion)
  API->>Redis: SET lock + 冪等性チェック
  API->>Redis: GET match:{id}:state
  API->>API: expectedVersion 検証 & shared/engine step() 実行
  API->>Redis: 保存 nextState (version+1) & events[] 追記 + lock 解放
  API-->>Redis: PUBLISH pubsub:match:{id} (match.updated シグナル)
  API-->>A: 200 OK (マスク済み MatchView + 新規 events[])
  Redis-->>WS: match.updated シグナル受信
  WS-->>A: WS Signal { type: "match.updated", version, lastEventSeq, phase }
  WS-->>B: WS Signal { type: "match.updated", version, lastEventSeq, phase }
  Note over A: version 反映済みのため GET スキップ
  Note over B: signal.version > localVersion を検知
  B->>API: GET /api/matches/:id/state?sinceEventSeq=<lastSeq>
  API->>Redis: GET match:{id}:state & events (> lastSeq)
  API-->>B: 200 OK (マスク済み MatchView + 未取得 events[])
  B->>B: events[] を順次アニメーション・VFX 再生
```

### 3.3 WebSocket チャネル & シグナルスキーマ

| エンドポイント | 用途 | 認証 |
|---|---|---|
| `/ws/rooms/:roomId` | 合言葉ルームの待機ロビー・設定変更・メンバー増減・開始通知 | ゲスト Cookie / Authentik |
| `/ws/matches/:matchId` | 進行中マッチの状態更新・フェーズ遷移・タイマー更新・終了通知 | 参加者（または観戦許可時） |
| `/ws/tournaments/:tournamentId` | トーナメント参加・ブラケット更新・試合結果・完了通知 | 全員（閲覧含む） |

配信シグナル（サーバー → クライアント）:

```ts
type WsSignal =
  | {
      type: "room.updated";
      roomId: string;
      version: number;
      status: "waiting" | "starting" | "playing" | "closed";
      timestamp: string;
    }
  | {
      type: "match.updated";
      matchId: string;
      version: number;
      lastEventSeq: number;
      phase:
        | "turn_start"
        | "action_select"
        | "target_resolve"
        | "defense_prompt"
        | "resolution"
        | "turn_end"
        | "finished";
      timestamp: string;
    }
  | {
      type: "tournament.updated";
      tournamentId: string;
      version: number;
      status: "open" | "running" | "finished";
      timestamp: string;
    }
  | { type: "pong"; timestamp: string };
```

クライアント → サーバー送信は `{ type: "ping" }` のみ（状態変更コマンドは必ず REST API 経由）。ハートビート間隔は `WS_HEARTBEAT_INTERVAL_MS`、アイドル切断は `WS_IDLE_TIMEOUT_MS` で制御する。

### 3.4 REST API エンドポイント概要

| カテゴリ | メソッド・パス | 概要 |
|---|---|---|
| Health / Config | `GET /healthz` / `GET /readyz` | Liveness / Readiness（DB・Redis 疎通確認） |
| | `GET /api/config/public` | フロント向け非機密設定（ゲーム既定値・バランス上限・認証有効状態） |
| Auth | `POST /api/auth/guest` | ゲストセッション発行（署名付き `HttpOnly` Cookie） |
| | `GET /api/auth/login` / `GET /api/auth/callback` | Authentik OIDC (Authorization Code + PKCE) |
| | `POST /api/auth/logout` / `GET /api/auth/me` | ログアウト / 現在ユーザー・権限情報取得 |
| Rooms | `POST /api/rooms` | 合言葉ルーム作成（ルールセット指定・`allowExceptionCards` 等） |
| | `POST /api/rooms/join` | 合言葉でルーム参加 |
| | `GET /api/rooms/:roomId` / `PATCH /api/rooms/:roomId` | ルーム情報取得 / ホストによる設定更新 |
| | `POST /api/rooms/:roomId/ready` / `POST /api/rooms/:roomId/start` | 準備完了切替 / マッチ開始 |
| Matches | `POST /api/matches/practice` | 練習（CPU 対戦）開始 |
| | `GET /api/matches/:matchId/state?sinceEventSeq=N` | マスク済み最新盤面 + 差分イベント同期 |
| | `POST /api/matches/:matchId/actions` | 行動提出（`Idempotency-Key` ヘッダ + `expectedVersion` 必須） |
| | `POST /api/matches/:matchId/defenses` | 防御・弾き・反射選択（同上） |
| | `POST /api/matches/:matchId/leave` | 降参・離脱 |
| Cards | `GET /api/cards` / `GET /api/cards/:id` | カード一覧・詳細（公式 + 公開/自分作） |
| | `POST /api/cards` / `PATCH /api/cards/:id` | カード作成・更新（Authentik 限定・リビジョン追加） |
| | `GET /api/cards/:id/revisions` | 過去リビジョン一覧 |
| Editor | `GET /api/editor/catalog` | 利用可能ノード・VFX パーツ・バランス定数一覧 |
| | `POST /api/editor/validate` | IR スキーマ検証・DAG 閉路チェック |
| | `POST /api/editor/evaluate-balance` | パワーバジェット・80%上限・例外枠判定 |
| | `POST /api/editor/simulate` | 仮想盤面 N 回シミュレーション（平均与ダメ・発動率） |
| AI | `POST /api/ai/chat` | LiteLLM 常駐エージェント対話（SSE ストリーミング + Tool Calling） |
| Assets | `POST /api/assets/upload` | 画像アップロード（検証 → WebP 化 → SeaweedFS 保存） |
| | `GET /api/assets/:assetId` | 画像配信（キャッシュヘッダ付きプロキシ / 署名 URL） |
| Tournaments | `GET /api/tournaments` / `POST /api/tournaments` | 大会一覧 / 作成（Authentik 限定） |
| | `GET /api/tournaments/:id` / `POST /api/tournaments/:id/join` | 大会詳細 / 参加（Authentik 限定） |
| | `GET /api/rankings` | ランキング集計結果取得 |

### 3.5 同時実行制御 & 冪等性

- 行動系 `POST` は **Redis 分散ロック**（`match:{id}:lock`）で直列化する。
- `Idempotency-Key` ヘッダ（クライアント生成 UUID）を Redis（`match:{id}:idempotency:{key}`）に短期間キャッシュし、通信リトライ時の二重適用を防ぐ。
- `expectedVersion` が最新状態と一致しない場合は `409 Conflict` を返し、クライアントは即座に `GET /state?sinceEventSeq=<lastSeq>` で再同期する。

---

## 4. 認証・認可マトリクス

| 機能領域 | ゲスト（署名付き `HttpOnly` Cookie / Redis） | Authentik 登録ユーザー（OIDC / PostgreSQL） |
|---|---|---|
| **練習（CPU 対戦）** | 可（公式カード + 一時設定） | 可（自作カード試運転含む） |
| **オンライン（合言葉ルーム）** | 可（参加・対戦） | 可（作成・カスタムルール適用） |
| **トーナメント & ランキング** | 閲覧のみ（参加・作成不可） | **可（作成・参加・ランキング永続化）** |
| **エディタ（ノード + AI + 画像）** | **不可**（Authentik ログイン誘導） | **可（限定機能・DB 永続化）** |
| **設定（アカウント）** | 表示名など一時設定 | プロフィール・アバター・Authentik 連携情報 |

セキュリティ原則:
- ゲスト Cookie は `HttpOnly; SameSite=Lax; Secure`（ローカル HTTP 開発時は `NODE_ENV` で調整）＋ `SESSION_SIGNING_SECRET` で HMAC 署名。
- Authentik OIDC は **Authorization Code + PKCE (`S256`)** と `state` / `nonce` 検証を必須とする。
- `AUTH_DEV_MOCK_ENABLED` / `AI_DEV_MOCK_ENABLED` は既定値 `false` とし、`NODE_ENV=production` では `true` を起動エラーとして拒否する。

---

## 5. SeaweedFS 画像アップロードパイプライン

1. **認証チェック**: Authentik ログイン済みユーザーのみ許可（ゲストは `403`）。
2. **容量制限**: `UPLOAD_MAX_BYTES`（既定 5MB）超過を即拒否。
3. **マジックバイト検証**: 拡張子・`Content-Type` を信用せず、実データ先頭バイトで PNG / JPEG / WebP / GIF を検証。
4. **再エンコード & EXIF 除去**: サーバー側で `UPLOAD_MAX_DIMENSION`（既定 1024px）以内にリサイズし、**WebP に再エンコードしてメタデータを完全除去**。
5. **SeaweedFS 保存**: `@aws-sdk/client-s3`（`forcePathStyle: true`）で `S3_BUCKET` に PUT。
6. **配信**: `GET /api/assets/:assetId` から `Content-Type: image/webp`、`X-Content-Type-Options: nosniff`、`Cache-Control: public, max-age=31536000, immutable` で配信。

---

## 6. 環境変数ドリブン設定カタログ（ハードコード禁止）

### 6.1 設定の優先順位 & バリデーション

1. **環境変数（ENV）**: デプロイ環境ごとの既定値とシステム全体のハード上限を定義する。
2. **DB `rulesets`**: ルーム・トーナメントごとの上書き値（未指定項目は ENV 既定値にフォールバック）。
3. **起動時フェイルファスト**: `apps/server/src/config/env.ts` で Zod 検証を実行し、不正な値・必須シークレット欠落時は起動時に明確なエラーで停止する。
4. **フロントエンド公開**: 非機密のゲーム既定値・バランス上限・機能フラグのみ `GET /api/config/public` でフロントに渡し、フロント側にも数値をハードコードしない。

### 6.2 環境変数一覧

#### アプリケーション / サーバー

| 変数名 | 既定値 | Helm 分類 | 説明 |
|---|---|---|---|
| `NODE_ENV` | `production` | ConfigMap | `development` / `test` / `production` |
| `PORT` | `3000` | ConfigMap | Hono リスンポート |
| `APP_BASE_URL` | `http://localhost:3000` | ConfigMap | 外部公開ベース URL |
| `LOG_LEVEL` | `info` | ConfigMap | `debug` / `info` / `warn` / `error` |
| `CORS_ORIGIN` | （空=同一オリジン） | ConfigMap | 分離開発時の許可オリジン |

#### データストア（PostgreSQL / Redis / SeaweedFS）

| 変数名 | 既定値 | Helm 分類 | 説明 |
|---|---|---|---|
| `DATABASE_URL` | （必須） | **Secret** | PostgreSQL 接続文字列 |
| `REDIS_URL` | （必須） | **Secret** | Redis 接続文字列 |
| `S3_ENDPOINT` | （必須） | ConfigMap | SeaweedFS S3 ゲートウェイ URL |
| `S3_REGION` | `us-east-1` | ConfigMap | S3 SDK 互換リージョン指定 |
| `S3_BUCKET` | `s4sa-field` | ConfigMap | 画像格納バケット名 |
| `S3_FORCE_PATH_STYLE` | `true` | ConfigMap | SeaweedFS 互換のため `true` 推奨 |
| `S3_ACCESS_KEY_ID` | （必須） | **Secret** | SeaweedFS S3 アクセスキー |
| `S3_SECRET_ACCESS_KEY` | （必須） | **Secret** | SeaweedFS S3 シークレットキー |

#### 認証（ゲスト Cookie / Authentik OIDC）

| 変数名 | 既定値 | Helm 分類 | 説明 |
|---|---|---|---|
| `SESSION_SIGNING_SECRET` | （必須・32文字以上） | **Secret** | Cookie / セッション署名秘密鍵 |
| `GUEST_SESSION_TTL_SEC` | `604800` | ConfigMap | ゲストセッション有効期間（秒・既定 7 日） |
| `AUTHENTIK_ISSUER_URL` | （必須*） | ConfigMap | Authentik OIDC Issuer URL |
| `AUTHENTIK_CLIENT_ID` | （必須*） | ConfigMap | Authentik OIDC Client ID |
| `AUTHENTIK_CLIENT_SECRET` | （必須*） | **Secret** | Authentik OIDC Client Secret |
| `AUTHENTIK_REDIRECT_URI` | （必須*） | ConfigMap | コールバック URL（`/api/auth/callback`） |
| `AUTH_DEV_MOCK_ENABLED` | `false` | ConfigMap | 開発用モック認証（`production` では禁止） |

#### AI エージェント（LiteLLM / OpenAI 互換 API）

| 変数名 | 既定値 | Helm 分類 | 説明 |
|---|---|---|---|
| `LITELLM_BASE_URL` | （必須*） | ConfigMap | LiteLLM OpenAI 互換ベース URL |
| `LITELLM_API_KEY` | （必須*） | **Secret** | LiteLLM API キー |
| `LITELLM_MODEL` | （必須*） | ConfigMap | 使用モデル名 |
| `LITELLM_TIMEOUT_MS` | `30000` | ConfigMap | API タイムアウト（ミリ秒） |
| `LITELLM_MAX_TOKENS` | `2048` | ConfigMap | 1 応答あたり最大トークン数 |
| `AI_RATE_LIMIT_PER_MIN` | `20` | ConfigMap | ユーザー単位の AI 呼び出し上限/分 |
| `AI_DEV_MOCK_ENABLED` | `false` | ConfigMap | 開発用モック AI（`production` では禁止） |

#### ゲーム初期値 & エンジンガードレール

| 変数名 | 既定値 | Helm 分類 | 説明 |
|---|---|---|---|
| `GAME_DEFAULT_HP` | `40` | ConfigMap | 既定初期 HP |
| `GAME_MAX_HP_CAP` | `99` | ConfigMap | システム全体の最大 HP 上限 |
| `GAME_DEFAULT_MP` | `10` | ConfigMap | 既定初期 MP |
| `GAME_MAX_MP_CAP` | `99` | ConfigMap | システム全体の最大 MP 上限 |
| `GAME_DEFAULT_GOLD` | `20` | ConfigMap | 既定初期所持金（¥） |
| `GAME_INITIAL_HAND_SIZE` | `6` | ConfigMap | 初期手札枚数 |
| `GAME_MAX_HAND_SIZE` | `9` | ConfigMap | 手札上限枚数 |
| `GAME_MAX_PLAYERS` | `8` | ConfigMap | 1 マッチ最大参加人数 |
| `GAME_TURN_TIMEOUT_SEC` | `45` | ConfigMap | 行動選択タイムアウト（秒） |
| `GAME_DEFENSE_TIMEOUT_SEC` | `20` | ConfigMap | 防御選択タイムアウト（秒） |
| `GAME_ALLOW_EXCEPTION_CARDS_DEFAULT` | `true` | ConfigMap | ルーム既定の例外枠カード許可 |
| `GAME_ENGINE_MAX_STEPS` | `64` | ConfigMap | 1 アクション最大ノード評価ステップ数 |
| `GAME_ENGINE_MAX_CHAIN_DEPTH` | `8` | ConfigMap | イベント連鎖の最大深度 |

#### バランスガードレール

| 変数名 | 既定値 | Helm 分類 | 説明 |
|---|---|---|---|
| `BALANCE_STANDARD_HP_RATIO_CAP` | `0.80` | ConfigMap | 通常枠の基準上限 HP に対する最大比率 |
| `BALANCE_MAX_STANDARD_POWER` | `24` | ConfigMap | 通常枠の最大許容 `NetPower` |
| `BALANCE_EXCEPTION_MAX_PROC_RATE` | `0.20` | ConfigMap | 例外枠の最大発動確率 |
| `BALANCE_EXCEPTION_MIN_COST` | `12` | ConfigMap | 例外枠の最低必須コスト |
| `BALANCE_EXCEPTION_MAX_DRAW_WEIGHT` | `10` | ConfigMap | 例外枠の最大ドロー出現重み |

#### アップロード & WebSocket

| 変数名 | 既定値 | Helm 分類 | 説明 |
|---|---|---|---|
| `UPLOAD_MAX_BYTES` | `5242880` | ConfigMap | 画像最大バイト数（既定 5MB） |
| `UPLOAD_MAX_DIMENSION` | `1024` | ConfigMap | WebP 変換時の最大辺長（px） |
| `WS_HEARTBEAT_INTERVAL_MS` | `25000` | ConfigMap | WS サーバー/クライアント ping 間隔 |
| `WS_IDLE_TIMEOUT_MS` | `90000` | ConfigMap | WS アイドル切断タイムアウト |

`*` モックフラグが `false` の場合に必須。

### 6.3 Helm Chart (`charts/s4sa-field/`) 外部化方針

本番環境でイメージ再ビルドなしに値を変更できるよう、以下の構成を厳守する:

- **ConfigMap テンプレート**: 非機密項目をすべて `values.yaml` の `config.*` から生成し、Deployment へ `envFrom` で注入。
- **Secret テンプレート**: 機密項目は `secret.existingSecret`（External Secrets / Sealed Secrets 等の既存 Secret 参照）を優先サポートし、未指定時は `secret.data` から生成。
- **`extraEnv` / `extraEnvFrom`**: 将来の追加環境変数やサイドカー連携のため、`values.yaml` にエスケープハッチを常備する。
- **Rollout 連携**: ConfigMap / Secret の checksum アノテーションを Pod テンプレートに付与し、`helm upgrade` 時に安全にローリングアップデートされるようにする。
- **ハードコード禁止**: Chart テンプレート内に数値や URL を直接書かない。
