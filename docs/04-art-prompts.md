# 画像プロンプト集

標準カード64枚のうち36枚と、対戦相手3人、場面6枚の計45枚分です。残りの28枚は[末尾の一覧](#まだ絵の無いカード)にあり、カードの画風が決まってから書き足します。各ブロックはそのまま貼り付けて使えます。

まだ無い画像は線画で表示されるため、**1枚ずつ足しても画面は崩れません**。

## 入れ方

1. 生成した画像を、見出しにある名前（例: `iron-sword.png`）でリポジトリ直下の `art-inbox/` に置く。PNG・JPEG・WebP・AVIFが使えます。
2. 次を実行する。切り抜き、縮小、WebPへの変換まで行い、足りない画像の一覧も出ます。画面に合わせて使い分けるための、もう1つの版（`iron-sword.small.webp` など）も一緒に作ります。

```bash
bun run art:import
```

3. `apps/web/src/assets/art/` に増えた画像をコミットする。

`art-inbox/` はGitに含まれません。コマンドを使わず、`iron-sword.webp` のような名前で `apps/web/src/assets/art/cards/` に直接置いても表示されます。そのあと一度コマンドを実行すると、もう1つの版が補われます。

## 絵柄をそろえるコツ

- **最初に3枚だけ試す。** `iron-sword`、`flare-storm`、`balanced` で武器・景色・人物の調子を確かめてから残りを作ると、やり直しが減ります。
- **気に入った1枚を画風の見本にする。** 参照画像の機能があれば、以降すべてに同じ1枚を添えてください。プロンプトより効きます。
- **主題は中央に。** カードは左上に属性の印が重なり、対戦相手と場面は上がアーチ形に切れます。四隅に大事なものを置かないでください。
- **文字が入ったら作り直す。** カード名はアプリ側で表示します。
- 比率を指定できないツールでは、近い縦長で作れば中央を基準に切り抜かれます。

## 画風を変えたいとき

全プロンプト共通の画風は次の一文です。ファイル全体で置き換えれば、まとめて変えられます。

```text
Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space
```

代わりの案:

- 油彩寄り（重厚、絵画的）

```text
Renaissance oil painting on aged wood panel, soft chiaroscuro, muted earthen tones, thin gold leaf accents, one clear focal subject, symmetrical emblem-like composition, solemn and mysterious, generous dark empty space
```

- 木版寄り（力強い、小さく表示しても見やすい）

```text
Bold medieval woodcut print, thick carved black lines, two flat ink colours slightly misregistered, rough cream paper, one clear focal subject, symmetrical emblem-like composition, solemn and mysterious, generous empty space
```

## カード: 武器（4:5、推奨1024×1280以上）

### 鉄の剣 — `iron-sword.png`

```text
A plain, well-worn iron longsword standing upright, its point resting on a cracked stone, a thin halo of compass marks behind the blade. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: warm grey and iron black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 紅蓮の刃 — `fire-blade.png`

```text
A curved crimson blade opening like a lotus made of flame, thin venomous smoke coiling from its edge. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: terracotta red (#b8492b) and soot black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 蒼水の槍 — `aqua-lance.png`

```text
A slender lance formed from a single rising column of water, its tip frozen into a crystal point, cold mist drifting around it. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: deep slate blue (#386a8c) and pale foam white on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 翠風の鞭 — `gale-whip.png`

```text
A living vine whip caught mid-swing, tracing a wide spiral, leaves torn loose and dissolving into fog. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: moss green (#55753f) and bark brown on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 大地の槌 — `terra-hammer.png`

```text
A massive war hammer whose head is a carved block of layered bedrock, standing on its head as the ground splits beneath it. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: ochre brown (#8a662f) and stone grey on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 聖光のレイピア — `holy-rapier.png`

```text
A delicate rapier piercing cleanly through a floating steel shield, a narrow ray of light following the line of the blade. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 闇影の短剣 — `shadow-dagger.png`

```text
A short dagger emerging from its own long shadow, a sudden white starburst glinting at its tip. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: dusky violet (#5d4a78) and ink black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 呪いの戦斧 — `cursed-axe.png`

```text
A heavy double-bitted battle axe wrapped in thorned chains, the thorns turning inward toward the grip, a half-closed eye engraved on the blade. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: dusky violet (#5d4a78) and ink black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 氷結の弓 — `frost-bow.png`

```text
A tall bow carved from clear ice, drawn by no hand, a single icicle arrow nocked, snow crystals arranged like a star map. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: deep slate blue (#386a8c) and pale foam white on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 炎熱の槍 — `blaze-spear.png`

```text
A long spear burning along its entire length, even the grip aflame, embers rising in a vertical column. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: terracotta red (#b8492b) and soot black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 樹精の杖 — `wood-staff.png`

```text
A gnarled wooden staff still rooted in soil, new leaves and one white blossom growing from its crown, a small tree spirit face hidden in the bark. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: moss green (#55753f) and bark brown on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 黎明のハルバード — `dawn-halberd.png`

```text
A ceremonial halberd raised before a rising sun, the axe blade eclipsing the lower half of the solar disc, long straight rays. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

## カード: 防具（4:5、推奨1024×1280以上）

### 木の盾 — `wooden-shield.png`

```text
A round shield made from a single slice of an old tree trunk, growth rings visible, small sprouts along the rim. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: moss green (#55753f) and bark brown on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 鉄の鎧 — `iron-armor.png`

```text
An empty suit of iron plate armour, head and torso only, facing front, darkness inside the open visor. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: warm grey and iron black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 水紋の護り — `fire-ward.png`

```text
Concentric water ripples suspended vertically in the air like a round shield, a small flame dying at the centre. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: deep slate blue (#386a8c) and pale foam white on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 岩盤の盾 — `earth-aegis.png`

```text
A towering shield of rough stone slabs locked together like a wall, moss in the joints, a mountain ridge silhouette behind. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: ochre brown (#8a662f) and stone grey on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 光の結界 — `light-barrier.png`

```text
A translucent dome of overlapping thin golden circles protecting a single lit candle. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 鏡の羽衣 — `mirror-cloak.png`

```text
A flowing weightless robe with no wearer, woven from mirror shards, each shard reflecting a different phase of the moon. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: warm grey and iron black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 弾きの円盾 — `deflect-buckler.png`

```text
A small polished buckler at the instant of a parry, an arrow snapping in two against it, radial spark lines. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 闇の帳 — `shadow-veil.png`

```text
A heavy theatre curtain of night cloth drawn half closed, stars sewn into its folds, nothing visible behind it. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: dusky violet (#5d4a78) and ink black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

## カード: 奇跡（4:5、推奨1024×1280以上）

### フレアストーム — `flare-storm.png`

```text
A great spiral of fire descending on a tiny walled city seen from far above, drawn like an old map. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: terracotta red (#b8492b) and soot black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### タイダルウェーブ — `tidal-wave.png`

```text
One enormous curling wave towering over a row of tiny ships, the moon held inside its curl. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: deep slate blue (#386a8c) and pale foam white on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 癒しの雨 — `healing-rain.png`

```text
Soft vertical rain falling from a cloud onto an open upturned hand, small herbs sprouting between the fingers. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: moss green (#55753f) and bark brown on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 挑発の旗印 — `taunt-banner.png`

```text
A tattered war banner planted on a hill with a large open eye as its emblem, arrows from every direction bending toward it. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: ochre brown (#8a662f) and stone grey on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 隠密の煙幕 — `stealth-mist.png`

```text
A hooded cloak dissolving into coils of smoke, only an empty hood and a crescent moon remaining. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: dusky violet (#5d4a78) and ink black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 生命の共有 — `soul-link.png`

```text
Four small flames connected by fine golden threads to one shared heart in the centre. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 地獄病の呪い — `hell-curse.png`

```text
A healing chalice turned upside down, black liquid flowing upward out of it, a moth with skull-like wing patterns resting on the stem. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: dusky violet (#5d4a78) and ink black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### ソーラーバースト — `solar-burst.png`

```text
A sun with a calm human face in the old astrological style, breaking open and releasing one dense beam straight down. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

## カード: 雑貨（4:5、推奨1024×1280以上）

### 回復薬 — `potion.png`

```text
A round-bottomed glass flask sealed with wax, softly glowing red liquid inside, a sprig of dried herbs tied to its neck. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: warm grey and iron black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 魔力水 — `ether.png`

```text
A tall narrow vial holding a miniature starry night sky as liquid, a few drops floating upward from its mouth. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: deep slate blue (#386a8c) and pale foam white on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 金貨袋 — `gold-bag.png`

```text
An open leather pouch overflowing with old coins stamped with suns and moons, one coin balancing on its edge. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: ochre brown (#8a662f) and stone grey on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 偵察の巻物 — `scout-scroll.png`

```text
A half-unrolled parchment map with an owl perched on its upper edge, dotted paths but no writing. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: moss green (#55753f) and bark brown on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 万能薬 — `panacea.png`

```text
A golden apothecary jar with a snake and a flowering branch entwined around it, seven thin rays rising from the lid. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

## カード: 例外枠（4:5、推奨1024×1280以上）

豪華さで差を出すため、ほかのカードより大きな情景にしています。

### 昇天弓 — `ascension-bow.png`

```text
A colossal golden bow in the sky formed by two wings, its arrow a staircase of light rising beyond the clouds, a tiny lone figure standing below. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 日蝕ノヴァ — `eclipse-nova.png`

```text
A total solar eclipse shattering, the black disc cracked with violet light, the corona spreading like petals over a darkened horizon. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: dusky violet (#5d4a78) and ink black on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

### 神罰の宣告 — `divine-verdict.png`

```text
A giant pair of scales descending from parted clouds, one pan holding a feather, the other struck by a perfectly straight bolt of lightning. Antique alchemical manuscript illustration, fine copperplate engraving linework in dark sepia ink, layered with flat matte gouache washes, visible cream paper grain, restrained palette, one clear focal subject, symmetrical emblem-like composition, faint celestial chart lines and small stars in the background, solemn and mysterious, generous empty space. Colour palette: muted antique gold (#a67c1c) and ivory on cream paper. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 4:5.
```

## 対戦相手（3:5、推奨1024×1700以上）

顔が上から3分の1あたりに来ると、アーチにきれいに収まります。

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

文字と演出が上に載るため、暗く、中央を空けた絵にします。これだけは配色の向きが逆（暗い地に淡い線）です。

```text
A dark round divination table seen directly from above, a large celestial chart with zodiac rings and orbits engraved on its surface, almost empty centre, faint candlelight at the corners. Antique alchemical manuscript illustration, fine engraving linework in pale vellum colour on near-black (#1b1a18) ground, very low contrast, solemn and mysterious. No text, no letters, no numbers, no watermark, no border, no frame, no user interface, not photorealistic, not 3D render, not anime. Aspect ratio 16:9.
```

## まだ絵の無いカード

いまは線画で表示しています。カードの画風を決めたら、上の36枚とあわせてプロンプトを書き直します。

| カード | ファイル名 |
|---|---|
| 狩人の短刀 | `hunting-knife.png` |
| 青銅の戦棍 | `bronze-mace.png` |
| 騎士の大槍 | `knight-lance.png` |
| 眠りの鎌 | `dream-sickle.png` |
| 磨き砥石 | `whetstone.png` |
| 戦の太鼓 | `war-drum.png` |
| 矢の雨 | `arrow-rain.png` |
| 古びた投石機 | `catapult.png` |
| 革の兜 | `leather-cap.png` |
| 鎖かたびら | `chain-mail.png` |
| 熾火の籠手 | `ember-gauntlet.png` |
| 炎の外套 | `flame-mantle.png` |
| 潮の腕輪 | `tide-bracer.png` |
| 根の長靴 | `root-boots.png` |
| 土くれの兜 | `clay-helm.png` |
| 火花 | `spark.png` |
| 氷のつぶて | `ice-shard.png` |
| 茨の芽吹き | `thorn-burst.png` |
| 石の牙 | `stone-fang.png` |
| 冬の吐息 | `winter-breath.png` |
| 白霧の囁き | `white-whisper.png` |
| 夢見の砂 | `dream-sand.png` |
| まばゆい星 | `blinding-star.png` |
| 嵐の兆し | `storm-omen.png` |
| 月の薬草 | `moon-herb.png` |
| 売る | `sell.png` |
| 買う | `buy.png` |
| 両替 | `exchange.png` |
