import type { CardDefinition, CardSummary, Element, PublicConfig } from "@s4sa-field/shared";
import { ELEMENTS } from "@s4sa-field/shared";
import {
  FilePlus2,
  ImagePlus,
  Loader2,
  Redo2,
  Save,
  Trash2,
  Undo2,
  UploadCloud,
} from "lucide-react";
import { useRef, useState } from "react";
import { CATEGORY_LABELS, ELEMENT_META } from "../battle/labels";
import { formatBytes, StatusBadge } from "../components/StatusBadge";
import { api } from "../lib/api";
import type { EditableCardCategory, EditableCardStatus, EditorCardDraft } from "./types";

const EDITABLE_CATEGORIES: readonly EditableCardCategory[] = ["weapon", "armor", "miracle", "item"];

const INPUT_CLS =
  "rounded-lg border border-slate-700/90 bg-[#090c12] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-amber-400/70";

export function EditorTopBar({
  draft,
  myCards,
  officialTemplates,
  publicConfig,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  saving,
  dirty,
  onMetaChange,
  onNewCard,
  onSelectMyCard,
  onSelectTemplate,
  onUndo,
  onRedo,
  onSave,
  onUploadSuccess,
  onError,
}: {
  draft: EditorCardDraft;
  myCards: readonly CardSummary[];
  officialTemplates: readonly CardDefinition[];
  publicConfig: PublicConfig | null;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  saving: boolean;
  dirty: boolean;
  onMetaChange: (patch: Partial<EditorCardDraft>) => void;
  onNewCard: () => void;
  onSelectMyCard: (card: CardSummary) => void;
  onSelectTemplate: (card: CardDefinition) => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: (overrideStatus?: EditableCardStatus) => void;
  onUploadSuccess: (assetId: string, url: string) => void;
  onError: (msg: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleSelectorChange = (value: string) => {
    if (value === "__new__") {
      onNewCard();
      return;
    }
    if (value.startsWith("my:")) {
      const id = value.slice(3);
      const found = myCards.find((c) => c.id === id);
      if (found) onSelectMyCard(found);
      return;
    }
    if (value.startsWith("tpl:")) {
      const id = value.slice(4);
      const found = officialTemplates.find((c) => c.id === id);
      if (found) onSelectTemplate(found);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    const maxBytes = publicConfig?.upload.maxBytes;
    if (maxBytes && file.size > maxBytes) {
      onError(`画像サイズが上限 (${formatBytes(maxBytes)}) を超えています。`);
      return;
    }
    setUploading(true);
    try {
      const res = await api.uploadAsset(file, "card_image");
      onUploadSuccess(res.asset.id, res.url);
    } catch (err) {
      onError(err instanceof Error ? err.message : "画像アップロードに失敗しました");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-800/90 bg-[#0f141e]/95 p-3.5 shadow-lg shadow-black/25">
      {/* Row 1: Card Selector + Undo/Redo + Save/Publish */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={draft.persistedId ? `my:${draft.persistedId}` : "__new__"}
            onChange={(e) => handleSelectorChange(e.target.value)}
            className={`${INPUT_CLS} min-w-[200px] font-medium`}
            aria-label="カード選択"
          >
            <option value="__new__">＋ 新規カード作成</option>
            {myCards.length > 0 ? (
              <optgroup label="保存済みマイカード">
                {myCards.map((c) => (
                  <option key={c.id} value={`my:${c.id}`}>
                    {c.name} (rev.{c.currentRevisionNo} · {c.status})
                  </option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label="公式テンプレート読込">
              {officialTemplates.map((t) => (
                <option key={t.id} value={`tpl:${t.id}`}>
                  [公式] {t.name} ({ELEMENT_META[t.element]?.label ?? t.element})
                </option>
              ))}
            </optgroup>
          </select>

          <button
            type="button"
            onClick={onNewCard}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-amber-400/50"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>新規</span>
          </button>

          {draft.revision > 0 ? (
            <StatusBadge tone="cyan">rev.{draft.revision}</StatusBadge>
          ) : (
            <StatusBadge tone="slate">未保存</StatusBadge>
          )}
          {dirty ? <StatusBadge tone="amber">未反映の変更あり</StatusBadge> : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Undo / Redo */}
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="元に戻す (Ctrl+Z)"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-amber-400/50 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Undo</span>
            {undoCount > 0 ? (
              <span className="font-mono text-[10px] text-slate-400">{undoCount}</span>
            ) : null}
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="やり直す (Ctrl+Shift+Z)"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-amber-400/50 disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Redo</span>
            {redoCount > 0 ? (
              <span className="font-mono text-[10px] text-slate-400">{redoCount}</span>
            ) : null}
          </button>

          {/* Save Draft / Publish */}
          <button
            type="button"
            disabled={saving}
            onClick={() => onSave("draft")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-100 transition hover:border-amber-400/60 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>下書き保存</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => onSave("published")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 shadow-md shadow-amber-500/20 transition hover:bg-amber-400 disabled:opacity-50"
          >
            <UploadCloud className="h-3.5 w-3.5" />
            <span>公開保存</span>
          </button>
        </div>
      </div>

      {/* Row 2: Card Metadata + WebP Image Upload */}
      <div className="flex flex-col gap-2.5 border-t border-slate-800/80 pt-2.5 lg:flex-row lg:items-start">
        {/* Image Upload Thumbnail */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="relative flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl border border-slate-700 bg-[#090c12]">
            {draft.imageUrl ? (
              <img src={draft.imageUrl} alt={draft.name} className="h-full w-full object-cover" />
            ) : (
              <ImagePlus className="h-5 w-5 text-slate-500" />
            )}
          </div>
          <div className="flex flex-col gap-1">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => void handleFileSelected(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <ImagePlus className="h-3 w-3" />
              )}
              <span>{uploading ? "変換中..." : "画像アップロード"}</span>
            </button>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
              <span>WebP自動変換 (上限 {formatBytes(publicConfig?.upload.maxBytes)})</span>
              {draft.imageAssetId ? (
                <button
                  type="button"
                  onClick={() => onMetaChange({ imageAssetId: null, imageUrl: null })}
                  className="text-rose-300 hover:text-rose-200"
                  title="画像を解除"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* Metadata Inputs */}
        <div className="grid flex-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <label className="space-y-0.5 sm:col-span-2">
            <span className="block text-[10px] font-semibold text-slate-400">カード名</span>
            <input
              type="text"
              value={draft.name}
              maxLength={80}
              onChange={(e) => onMetaChange({ name: e.target.value })}
              className={`${INPUT_CLS} w-full font-semibold`}
            />
          </label>

          <label className="space-y-0.5">
            <span className="block text-[10px] font-semibold text-slate-400">カテゴリ</span>
            <select
              value={draft.category}
              onChange={(e) => onMetaChange({ category: e.target.value as EditableCardCategory })}
              className={`${INPUT_CLS} w-full`}
            >
              {EDITABLE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-0.5">
            <span className="block text-[10px] font-semibold text-slate-400">属性</span>
            <select
              value={draft.element}
              onChange={(e) => onMetaChange({ element: e.target.value as Element })}
              className={`${INPUT_CLS} w-full`}
            >
              {ELEMENTS.map((el) => (
                <option key={el} value={el}>
                  {ELEMENT_META[el]?.label ?? el}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="space-y-0.5">
              <span className="block text-[10px] font-semibold text-slate-400">MP</span>
              <input
                type="number"
                min={0}
                value={draft.costMp}
                onChange={(e) => onMetaChange({ costMp: Math.max(0, Number(e.target.value) || 0) })}
                className={`${INPUT_CLS} w-full font-mono`}
              />
            </label>
            <label className="space-y-0.5">
              <span className="block text-[10px] font-semibold text-slate-400">¥</span>
              <input
                type="number"
                min={0}
                value={draft.costGold}
                onChange={(e) =>
                  onMetaChange({ costGold: Math.max(0, Number(e.target.value) || 0) })
                }
                className={`${INPUT_CLS} w-full font-mono`}
              />
            </label>
          </div>

          <label className="space-y-0.5">
            <span className="block text-[10px] font-semibold text-slate-400">公開状態</span>
            <select
              value={draft.status}
              onChange={(e) => onMetaChange({ status: e.target.value as EditableCardStatus })}
              className={`${INPUT_CLS} w-full`}
            >
              <option value="draft">draft (下書き)</option>
              <option value="published">published (公開)</option>
            </select>
          </label>

          <label className="space-y-0.5 sm:col-span-2 lg:col-span-6">
            <span className="block text-[10px] font-semibold text-slate-400">説明文</span>
            <input
              type="text"
              value={draft.description}
              maxLength={400}
              onChange={(e) => onMetaChange({ description: e.target.value })}
              className={`${INPUT_CLS} w-full`}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
