# 画像の入れ方

カードの絵は、512×512の色刷りで1枚ずつ用意する。属性ごとの地の色、光る輪、うすい格子、中央に主題を1つ、という形でそろえる。

標準カードと出来事の絵は、すべてそろっている。新しいカードを足したときは、絵が届くまで線画で表示される。

## 入れ方

1. 画像をリポジトリ直下の `art-inbox/` に置く。PNG・JPEG・WebP・AVIFが使える。名前は `armor_22_mirror_shield.png`（種類_番号_名前）でも、`mirror-cloak.png`（置き場所の名前）でもよい。
2. 次を実行する。切り抜き、縮小、軽い形式への変換まで行い、足りない画像の一覧も出る。

```bash
bun run art:import
```

3. 増えたファイルをコミットする。

| 置き場所 | 中身 |
|---|---|
| `art-inbox/` | 受け取ったままの画像。Gitには含めない |
| `apps/web/art/` | 元絵（WebP）。書き出しをやり直すときに使う |
| `apps/web/src/assets/art/` | 画面に配る絵。カードと出来事は色刷りのAVIF（512と256の2つ）、情景は点描のWebP |
| `…/waiting/` | まだカードになっていない絵。取り込んだときに自動でできる。画面には配られない |

書き出しの設定を変えたときは、元絵からすべて作り直せる。

```bash
bun run art:import --all
```

届いた絵の名前と、使うカードの対応は `apps/server/scripts/import-art.ts` の `ALIASES` にある。

## そろえるコツ

- **主題は中央に。** カードは左上に属性の印が重なり、図鑑では左右が少し切れる。四隅に大事なものを置かない。
- **地の色は属性に合わせる。** 火＝赤、水＝青、木＝緑、土＝茶、光＝金、闇＝紫、無＝灰か生成り。
- **文字が入ったら作り直す。** カード名はアプリ側で表示する。

## 場面

取り込むと点描になるので、線のはっきりした白黒に近い絵が向く。

### 工房（ログイン前の案内） — `workshop.png`

```text
An alchemist's workshop at night, a tall arched window with stars, a wooden desk with blank cards, brushes, pigments and an open flask, one candle, no people. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 3:4.
```

### オンラインの入口 — `online.png`

```text
A tall stone doorway standing alone on a hill at night, slightly open with warm light inside, several small lanterns approaching from different paths. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: dusky violet (#5d4a78) and ink black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 3:5.
```

### 大会 — `tournament.png`

```text
A circular ancient arena seen from above at dusk, empty seats, a sun and moon mosaic on the floor, long banners without any emblem. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: ochre brown (#8a662f) and stone grey on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 勝利の画面 — `victory.png`

```text
A laurel wreath encircling a radiant sun, two crossed swords below it, falling petals. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 敗北の画面 — `defeat.png`

```text
A broken sword planted in snow beneath a thin waning moon, a single snuffed candle beside it, quiet and dignified. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: dusky violet (#5d4a78) and ink black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 対戦の盤面 — `table.png`

文字と演出が上に載るため、暗く、中央を空けた絵にする。これだけは配色の向きが逆（暗い地に淡い線）になる。

```text
A dark round divination table seen directly from above, a large celestial chart with zodiac rings and orbits engraved on its surface, almost empty centre, faint candlelight at the corners. Antique alchemical manuscript illustration, fine engraving linework in pale vellum colour on near-black (#1b1a18) ground, very low contrast, solemn and mysterious. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 16:9.
```
