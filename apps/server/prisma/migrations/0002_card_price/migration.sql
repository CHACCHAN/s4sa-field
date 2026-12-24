-- 使うたびに払う ¥ を無くし、売り買いの値段に置き換える。値段は強さから付けなおす。
ALTER TABLE "cards" RENAME COLUMN "cost_gold" TO "price";
ALTER TABLE "cards" ALTER COLUMN "price" SET DEFAULT 1;
UPDATE "cards" SET "price" = LEAST(40, GREATEST(1, ROUND("balance_score" * 1.2)))::INTEGER;

-- 例外枠は奇跡だけになった。以前の例外枠も奇跡に直し、決まりの MP を払わせる。
UPDATE "cards" SET "category" = 'miracle', "cost_mp" = GREATEST(8, "cost_mp") WHERE "tier" = 'exception';

-- MP を払うのは奇跡だけになった。
UPDATE "cards" SET "cost_mp" = 0 WHERE "category" <> 'miracle';
