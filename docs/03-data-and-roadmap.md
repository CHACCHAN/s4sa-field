# S4SA Field データ設計 & 段階的実装ロードマップ

本ドキュメントは、**S4SA Field** の PostgreSQL スキーマ（Drizzle ORM）、Redis キー設計、SeaweedFS オブジェクト規約、および MVP から本番 k3s 展開までの段階的実装ロードマップを定義する。

関連ドキュメント:
- [アーキテクチャ & 通信・設定仕様](./01-architecture.md)
- [ゲームルール & ノードグラフ IR 仕様](./02-game-and-ir-spec.md)

---

## 1. PostgreSQL スキーマ設計（Drizzle ORM）

### 1.1 ER 概要

```mermaid
erDiagram
  users ||--o{ assets : "owns"
  users ||--o{ cards : "authors"
  cards ||--o{ card_revisions : "versions"
  assets ||--o{ cards : "card_image"
  assets ||--o{ users : "avatar"
  users ||--o{ rulesets : "creates"
  users ||--o{ tournaments : "hosts"
  rulesets ||--o{ tournaments : "rules"
  tournaments ||--o{ tournament_participants : "has"
  tournaments ||--o{ tournament_matches : "schedules"
  users ||--o{ tournament_participants : "joins"
  users ||--o{ rankings : "ranks"
```

### 1.2 テーブル定義

#### `users`（Authentik 登録ユーザー）

| カラム | 型 | 制約 / 備考 |
|---|---|---|
| `id` | `uuid` | PK |
| `authentik_sub` | `text` | UNIQUE NOT NULL（OIDC `sub`） |
| `display_name` | `text` | NOT NULL |
| `avatar_asset_id` | `uuid` | FK → `assets.id` NULLABLE |
| `role` | `text` | NOT NULL DEFAULT `'player'`（`player` / `admin`） |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

#### `assets`（SeaweedFS 管理メタデータ）

| カラム | 型 | 制約 / 備考 |
|---|---|---|
| `id` | `uuid` | PK |
| `owner_id` | `uuid` | FK → `users.id` NULLABLE（公式は NULL） |
| `object_key` | `text` | UNIQUE NOT NULL |
| `kind` | `text` | NOT NULL（`card_image` / `avatar` / `official`） |
| `mime_type` | `text` | NOT NULL DEFAULT `'image/webp'` |
| `size_bytes` | `integer` | NOT NULL |
| `width` / `height` | `integer` | NOT NULL |
| `sha256` | `text` | NOT NULL（重複検知・キャッシュ用） |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

#### `cards`（カード本体・最新メタ情報）

| カラム | 型 | 制約 / 備考 |
|---|---|---|
| `id` | `uuid` | PK |
| `author_id` | `uuid` | FK → `users.id` NULLABLE（公式は NULL） |
| `is_official` | `boolean` | NOT NULL DEFAULT `false` |
| `name` | `text` | NOT NULL |
| `description` | `text` | NOT NULL DEFAULT `''` |
| `category` | `text` | NOT NULL（`weapon` / `armor` / `miracle` / `item` / `status`） |
| `element` | `text` | NOT NULL DEFAULT `'none'` |
| `tier` | `text` | NOT NULL（`standard` / `exception`） |
| `cost_mp` | `integer` | NOT NULL DEFAULT `0` |
| `cost_gold` | `integer` | NOT NULL DEFAULT `0` |
| `draw_weight` | `integer` | NOT NULL |
| `balance_score` | `numeric(6,2)` | NOT NULL |
| `image_asset_id` | `uuid` | FK → `assets.id` NULLABLE |
| `current_revision_id` | `uuid` | FK → `card_revisions.id` NULLABLE |
| `status` | `text` | NOT NULL DEFAULT `'draft'`（`published` = 公式カード / `draft`・`archived` = 山札の外）。API から作ると `published` |
| `created_at` / `updated_at` | `timestamptz` | NOT NULL |

推奨インデックス: `(status, is_official, tier)`, `(author_id, updated_at DESC)`

#### `card_revisions`（IR & VFX 不変リビジョン履歴）

| カラム | 型 | 制約 / 備考 |
|---|---|---|
| `id` | `uuid` | PK |
| `card_id` | `uuid` | FK → `cards.id` ON DELETE CASCADE |
| `revision_no` | `integer` | NOT NULL（UNIQUE `(card_id, revision_no)`） |
| `ir_version` | `integer` | NOT NULL DEFAULT `1` |
| `effect_graph` | `jsonb` | NOT NULL（`EffectGraphV1`） |
| `vfx_preset` | `jsonb` | NOT NULL（`VfxPresetV1`） |
| `balance_report` | `jsonb` | NOT NULL（判定根拠・上限チェック結果） |
| `created_by` | `uuid` | FK → `users.id` NULLABLE |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

