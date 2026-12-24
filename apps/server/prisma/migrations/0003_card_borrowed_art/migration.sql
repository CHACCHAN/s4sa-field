-- 標準カードを写してつくったカードが、元のカードの絵を使えるようにする。中身は標準カードの id。
ALTER TABLE "cards" ADD COLUMN "image_card_id" TEXT;
