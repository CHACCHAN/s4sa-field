import type { CardTier } from "@s4sa-field/shared";
import { useRef, useState } from "react";
import { GameCard } from "../cards/GameCard";
import { Button } from "../components/ui";
import { api } from "../lib/api";
import { describeError } from "../lib/errors";
import { formatBytes } from "../lib/format";
import { draftToCandidateCard, type EditorCardDraft } from "./types";

/** できあがりの見本と、絵の差し替え。 */
export function CardPreview({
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

  return (
    <div className="mx-auto w-60 max-w-full md:w-full">
      {/* 囲みがないと、カードが列の高さいっぱいに伸びる */}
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
      <p className="mt-1.5 text-[13px] text-ink-soft">縦長（4:5）がきれいに収まります</p>
    </div>
  );
}
