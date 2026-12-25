import type { BalanceReport, PublicConfig } from "@s4sa-field/shared";
import { Button, Notice } from "../components/ui";
import { formatPercent } from "../lib/format";
import type { EditorCardDraft } from "./types";

/** いまの効果の強さと、それに見合う MP・値段・引きやすさ。 */
export function StrengthPane({
  draft,
  maxPower,
  report: balanceReport,
  error: balanceError,
  onApplyRecommended,
}: {
  draft: EditorCardDraft;
  /** 通常のカードの上限 */
  maxPower?: PublicConfig["balance"]["maxStandardPower"];
  report: BalanceReport | null;
  error: string | null;
  onApplyRecommended: (report: BalanceReport) => void;
}) {
  const isException = balanceReport?.tier === "exception";
  /** 弱めるまでは作れないので、値段などの目安はまだ見せない */
  const isTooStrong = balanceReport?.violations.some(({ code }) => code === "TOO_STRONG");
  const isAsAdvised =
    balanceReport !== null &&
    balanceReport.costMp >= balanceReport.recommendedMp &&
    balanceReport.price === balanceReport.recommendedPrice &&
    balanceReport.effectiveDrawWeight === balanceReport.recommendedDrawWeight;

  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between">
        {balanceReport && !isTooStrong ? (
          <span className={`text-sm ${isException ? "text-gold" : "text-ink-soft"}`}>
            {isException ? "例外枠" : "通常のカード"}
          </span>
        ) : null}
      </div>
      {balanceError ? (
        <Notice tone="error">{balanceError}</Notice>
      ) : balanceReport ? (
        <div className="space-y-3 text-sm">
          <div>
            <div className="flex items-baseline justify-between">
              <span className="numerals text-3xl">{balanceReport.netPower}</span>
              {maxPower !== undefined ? (
                <span className="text-[13px] text-ink-faint">通常の上限 {maxPower}</span>
              ) : null}
            </div>
            {maxPower ? (
              <div className="mt-1.5 h-1.5 overflow-hidden bg-paper-edge">
                <div
                  className={`h-full ${balanceReport.valid ? "bg-ink" : "bg-blood"}`}
                  style={{
                    width: `${Math.max(0, Math.min(100, (balanceReport.netPower / maxPower) * 100))}%`,
                  }}
                />
              </div>
            ) : null}
          </div>

          <dl>
            {(
              [
                ...(draft.category === "miracle"
                  ? [["MP", balanceReport.costMp, `${balanceReport.recommendedMp}以上`] as const]
                  : []),
                ["値段", `¥${balanceReport.price}`, `¥${balanceReport.recommendedPrice}`],
                [
                  "引きやすさ",
                  balanceReport.effectiveDrawWeight,
                  balanceReport.recommendedDrawWeight,
                ],
                ["発動率", formatPercent(balanceReport.effectiveProcRate), null],
              ] as const
            ).map(([label, value, advice]) => (
              <div key={label} className="flex justify-between border-t border-rule py-2">
                <dt className="text-ink-soft">{label}</dt>
                <dd>
                  {value}
                  {advice !== null && !isTooStrong ? (
                    <span className="ml-2 font-normal text-ink-faint">目安 {advice}</span>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>

          {/* 作れないわけは、ボタンの横に出ている */}
          {balanceReport.valid
            ? balanceReport.violations.map((v) => (
                <Notice key={`${v.code}_${v.nodeId ?? "card"}_${v.message}`}>{v.message}</Notice>
              ))
            : null}

          {!isAsAdvised && !isTooStrong ? (
            <Button size="sm" className="w-full" onClick={() => onApplyRecommended(balanceReport)}>
              目安に合わせる
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-ink-faint">計算しています…</p>
      )}
    </section>
  );
}
