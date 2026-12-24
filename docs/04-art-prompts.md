# 画像の入れ方と、まだ要る絵

カードの絵は、512×512の色刷りで1枚ずつ用意する。属性ごとの地の色、光る輪、うすい格子、中央に主題を1つ、という形でそろえる。

まだ無い画像は線画か古い銅版画で表示されるため、**1枚ずつ足しても画面は崩れない**。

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
| `apps/web/src/assets/art/` | 画面に配る絵。カードと出来事は色刷りのAVIF（512と256の2つ）、肖像と情景は点描のWebP |
| `…/waiting/` | まだ使う場面の無い絵。画面には配られない |

書き出しの設定を変えたときは、元絵からすべて作り直せる。

```bash
bun run art:import --all
```

届いた絵の名前と、使うカードの対応は `apps/server/scripts/import-art.ts` の `ALIASES` にある。

## そろえるコツ

- **主題は中央に。** カードは左上に属性の印が重なり、図鑑では左右が少し切れる。四隅に大事なものを置かない。
- **地の色は属性に合わせる。** 火＝赤、水＝青、木＝緑、土＝茶、光＝金、闇＝紫、無＝灰か生成り。
- **文字が入ったら作り直す。** カード名はアプリ側で表示する。

## まだ色刷りの無いカード

「線画」は絵が1枚も無いもの、「銅版画」は古い絵を点描で出しているもの。

| カード | ファイル名 | 属性 | いまの絵 |
|---|---|---|---|
| 狩人の短刀 | `hunting-knife.png` | 無 | 線画 |
| 鉄の剣 | `iron-sword.png` | 無 | 銅版画 |
| 青銅の戦棍 | `bronze-mace.png` | 無 | 線画 |
| 騎士の大槍 | `knight-lance.png` | 無 | 線画 |
| 呪いの戦斧 | `cursed-axe.png` | 無 | 銅版画 |
| 紅蓮の刃 | `fire-blade.png` | 火 | 銅版画 |
| 蒼水の槍 | `aqua-lance.png` | 水 | 銅版画 |
| 翠風の鞭 | `gale-whip.png` | 木 | 銅版画 |
| 眠りの鎌 | `dream-sickle.png` | 木 | 線画 |
| 大地の槌 | `terra-hammer.png` | 土 | 銅版画 |
| 聖光のレイピア | `holy-rapier.png` | 光 | 銅版画 |
| 黎明のハルバード | `dawn-halberd.png` | 光 | 銅版画 |
| 闇影の短剣 | `shadow-dagger.png` | 闇 | 銅版画 |
| 磨き砥石 | `whetstone.png` | 無 | 線画 |
| 戦の太鼓 | `war-drum.png` | 無 | 線画 |
| 炎熱の槍 | `blaze-spear.png` | 火 | 銅版画 |
| 氷結の弓 | `frost-bow.png` | 水 | 銅版画 |
| 樹精の杖 | `wood-staff.png` | 木 | 銅版画 |
| 矢の雨 | `arrow-rain.png` | 無 | 線画 |
| 古びた投石機 | `catapult.png` | 土 | 線画 |
| 偵察の巻物 | `scout-scroll.png` | 木 | 銅版画 |
| 挑発の旗印 | `taunt-banner.png` | 土 | 銅版画 |
| 隠密の煙幕 | `stealth-mist.png` | 闇 | 銅版画 |
| 生命の共有 | `soul-link.png` | 光 | 銅版画 |
| 昇天弓 | `ascension-bow.png` | 光 | 銅版画 |
| 神罰の宣告 | `divine-verdict.png` | 光 | 銅版画 |

## 対戦相手（3:5、推奨1024×1700以上）

顔が上から3分の1あたりに来ると、きれいに収まる。取り込むと点描になるので、線のはっきりした白黒に近い絵が向く。

### 天秤の賢者 — `balanced.png`

```text
Half-length portrait, facing the viewer. A calm elderly sage in long layered robes holding a small pair of scales at chest height, eyes closed, an astrolabe halo behind the head. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: deep slate blue (#386a8c) and pale foam white on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 3:5.
```

### 焔の騎士 — `aggressive.png`

```text
Half-length portrait, facing the viewer. A knight in scorched armour without a helmet, short windswept hair, greatsword over one shoulder, a mantle of flame, fierce direct gaze. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: terracotta red (#b8492b) and soot black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 3:5.
```

### 霧の道化 — `tactical.png`

```text
Half-length portrait, facing the viewer. A slender jester in a diamond-patterned costume, holding a smiling theatre mask in front of the face, body fading into mist from the waist down. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: dusky violet (#5d4a78) and ink black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 3:5.
```

## 場面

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
