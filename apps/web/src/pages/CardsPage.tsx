import {
  type CardDefinition,
  ELEMENTS,
  type Element,
  OFFICIAL_CARDS,
  type VfxPresetV1,
} from "@s4sa-field/shared";
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CATEGORY_LABELS, ELEMENT_META, TARGET_LABELS } from "../battle/labels";
import { VfxCanvas } from "../battle/VfxCanvas";
import { GameCard } from "../cards/GameCard";
import { CelestialChart, ElementGlyph } from "../components/emblems";
import { Button, EmptyState, PageHeader, Section } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";

type CategoryFilter = "all" | CardDefinition["category"];

const CATEGORY_FILTERS: readonly CategoryFilter[] = ["all", "weapon", "armor", "miracle", "item"];

const CARD_GRID = "grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4 lg:grid-cols-6";

export function CardsPage() {
  const { navigate } = useApp();
  const [playerCards, setPlayerCards] = useState<CardDefinition[]>([]);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [element, setElement] = useState<Element | null>(null);
  const [opened, setOpened] = useState<CardDefinition | null>(null);

  useEffect(() => {
    let cancelled = false;
    // 標準カードは同梱データで表示できるため、自作カードが取れなくても図鑑は成立する
    void api
      .getCards()
      .then((res) => {
        if (!cancelled) setPlayerCards(res.cards.filter((c) => c.tags?.includes("custom")));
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
  const standard = OFFICIAL_CARDS.filter(matches);
  const custom = playerCards.filter(matches);

  return (
    <>
      <PageHeader title="カード図鑑">
        山札に入る標準カードと、みんなが工房で公開したカード。選ぶと効果と演出を確かめられます。
      </PageHeader>

      <div className="mb-8 flex flex-wrap items-center gap-x-8 gap-y-3">
        <fieldset aria-label="種類で絞り込む" className="flex flex-wrap gap-1">
          {CATEGORY_FILTERS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={category === id}
              onClick={() => setCategory(id)}
              className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
                category === id ? "bg-ink text-paper" : "text-ink-soft hover:bg-paper-edge"
              }`}
            >
              {id === "all" ? "すべて" : CATEGORY_LABELS[id]}
            </button>
          ))}
        </fieldset>
        <fieldset aria-label="属性で絞り込む" className="flex gap-1">
          {ELEMENTS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={element === id}
              aria-label={`${ELEMENT_META[id].label}属性`}
              title={`${ELEMENT_META[id].label}属性`}
              onClick={() => setElement((prev) => (prev === id ? null : id))}
              className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                ELEMENT_META[id].textClass
              } ${element === id ? "border-current bg-white" : "border-transparent hover:border-rule"}`}
            >
              <ElementGlyph element={id} className="h-5 w-5" />
            </button>
          ))}
        </fieldset>
      </div>

      <Section title="標準カード" aside={<span className="text-sm">{standard.length}枚</span>}>
        {standard.length > 0 ? (
          <div className={CARD_GRID}>
            {standard.map((card) => (
              <GameCard key={card.id} card={card} onClick={() => setOpened(card)} />
            ))}
          </div>
        ) : (
          <EmptyState>この組み合わせの標準カードはありません。</EmptyState>
        )}
      </Section>

      <Section
        title="プレイヤーのカード"
        aside={
          <Button size="sm" onClick={() => navigate("/editor")}>
            カードをつくる
          </Button>
        }
      >
        {custom.length > 0 ? (
          <div className={CARD_GRID}>
            {custom.map((card) => (
              <GameCard key={card.id} card={card} onClick={() => setOpened(card)} />
            ))}
          </div>
        ) : (
          <EmptyState>
            {playerCards.length > 0
              ? "この組み合わせのカードはありません。"
              : "公開されたカードはまだありません。"}
          </EmptyState>
        )}
      </Section>

      {opened ? <CardDialog card={opened} onClose={() => setOpened(null)} /> : null}
    </>
  );
}

function CardDialog({ card, onClose }: { card: CardDefinition; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const [plays, setPlays] = useState<Array<{ seq: number; preset: VfxPresetV1 }>>([]);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const facts: Array<[string, string]> = [
    ["種類", CATEGORY_LABELS[card.category]],
    ["属性", ELEMENT_META[card.element].label],
    ["対象", TARGET_LABELS[card.targetScope]],
    ["引きやすさ", `${card.drawWeight} / 100`],
  ];

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={card.name}
      className="m-auto w-[min(46rem,calc(100vw-2rem))] rounded-xl bg-paper p-5 text-ink backdrop:bg-night/70 sm:p-8"
    >
      <button
        type="button"
        onClick={() => ref.current?.close()}
        aria-label="閉じる"
        className="absolute top-3 right-3 z-10 rounded-lg p-2 text-ink-soft hover:bg-paper-edge hover:text-ink"
      >
        <X className="h-5 w-5" />
      </button>
      <div className="grid gap-7 sm:grid-cols-[15rem_1fr]">
        <div className="mx-auto w-52 sm:w-full">
          <GameCard card={card} />
        </div>
        <div className="flex flex-col">
          <h2 className="font-serif text-3xl font-medium">{card.name}</h2>
          <p className="mt-3 leading-relaxed text-ink-soft">{card.description}</p>
          <dl className="mt-5 grid grid-cols-2 gap-x-6 text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="flex justify-between border-t border-rule py-2">
                <dt className="text-ink-faint">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="relative mt-3 min-h-36 flex-1 overflow-hidden rounded-lg bg-night text-vellum/25">
            <CelestialChart className="absolute inset-0 m-auto h-[150%] w-full -translate-y-[16%]" />
            <VfxCanvas events={plays} />
            <button
              type="button"
              onClick={() =>
                setPlays((prev) => [...prev, { seq: prev.length + 1, preset: card.vfxPreset }])
              }
              className="absolute right-3 bottom-3 rounded-lg border border-vellum/40 bg-night px-3 py-1.5 text-[13px] text-vellum hover:border-vellum"
            >
              演出を見る
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
