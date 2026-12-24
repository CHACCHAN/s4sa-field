import type { CardTier, Element } from "@s4sa-field/shared";
import { ELEMENTS } from "@s4sa-field/shared";
import { CATEGORY_LABELS, ELEMENT_META } from "../battle/labels";
import { Field, INPUT_CLASS } from "../components/ui";
import { CardPreview } from "./CardPreview";
import type { EditableCardCategory, EditorCardDraft } from "./types";

const CATEGORIES: readonly EditableCardCategory[] = ["weapon", "armor", "miracle", "item"];

/** できあがりの見本と、カードの基本情報。 */
export function CardSheet({
  draft,
  tier,
  uploadLimitBytes,
  onMetaChange,
  onUploadSuccess,
  onError,
}: {
  draft: EditorCardDraft;
  tier: CardTier;
  uploadLimitBytes?: number;
  onMetaChange: (patch: Partial<EditorCardDraft>) => void;
  onUploadSuccess: (assetId: string, url: string) => void;
  onError: (message: string) => void;
}) {
  const numberInput = (id: string, label: string, key: "costMp" | "price", min: number) => (
    <Field label={label} htmlFor={id}>
      <input
        id={id}
        type="number"
        min={min}
        value={draft[key]}
        onChange={(e) => onMetaChange({ [key]: Math.max(min, Number(e.target.value) || min) })}
        className={INPUT_CLASS}
      />
    </Field>
  );

  return (
    <div className="grid gap-6 sm:grid-cols-[14rem_1fr] xl:grid-cols-1">
      <CardPreview
        draft={draft}
        tier={tier}
        uploadLimitBytes={uploadLimitBytes}
        onMetaChange={onMetaChange}
        onUploadSuccess={onUploadSuccess}
        onError={onError}
      />

      <div className="space-y-4">
        <Field label="名前" htmlFor="card-name">
          <input
            id="card-name"
            type="text"
            value={draft.name}
            maxLength={80}
            onChange={(e) => onMetaChange({ name: e.target.value })}
            className={INPUT_CLASS}
          />
        </Field>
        <Field label="説明" htmlFor="card-description">
          <textarea
            id="card-description"
            rows={3}
            value={draft.description}
            maxLength={400}
            onChange={(e) => onMetaChange({ description: e.target.value })}
            className={`${INPUT_CLASS} resize-none`}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="種類" htmlFor="card-category">
            <select
              id="card-category"
              value={draft.category}
              onChange={(e) => onMetaChange({ category: e.target.value as EditableCardCategory })}
              className={INPUT_CLASS}
            >
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="属性" htmlFor="card-element">
            <select
              id="card-element"
              value={draft.element}
              onChange={(e) => onMetaChange({ element: e.target.value as Element })}
              className={INPUT_CLASS}
            >
              {ELEMENTS.map((element) => (
                <option key={element} value={element}>
                  {ELEMENT_META[element].label}
                </option>
              ))}
            </select>
          </Field>
          {draft.category === "miracle" ? numberInput("card-mp", "MP", "costMp", 0) : null}
          {numberInput("card-price", "値段（¥）", "price", 1)}
        </div>
      </div>
    </div>
  );
}
