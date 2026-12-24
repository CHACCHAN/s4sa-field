import type { CardTier, Element } from "@s4sa-field/shared";
import { ELEMENTS } from "@s4sa-field/shared";
import { useRef, useState } from "react";
import { CATEGORY_LABELS, ELEMENT_META } from "../battle/labels";
import { GameCard } from "../cards/GameCard";
import { Button, Field, INPUT_CLASS } from "../components/ui";
import { api } from "../lib/api";
import { describeError } from "../lib/errors";
import { formatBytes } from "../lib/format";
import { draftToCandidateCard, type EditableCardCategory, type EditorCardDraft } from "./types";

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
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (uploadLimitBytes && file.size > uploadLimitBytes) {
      onError(`絵のファイルは${formatBytes(uploadLimitBytes)}までです。`);
      return;
    }
    setUploading(true);
    try {
      const res = await api.uploadAsset(file, "card_image");
      onUploadSuccess(res.asset.id, res.url);
    } catch (err) {
      onError(describeError(err, "絵を保存できませんでした。もう一度お試しください。"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const costInput = (id: string, label: string, key: "costMp" | "costGold") => (
    <Field label={label} htmlFor={id}>
      <input
        id={id}
        type="number"
        min={0}
        value={draft[key]}
        onChange={(e) => onMetaChange({ [key]: Math.max(0, Number(e.target.value) || 0) })}
        className={INPUT_CLASS}
      />
    </Field>
  );

  return (
    <div className="grid gap-6 sm:grid-cols-[14rem_1fr] xl:grid-cols-1">
      <div className="mx-auto w-52 sm:w-full">
        <div>
          <GameCard card={draftToCandidateCard(draft, tier)} />
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(e) => void upload(e.target.files?.[0])}
        />
        <div className="mt-3 flex gap-1.5">
          <Button
            size="sm"
            className="flex-1"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            {uploading ? "保存しています…" : draft.imageUrl ? "絵を差し替える" : "絵を選ぶ"}
          </Button>
          {draft.imageUrl ? (
            <Button
              size="sm"
              variant="quiet"
              onClick={() => onMetaChange({ imageAssetId: null, imageUrl: null })}
            >
              外す
            </Button>
          ) : null}
        </div>
        <p className="mt-1.5 text-[13px] text-ink-faint">縦長（4:5）がきれいに収まります</p>
      </div>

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
          {costInput("card-mp", "MP", "costMp")}
          {costInput("card-gold", "¥", "costGold")}
        </div>
      </div>
    </div>
  );
}
