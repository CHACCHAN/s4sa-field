import type { BalanceReport, Element, PublicConfig } from "@s4sa-field/shared";
import { ELEMENTS } from "@s4sa-field/shared";
import { Minus, Plus } from "lucide-react";
import { ELEMENT_META } from "../battle/labels";
import { sheetClass } from "../components/sheet";
import { Button, Field, INPUT_CLASS, Notice } from "../components/ui";
import { AiAssistantPane } from "./AiAssistantPane";
import { CardPreview } from "./CardPreview";
import { changeElement, effectKnobs, turnKnob } from "./quickEffects";
import { SaveCard } from "./SaveCard";
import type { CardPatchProposalData, EditableCardStatus, EditorCardDraft } from "./types";

const STEP_BUTTON =
  "flex h-10 w-10 items-center justify-center rounded-xl border border-ink/25 bg-field hover:border-ink disabled:opacity-35";

function Stepper({
  label,
  value,
  unit = "",
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  unit?: string;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <fieldset
      aria-label={label}
      className="flex items-center justify-between gap-3 border-b border-rule py-2"
    >
      <span>{label}</span>
      <span className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label={`${label}を減らす`}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - step))}
          className={STEP_BUTTON}
        >
          <Minus className="h-4 w-4" />
        </button>
        <output className="w-20 text-center">
          <span className="numerals text-2xl font-semibold">{value}</span>
          <span className="ml-0.5 text-[13px] text-ink-soft">{unit}</span>
        </output>
        <button
          type="button"
          aria-label={`${label}を増やす`}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + step))}
          className={STEP_BUTTON}
        >
          <Plus className="h-4 w-4" />
        </button>
      </span>
    </fieldset>
  );
}

/** 絵・名前・数字だけでカードをつくる画面。効果の組み立ては「くわしい」に任せる。 */
export function SimpleCardForm({
  draft,
  saving,
  balanceReport,
  balanceError,
  uploadLimitBytes,
  publicConfig,
  onChange,
  onApplyRecommended,
  onApplyProposal,
  onUploadSuccess,
  onError,
  onSave,
}: {
  draft: EditorCardDraft;
  saving: boolean;
  balanceReport: BalanceReport | null;
  balanceError: string | null;
  uploadLimitBytes?: number;
  publicConfig: PublicConfig | null;
  onChange: (updater: (prev: EditorCardDraft) => EditorCardDraft) => void;
  onApplyRecommended: (report: BalanceReport) => void;
  onApplyProposal: (proposal: CardPatchProposalData) => void;
  onUploadSuccess: (assetId: string, url: string) => void;
  onError: (message: string) => void;
  onSave: (status: EditableCardStatus) => void;
}) {
  const patch = (next: Partial<EditorCardDraft>) => onChange((prev) => ({ ...prev, ...next }));
  const knobs = effectKnobs(draft);
  const problems = balanceReport?.violations.filter((v) => v.severity === "error") ?? [];
  const isMiracle = draft.category === "miracle";
  const advice =
    balanceReport &&
    (isMiracle && draft.costMp < balanceReport.recommendedMp
      ? `この強さなら、MPは${balanceReport.recommendedMp}以上が目安です。`
      : draft.price !== balanceReport.recommendedPrice
        ? `この強さなら、値段は¥${balanceReport.recommendedPrice}が目安です。`
        : null);

  return (
    <div
      className={`${sheetClass("clay")} grid gap-x-16 gap-y-8 px-5 py-8 sm:p-12 md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[22rem_minmax(0,1fr)]`}
    >
      <CardPreview
        draft={draft}
        tier={balanceReport?.tier ?? "standard"}
        uploadLimitBytes={uploadLimitBytes}
        onMetaChange={patch}
        onUploadSuccess={onUploadSuccess}
        onError={onError}
      />

      <div className="max-w-xl space-y-9">
        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_6rem] gap-3">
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
          </div>
          <Field label="説明" htmlFor="card-description">
            <textarea
              id="card-description"
              rows={2}
              value={draft.description}
              maxLength={400}
              onChange={(e) => patch({ description: e.target.value })}
              className={`${INPUT_CLASS} resize-none`}
            />
          </Field>
        </div>

        <section>
          <h2 className="mb-1 font-serif text-2xl font-medium">効果</h2>
          {knobs.length > 0 ? (
            knobs.map((knob) => (
              <Stepper
                key={`${knob.nodeId}:${knob.param}`}
                {...knob}
                onChange={(value) => onChange((prev) => turnKnob(prev, knob, value))}
              />
            ))
          ) : (
            <p className="text-sm text-ink-soft">
              このカードの効果に、変えられる数字はありません。
            </p>
          )}
        </section>

        <section>
          <h2 className="mb-1 font-serif text-2xl font-medium">
            {isMiracle ? "MPと値段" : "値段"}
          </h2>
          {isMiracle ? (
            <Stepper
              label="起こすのに払うMP"
              value={draft.costMp}
              min={0}
              max={40}
              onChange={(costMp) => patch({ costMp })}
            />
          ) : null}
          <Stepper
            label="売り買いの値段（¥）"
            value={draft.price}
            min={1}
            max={99}
            onChange={(price) => patch({ price })}
          />
          <div className="mt-4 space-y-2">
            {balanceError ? <Notice tone="error">{balanceError}</Notice> : null}
            {problems.map((v) => (
              <Notice key={`${v.code}_${v.nodeId ?? "card"}_${v.message}`} tone="error">
                {v.message}
              </Notice>
            ))}
            {advice && balanceReport ? (
              <Notice>
                <div className="flex flex-wrap items-center gap-3">
                  {advice}
                  <Button size="sm" onClick={() => onApplyRecommended(balanceReport)}>
                    目安に合わせる
                  </Button>
                </div>
              </Notice>
            ) : null}
          </div>
        </section>

        <SaveCard draft={draft} saving={saving} onSave={onSave} />

        {publicConfig?.ai.enabled ? (
          <details>
            <summary className="cursor-pointer text-sm text-ink-soft">言葉で相談してつくる</summary>
            <div className="mt-4 h-[32rem]">
              <AiAssistantPane
                draft={draft}
                publicConfig={publicConfig}
                onApplyProposal={onApplyProposal}
              />
            </div>
          </details>
        ) : null}
      </div>
    </div>
  );
}