#### `rulesets`（対戦ルール設定）

| カラム | 型 | 制約 / 備考 |
|---|---|---|
| `id` | `uuid` | PK |
| `owner_id` | `uuid` | FK → `users.id` NULLABLE（公式は NULL） |
| `name` | `text` | NOT NULL |
| `is_official` | `boolean` | NOT NULL DEFAULT `false` |
| `config` | `jsonb` | NOT NULL（HP/MP/¥・手札・`allowExceptionCards`・許可カードパック等。未指定項目は環境変数既定値へフォールバック） |
| `created_at` / `updated_at` | `timestamptz` | NOT NULL |

#### `tournaments` / `tournament_participants` / `tournament_matches`

- **`tournaments`**: `id`, `host_id` (FK `users.id`), `ruleset_id` (FK `rulesets.id`), `name`, `format` (`single_elimination` / `round_robin`), `max_players`, `status` (`open` / `running` / `finished`), `started_at`, `finished_at`, `created_at`
- **`tournament_participants`**: `tournament_id` (FK), `user_id` (FK), `seed`, `eliminated_round`, `final_rank`, `joined_at` — PK `(tournament_id, user_id)`
- **`tournament_matches`**: `id`, `tournament_id` (FK), `round_no`, `bracket_slot`, `match_ref_id` (nullable), `player_ids` (`jsonb`), `winner_id` (FK `users.id` nullable), `status` (`pending` / `playing` / `finished`), `updated_at`

#### `match_logs`（終了マッチの永続ログ & リプレイ用）

| カラム | 型 | 制約 / 備考 |
|---|---|---|
| `id` | `uuid` | PK |
| `mode` | `text` | NOT NULL（`practice` / `online` / `tournament`） |
| `ruleset_snapshot` | `jsonb` | NOT NULL |
| `prng_seed` | `bigint` | NOT NULL |
| `participants` | `jsonb` | NOT NULL（userId / guestId / displayName / finalHp / rank） |
| `winner_ref` | `text` | NULLABLE |
| `turn_count` | `integer` | NOT NULL |
| `events_summary` | `jsonb` | NOT NULL（リプレイ・統計用） |
| `started_at` / `finished_at` | `timestamptz` | NOT NULL |

#### `rankings`（集計ランキング）

| カラム | 型 | 制約 / 備考 |
|---|---|---|
| `user_id` | `uuid` | PK / FK → `users.id` |
| `season` | `text` | PK（例: `'all'`, `'2026-Q4'`） |
| `rating` | `integer` | NOT NULL DEFAULT `1500` |
| `wins` / `losses` / `draws` | `integer` | NOT NULL DEFAULT `0` |
| `tournament_wins` | `integer` | NOT NULL DEFAULT `0` |
| `updated_at` | `timestamptz` | NOT NULL |

推奨インデックス: `(season, rating DESC)`

### 1.3 マッチ中の不変スナップショット戦略

- 試合開始時、使用対象カードの **`card_revisions` スナップショット一式を Redis の `match:{id}:state` 内に固定保持** する。
- これにより、対戦の最中に開発アップデートやユーザーによるカード編集が走っても、進行中マッチの整合性が一切崩れない。
- `ir_version` フィールドにより、将来のアプリ更新後も PostgreSQL 内の過去リビジョンをマイグレーションまたは互換インタプリタで安全に継続利用できる。

---

## 2. Redis キー設計 & TTL / Pub/Sub

| キー / チャネル | 型 | TTL | 用途 |
|---|---|---|---|
| `session:guest:{id}` | String (JSON) | `GUEST_SESSION_TTL_SEC` | ゲストセッション情報・表示名 |
| `session:auth:{id}` | String (JSON) | OIDC トークン準拠 | Authentik 認証済みセッション |
| `room:pass:{hash}` | String (JSON) | 6 時間（更新延長） | 合言葉ハッシュ → `roomId` 引当 |
| `room:{id}:state` | String (JSON) | 6 時間 | 待機ルーム設定・参加者・準備状態・`version` |
| `match:{id}:state` | String (JSON) | 4 時間 | 進行中 `MatchState`・固定カード IR スナップショット・`version` |
| `match:{id}:events` | List (JSON) | 4 時間 | 連番付き `BattleEvent[]`（`sinceEventSeq` 差分取得用） |
| `match:{id}:lock` | String | 5 秒 | REST 行動処理の分散ロック |
| `match:{id}:idempotency:{key}` | String (JSON) | 2 分 | `Idempotency-Key` 二重送信防止キャッシュ |
| `match:{id}:timer` | String (ZSET 等) | 4 時間 | ターン / 防御タイムアウト監視 |
| `pubsub:room:{id}` | Pub/Sub | - | `room.updated` 軽量シグナル中継 |
| `pubsub:match:{id}` | Pub/Sub | - | `match.updated` 軽量シグナル中継 |
| `pubsub:tournament:{id}` | Pub/Sub | - | `tournament.updated` 軽量シグナル中継 |

