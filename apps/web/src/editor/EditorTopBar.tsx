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
  saving,
  dirty,
  onNewCard,
  onSelectMyCard,
  onSelectTemplate,
  onUndo,
  onRedo,
  onSave,
}: {
  mode: EditorMode;
  onModeChange: (mode: EditorMode) => void;
  draft: EditorCardDraft;
  myCards: readonly CardSummary[];
  officialTemplates: readonly CardDefinition[];
  canUndo: boolean;
  canRedo: boolean;
  saving: boolean;
  dirty: boolean;
  onNewCard: () => void;
  onSelectMyCard: (card: CardSummary) => void;
  onSelectTemplate: (card: CardDefinition) => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: (status: EditableCardStatus) => void;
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

  const inDeck = draft.persistedId !== null && draft.status === "published";

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-4 pb-6">
      <h1 className="font-serif text-3xl font-medium">工房</h1>
      <select
        aria-label="開くカード"
        value={draft.persistedId ? `my:${draft.persistedId}` : "current"}
        onChange={(e) => handleOpen(e.target.value)}
        className={`${INPUT_CLASS} !w-56`}
      >
        {draft.persistedId ? null : <option value="current">{draft.name || "新しいカード"}</option>}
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
      <span className="text-sm text-ink-faint">{state}</span>

      <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto md:ml-auto">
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
        <Button
          variant="quiet"
          disabled={!canUndo}
          onClick={onUndo}
          aria-label="元に戻す"
          title="元に戻す"
        >
          <Undo2 className="h-4 w-4" />
        </Button>
        {mode === "full" ? (
          <Button
            variant="quiet"
            disabled={!canRedo}
            onClick={onRedo}
            aria-label="やり直す"
            title="やり直す"
          >
            <Redo2 className="h-4 w-4" />
          </Button>
        ) : null}
        <div className="flex w-full gap-1.5 sm:w-auto">
          {" "}
          {inDeck ? (
            <Button
              className="flex-1 whitespace-nowrap"
              variant="quiet"
              disabled={saving}
              onClick={() => onSave("draft")}
            >
              山札から外す
            </Button>
          ) : null}
          <Button
            className="flex-1 whitespace-nowrap"
            variant="primary"
            disabled={saving}
            onClick={() => onSave("published")}
          >
            {inDeck ? "変更を反映する" : draft.persistedId ? "山札に入れる" : "カードをつくる"}
          </Button>
        </div>{" "}
      </div>
    </div>
  );
}
