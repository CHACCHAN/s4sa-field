import {
  type CardDefinition,
  ELEMENTS,
  type Element,
  OFFICIAL_CARDS,
  type VfxPresetV1,
} from "@s4sa-field/shared";
import { useEffect, useMemo, useState } from "react";
import { CATEGORY_LABELS, ELEMENT_META, TARGET_LABELS } from "../battle/labels";
import { VfxCanvas } from "../battle/VfxCanvas";
import { GameCard } from "../cards/GameCard";
import { HandCard } from "../cards/HandCard";
import { CelestialChart, ElementGlyph } from "../components/emblems";
import { Hero } from "../components/sheet";
import { Button, Dialog, EmptyState, Notice, Toast, type ToastMessage } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { cardArt } from "../lib/art";
import { useDeleteCard } from "../lib/useDeleteCard";

type CategoryFilter = "all" | CardDefinition["category"];

const CATEGORY_FILTERS: readonly CategoryFilter[] = [
  "all",
  "weapon",
  "armor",
  "miracle",
  "item",
  "trade",
];

/** 画面の外の段は描かず、300枚近く並べても軽く送れるようにする */
const CARD_GRID =
  "grid grid-cols-3 gap-2 *:[contain-intrinsic-size:auto_10rem] *:[content-visibility:auto] sm:grid-cols-5 sm:gap-3 lg:grid-cols-8";

const NEW_CARD_DAYS = 7;

type CatalogCard = CardDefinition & { createdAt?: string; authorId?: string | null };