---

## 3. SeaweedFS バケット & オブジェクトキー規約

バケット名は環境変数 `S3_BUCKET`（既定 `s4sa-field`）で指定し、`@aws-sdk/client-s3`（`forcePathStyle: true`）でアクセスする。

```text
s3://{S3_BUCKET}/
├── official/{slug}.webp                # 公式カード / アイコン
├── cards/{userId}/{assetId}.webp       # ユーザー持参カード画像（WebP 再エンコード済み）
└── avatars/{userId}/{assetId}.webp     # ユーザーアバター画像
```

---

## 4. 段階的実装ロードマップ（Phase 1 〜 Phase 5）

| Phase | ゴール | 主な成果物 | 完了確認基準 |
|---|---|---|---|
| **Phase 1** | 基盤・環境変数設定・認証・5 画面シェル | Bun Workspaces / `biome.json` / `Dockerfile` / `compose.yaml` / `env.ts` / Drizzle マイグレーション / Authentik OIDC + ゲスト Cookie / `/healthz`・`/readyz`・`/api/config/public` / 5 画面ナビゲーション | `docker compose up -d --build` で全サービス起動、ヘルスチェック緑、ゲスト・Authentik 認証と権限ガード動作 |
| **Phase 2** | プラグイン式エンジン & 練習（CPU 対戦） | `packages/shared/{ir,vfx,engine,balance,presets}` / 公式カード 30〜40 枚（武器・防具・奇跡・雑貨・状態異常・**挑発/隠密**・**例外枠**を同一 IR 実装）/ Canvas VFX 描画 / CPU AI / 練習モード画面 | `bun test` でエンジン決定論・挑発リダイレクト・80% キャップ・例外枠判定が全緑、ブラウザで CPU 対戦完走 |
| **Phase 3** | オンライン合言葉対戦（WS Signal + REST Sync） | 合言葉ルーム作成/参加 / Redis 状態・ロック・冪等性・タイマー / `WS Signal + REST GET` 差分同期 / 1v1・多人数 FFA・チーム戦 | 複数ブラウザで合言葉マッチ、切断→再接続で完全同期、手札秘匿確認、二重送信が安全に弾かれる |
| **Phase 4** | ビジュアルエディタ & LLM エージェント & 画像 | Authentik 限定 `@xyflow/react` ノードエディタ / ライブ VFX プレビュー / バランスメーター / LiteLLM Tool Calling (SSE) + 差分適用・Undo / SeaweedFS 画像アップロード | エディタでノード配線→試運転→DB 保存→練習で即使用、AI 提案の適用/Undo、画像 WebP 保存・表示 |
| **Phase 5** | トーナメント・ランキング & k3s Helm Chart | 大会作成/参加/ブラケット進行/ランキング集計 / `charts/s4sa-field/` Helm Chart（ConfigMap / Secret / `existingSecret` / `extraEnv`）/ E2E 検証 | `helm template` / `helm lint` 合格、ハードコードなし確認、全フロー通し E2E 完了 |

---

## 5. 次セッションへの引き継ぎメモ（Phase 1 開始手順）

1. **Dev Container 内（`/s4sa-field`）で新しい会話を開始**する（`run_command` の作業ディレクトリが `/s4sa-field` になるようにするため）。
2. 新しい会話の最初に、本 `docs/` の 3 ファイルを読ませたうえで「**Phase 1 の実装を開始して**」と指示する。
3. Phase 1 開始前に用意しておくとスムーズな環境値（`.env` 用・コミット対象外）:
   - 稼働中 Authentik の `AUTHENTIK_ISSUER_URL` / `AUTHENTIK_CLIENT_ID` / `AUTHENTIK_CLIENT_SECRET` / `AUTHENTIK_REDIRECT_URI`
   - 稼働中 LiteLLM の `LITELLM_BASE_URL` / `LITELLM_API_KEY` / `LITELLM_MODEL`
   - `compose.yaml` 内の PostgreSQL / Redis / SeaweedFS 接続情報は開発用デフォルトを自動構成する。
