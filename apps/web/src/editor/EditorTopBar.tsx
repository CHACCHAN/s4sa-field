import type { CardDefinition, CardSummary } from "@s4sa-field/shared";
import { Redo2, Undo2 } from "lucide-react";
import { Button, INPUT_CLASS, Segmented } from "../components/ui";
import type { EditableCardStatus, EditorCardDraft } from "./types";

const STATUS_LABELS: Record<EditableCardStatus, string> = {
  draft: "山札に入っていません",
  published: "公式カード",
  archived: "山札に入っていません",
};

export type EditorMode = "simple" | "full";

export function EditorTopBar({
  mode,
  onModeChange,
  draft,
  myCards,
  officialTemplates,
  canUndo,
  canRedo,
  dirty,
  onNewCard,
  onSelectMyCard,
  onSelectTemplate,
  onUndo,
  onRedo,
}: {
  mode: EditorMode;
  onModeChange: (mode: EditorMode) => void;
  draft: EditorCardDraft;
  myCards: readonly CardSummary[];
  officialTemplates: readonly CardDefinition[];
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  onNewCard: () => void;
  onSelectMyCard: (card: CardSummary) => void;
  onSelectTemplate: (card: CardDefinition) => void;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const handleOpen = (value: string) => {
    if (
      dirty &&
      !window.confirm("保存していない変更があります。破棄して別のカードを開きますか？")
    ) {
      return;
    }
    const id = value.slice(3);
    if (value === "new") {
      onNewCard();
    } else if (value.startsWith("my:")) {
      const card = myCards.find((c) => c.id === id);
      if (card) onSelectMyCard(card);
    } else {
      const card = officialTemplates.find((c) => c.id === id);
      if (card) onSelectTemplate(card);
    }
  };

  const state = dirty
    ? "未保存の変更あり"
    : draft.persistedId
      ? STATUS_LABELS[draft.status]
      : "新しいカード";

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-2 pb-5 sm:pt-4">
      <h1 className="font-serif text-4xl font-medium">工房</h1>
      <div className="ml-auto sm:order-last">
        <Segmented<EditorMode>
          label="編集のしかた"
          size="sm"
          value={mode}
          options={[
            { value: "simple", label: "かんたん" },
            { value: "full", label: "くわしい" },
          ]}
          onChange={onModeChange}
        />
      </div>
      <div className="flex w-full items-center gap-1.5 sm:w-auto">
        <select
          aria-label="開くカード"
          value={draft.persistedId ? `my:${draft.persistedId}` : "current"}
          onChange={(e) => handleOpen(e.target.value)}
          className={`${INPUT_CLASS} min-w-0 flex-1 sm:!w-60 sm:flex-none`}
        >
          {draft.persistedId ? null : (
            <option value="current">{draft.name || "新しいカード"}</option>
          )}
          <option value="new">新しくつくる</option>
          {myCards.length > 0 ? (
            <optgroup label="自分のカード">
              {myCards.map((card) => (
                <option key={card.id} value={`my:${card.id}`}>
                  {card.name}
                  {card.status === "published" ? "" : "（山札の外）"}
                </option>
              ))}
            </optgroup>
          ) : null}
          <optgroup label="公式カードを写して始める">
            {officialTemplates.map((card) => (
              <option key={card.id} value={`std${card.id}`}>
                {card.name}
              </option>
            ))}
          </optgroup>
        </select>
        <Button
          variant="quiet"
          className="!px-3"
          disabled={!canUndo}
          onClick={onUndo}
          aria-label="元に戻す"
          title="元に戻す"
        >
          <Undo2 className="h-5 w-5" />
        </Button>
        <Button
          variant="quiet"
          className="!px-3"
          disabled={!canRedo}
          onClick={onRedo}
          aria-label="やり直す"
          title="やり直す"
        >
          <Redo2 className="h-5 w-5" />
        </Button>
      </div>
      <span className="hidden text-sm text-ink-soft lg:inline">{state}</span>
    </div>
  );
}
