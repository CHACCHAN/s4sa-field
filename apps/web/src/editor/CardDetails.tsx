import type { Element } from "@s4sa-field/shared";
import { ELEMENTS } from "@s4sa-field/shared";
import { useRef, useState } from "react";
import { CATEGORY_LABELS, ELEMENT_META } from "../battle/labels";
import { Button, Field, INPUT_CLASS } from "../components/ui";
import { api } from "../lib/api";
import { describeError } from "../lib/errors";
import { formatBytes } from "../lib/format";
import { NumberInput } from "./NumberInput";
import { changeCategory, MAX_DESCRIPTION } from "./partOps";
import { changeElement } from "./quickEffects";
import type { EditableCardCategory, EditorCardDraft } from "./types";

const CATEGORIES: readonly EditableCardCategory[] = ["weapon", "armor", "miracle", "item"];

/** カードそのものの設定。名前・説明・種類・属性・値段と、絵。 */
export function CardDetails({
  draft,
  uploadLimitBytes,
  saving,
  onChange,
  onRemoveFromDeck,
  onDelete,
  onError,
}: {
  draft: EditorCardDraft;
  uploadLimitBytes?: number;
  saving: boolean;
  onChange: (updater: (prev: EditorCardDraft) => EditorCardDraft) => void;
  /** 山札に入っているカードにだけ渡す */
  onRemoveFromDeck?: () => void;
  /** 保存してあるカードにだけ渡す */
  onDelete?: () => void;
  onError: (message: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const hasPicture = Boolean(draft.imageUrl ?? draft.imageCardId);
  const patch = (next: Partial<EditorCardDraft>) => onChange((prev) => ({ ...prev, ...next }));

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (uploadLimitBytes && file.size > uploadLimitBytes) {
      onError(`絵のファイルは${formatBytes(uploadLimitBytes)}までです。`);
      return;
    }
    setUploading(true);
    try {
      const res = await api.uploadAsset(file, "card_image");
      patch({ imageAssetId: res.asset.id, imageUrl: res.url, imageCardId: null });
    } catch (err) {
      onError(describeError(err, "絵を保存できませんでした。もう一度お試しください。"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const numberInput = (id: string, label: string, key: "costMp" | "price", min: number) => (
    <Field label={label} htmlFor={id}>
      <NumberInput
        id={id}
        min={min}
        max={99}
        value={draft[key]}
        onChange={(value) => patch({ [key]: value })}
      />
    </Field>
  );

  return (
    <div className="space-y-4">
      <Field label="名前" htmlFor="card-name">
        <input
          id="card-name"
          type="text"
          value={draft.name}
          maxLength={80}
          onChange={(e) => patch({ name: e.target.value })}
          className={INPUT_CLASS}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="種類" htmlFor="card-category">
          <select
            id="card-category"
            value={draft.category}
            onChange={(e) => {
              const category = e.target.value as EditableCardCategory;
              onChange((prev) => changeCategory(prev, category));
            }}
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
            onChange={(e) => {
              const element = e.target.value as Element;
              onChange((prev) => changeElement(prev, element));
            }}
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
      <Field label="説明" htmlFor="card-description">
        <textarea
          id="card-description"
          rows={3}
          value={draft.description}
          maxLength={MAX_DESCRIPTION}
          onChange={(e) => patch({ description: e.target.value })}
          className={`${INPUT_CLASS} resize-none`}
        />
      </Field>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => void upload(e.target.files?.[0])}
      />
      <div className="flex gap-2">
        <Button className="flex-1" disabled={uploading} onClick={() => fileRef.current?.click()}>
          {uploading ? "保存しています…" : hasPicture ? "絵を差し替える" : "絵を選ぶ"}
        </Button>
        {hasPicture ? (
          <Button
            variant="quiet"
            onClick={() => patch({ imageAssetId: null, imageUrl: null, imageCardId: null })}
          >
            外す
          </Button>
        ) : null}
      </div>
      {onDelete ? (
        <div className="flex gap-2 border-t border-rule pt-5">
          {onRemoveFromDeck ? (
            <Button className="flex-1" disabled={saving} onClick={onRemoveFromDeck}>
              山札から外す
            </Button>
          ) : null}
          <Button variant="danger" className="flex-1" disabled={saving} onClick={onDelete}>
            削除する
          </Button>
        </div>
      ) : null}
    </div>
  );
}
