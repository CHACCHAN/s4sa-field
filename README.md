# S4SA Field

カードを出し合って戦う、ブラウザの対戦カードゲームです。God Field と同じ流れで進みます。遊ぶ人がカードを作ると、そのカードはそのまま全員の山札に入ります。

- **あそぶ** — コンピューターとの練習と、合言葉で集まる友だちとの対戦（2〜8人、個人戦・チーム戦）
- **大会** — 勝ち抜き戦と総当たり戦、戦績のランキング
- **図鑑** — いま山札に入るカードの一覧
- **工房** — 絵と数字だけの「かんたん」と、効果を配線で組む「くわしい」。言葉で頼める助手つき

## 手元で動かす

[Dev Container](.devcontainer/devcontainer.json) で開くと、必要なものがそろいます。データベースなどは Compose で起動します。

1. 設定ファイルを用意する。ログインと助手を外部サービスなしで試すなら、`.env` の `AUTH_DEV_MOCK_ENABLED` と `AI_DEV_MOCK_ENABLED` を `true` にします。

```bash
cp .env.example .env
```

2. データベース、Redis、画像置き場を起動する。

```bash
docker compose up -d postgres redis seaweedfs
```

3. 依存パッケージを入れて、開発サーバーを起動する。

```bash
bun install
```

```bash
bun run dev
```

`http://localhost:5173` を開きます。`http://localhost:3000` は API と、`bun run build` で作った配信用の画面です。開発中に 3000 番を開くと、古い画面が出ることがあります。

## よく使うコマンド

| コマンド | すること |
|---|---|
| `bun run dev` | API と画面の開発サーバーを起動する |
| `bun test` | テストを実行する |
| `bun run typecheck` | 型を確かめる |
| `bun run check` | 書式と書き方を確かめる |
| `bun run build` | 配信用の画面を作る |
| `bun run db:generate` | データベースを読み書きするコードを作り直す。`bun run dev` では自動で行うので、起動せずにテストや型の確認だけをするときに使う |
| `bun run art:import` | `art-inbox/` の画像を取り込む |

## 本番に出す

`Dockerfile` と Helm Chart（`charts/s4sa-field`）を使います。設定はすべて環境変数で渡します。詳しくは[構成、通信、設定](docs/01-architecture.md#6-本番に出す)を見てください。

## 文書

- [ルールとカードの仕様](docs/02-game-and-ir-spec.md)
- [構成、通信、設定](docs/01-architecture.md)
- [保存するデータ](docs/03-data.md)
- [画像の入れ方と、まだ要る絵](docs/04-art-prompts.md)
- [見た目と言葉の決まり](docs/05-design.md)