/** 工房でつくられたカードを新しい順に先頭へ。同梱のカードは元の並びのまま続ける。 */
function newestFirst(cards: readonly CatalogCard[]): CatalogCard[] {
  return [...cards].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

function isNew(card: CatalogCard): boolean {
  return (
    card.createdAt !== undefined &&
    Date.now() - Date.parse(card.createdAt) < NEW_CARD_DAYS * 24 * 60 * 60 * 1000
  );
}

export function CardsPage() {
  const { navigate, user } = useApp();
  const [cards, setCards] = useState<readonly CatalogCard[]>(OFFICIAL_CARDS);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [element, setElement] = useState<Element | null>(null);
  const [opened, setOpened] = useState<CatalogCard | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    let cancelled = false;
    // 同梱のカードはすぐ出せるので、工房でつくられたカードは届きしだい足す
    void api
      .getCards()
      .then((res) => {
        if (!cancelled) setCards(newestFirst(res.cards.filter((c) => c.isOfficial)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const matches = useMemo(
    () => (card: CardDefinition) =>
      (category === "all" || card.category === category) &&
      (element === null || card.element === element),
    [category, element],
  );
  const shown = cards.filter(matches);

  return (
    <>
      <Hero
        title="図鑑"
        lead={`${cards.length}枚`}
        art={
          <div className="relative -mb-6 aspect-[4/5] w-full">
            {[...cards]
              // 色刷りの絵があるカードから見せる
              .sort((a, b) => Number(!cardArt(a)?.small) - Number(!cardArt(b)?.small))
              .slice(0, 3)
              .map((card, i) => (
                <div
                  key={card.id}
                  className="absolute top-4 left-1/2 w-[62%] origin-bottom max-sm:top-0"
                  style={{
                    transform: `translateX(calc(-50% + ${(i - 1) * 34}%)) rotate(${(i - 1) * 9}deg)`,
                    zIndex: i === 1 ? 1 : 0,
                  }}
                >
                  <HandCard card={card} small />
                </div>
              ))}
          </div>
        }
      >
        <Button variant="primary" onClick={() => navigate("/editor")}>
          カードをつくる
        </Button>
      </Hero>

      <div className="my-7 flex flex-wrap items-center gap-x-8 gap-y-3 sm:my-9">
        <fieldset aria-label="種類で絞り込む" className="flex flex-wrap gap-1">
          {CATEGORY_FILTERS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={category === id}
              onClick={() => setCategory(id)}
              className={`px-3.5 py-2 font-dot transition-colors ${
                category === id ? "bg-ink text-paper" : "text-ink-soft hover:bg-paper-edge"
              }`}
            >
              {id === "all" ? "すべて" : CATEGORY_LABELS[id]}
            </button>
          ))}
        </fieldset>
        <fieldset aria-label="属性で絞り込む" className="flex gap-2">
          {ELEMENTS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={element === id}
              aria-label={`${ELEMENT_META[id].label}属性`}
              title={`${ELEMENT_META[id].label}属性`}
              onClick={() => setElement((prev) => (prev === id ? null : id))}
              className={`${ELEMENT_META[id].faceClass} card-face flex h-10 w-10 items-center justify-center rounded-full outline-2 outline-offset-2 transition-[outline-color] ${
                element === id ? "outline-ink" : "outline-transparent hover:outline-rule"
              }`}
            >
              <ElementGlyph element={id} className="h-5 w-5" />
            </button>
          ))}
        </fieldset>
      </div>

      {shown.length > 0 ? (
        <div className={CARD_GRID}>
          {shown.map((card) => (
            <div key={card.id} className="relative py-1.5">
              <HandCard card={card} onClick={() => setOpened(card)} />
              {isNew(card) ? (
                <span className="pointer-events-none absolute top-3 right-1.5 bg-ink px-1.5 py-0.5 text-[11px] text-paper">
                  新着
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <EmptyState>この組み合わせのカードはありません。</EmptyState>
      )}

      {opened ? (
        <CardDialog
          card={opened}
          onClose={() => setOpened(null)}
          onDeleted={
            user && opened.authorId === user.id
              ? () => {
                  setCards((prev) => prev.filter(({ id }) => id !== opened.id));
                  setOpened(null);
                  setToast({ kind: "success", text: `「${opened.name}」を削除しました。` });
                }
              : undefined
          }
        />
      ) : null}
      <Toast message={toast} onChange={setToast} />
    </>
  );
}

function CardDialog({
  card,
  onClose,
  onDeleted,
}: {
  card: CardDefinition;
  onClose: () => void;
  /** 自分の作ったカードにだけ渡す */
  onDeleted?: () => void;
}) {
  const [plays, setPlays] = useState<Array<{ seq: number; preset: VfxPresetV1 }>>([]);
  const [error, setError] = useState<string | null>(null);
  const { deleting, deleteCard } = useDeleteCard(setError);

  const facts: Array<[string, string]> = [
    ["種類", CATEGORY_LABELS[card.category]],
    ["属性", ELEMENT_META[card.element].label],
    ["狙い", TARGET_LABELS[card.targetScope]],
    ["値段", `¥${card.price}`],
    ["引きやすさ", `${card.drawWeight} / 100`],
  ];

  return (
    <Dialog label={card.name} className="w-[min(46rem,calc(100vw-2rem))]" onClose={onClose}>
      <div className="grid gap-7 sm:grid-cols-[15rem_1fr]">
        <div className="mx-auto w-52 sm:w-full">
          <GameCard card={card} />
        </div>
        <div className="flex flex-col">
          <h2 className="font-serif text-3xl">{card.name}</h2>
          <p className="mt-3 leading-relaxed text-ink-soft">{card.description}</p>
          <dl className="mt-5 grid grid-cols-2 gap-x-6 text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="flex justify-between border-t border-rule py-2">
                <dt className="text-ink-faint">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="relative mt-3 min-h-36 flex-1 overflow-hidden bg-paper text-ink/25">
            <CelestialChart className="absolute inset-0 m-auto h-[150%] w-full -translate-y-[16%]" />
            <VfxCanvas events={plays} />
            <button
              type="button"
              onClick={() =>
                setPlays((prev) => [...prev, { seq: prev.length + 1, preset: card.vfxPreset }])
              }
              className="absolute right-3 bottom-3 border border-ink/40 bg-paper px-3 py-2.5 text-sm text-ink hover:border-ink"
            >
              演出を見る
            </button>
          </div>
          {onDeleted ? (
            <Button
              variant="danger"
              className="mt-5 self-end"
              disabled={deleting}
              onClick={async () => {
                if (await deleteCard(card.id, card.name)) onDeleted();
              }}
            >
              削除する
            </Button>
          ) : null}
          {error ? (
            <Notice tone="error" className="mt-3">
              {error}
            </Notice>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
