import type { CardDefinition, CardSummary } from "@s4sa-field/shared";
import { useState } from "react";
import { HandCard } from "../cards/HandCard";
import { Button, INPUT_CLASS } from "../components/ui";
import { cardSummaryToDraft, draftToCandidateCard } from "./types";

/** 台に載せるカードを選び直す。新しくつくる、自分のカードを直す、公式カードを写す。 */
export function CardPicker({
  myCards,
  officialCards,
  onNew,
  onOpen,
  onCopy,
}: {
  myCards: readonly CardSummary[];
  officialCards: readonly CardDefinition[];
  onNew: () => void;
  onOpen: (card: CardSummary) => void;
  onCopy: (card: CardDefinition) => void;
}) {
  const [query, setQuery] = useState("");
  const found = officialCards.filter((card) => card.name.includes(query.trim()));
  const grid = "mt-3 grid grid-cols-4 gap-2 sm:grid-cols-3";
  return (
    <div className="space-y-6">
      <Button variant="primary" className="w-full" onClick={onNew}>
        新しくつくる
      </Button>
      {myCards.length > 0 ? (
        <section>
          <h3 className="font-dot text-ink-soft">自分のカード</h3>
          <ul className={grid}>
            {myCards.map((card) => (
              <li key={card.id}>
                <HandCard
                  card={draftToCandidateCard(cardSummaryToDraft(card), card.tier)}
                  light={card.status === "published" ? "lit" : "soft"}
                  note={card.status === "published" ? undefined : "山札の外"}
                  onClick={() => onOpen(card)}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section>
        <h3 className="font-dot text-ink-soft">公式カードを写して始める</h3>
        <input
          type="search"
          aria-label="カードの名前で探す"
          placeholder="名前で探す"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={`${INPUT_CLASS} mt-3`}
        />
        <ul className={grid}>
          {found.map((card) => (
            <li key={card.id}>
              <HandCard card={card} onClick={() => onCopy(card)} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
