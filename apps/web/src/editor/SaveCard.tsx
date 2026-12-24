import { Button } from "../components/ui";
import type { EditableCardStatus, EditorCardDraft } from "./types";

/** カードをつくる・直すときの、最後のひと押し。 */
export function SaveCard({
  draft,
  saving,
  onSave,
}: {
  draft: EditorCardDraft;
  saving: boolean;
  onSave: (status: EditableCardStatus) => void;
}) {
  const inDeck = draft.persistedId !== null && draft.status === "published";
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          size="lg"
          className="max-sm:w-full"
          disabled={saving}
          onClick={() => onSave("published")}
        >
          {inDeck ? "変更を反映する" : draft.persistedId ? "山札に入れる" : "カードをつくる"}
        </Button>
        {inDeck ? (
          <Button variant="quiet" size="lg" disabled={saving} onClick={() => onSave("draft")}>
            山札から外す
          </Button>
        ) : null}
      </div>
      {inDeck ? null : (
        <p className="mt-3 text-sm text-ink-soft">
          公式カードになり、次の対戦から全員の山札に入ります。
        </p>
      )}
    </div>
  );
}
