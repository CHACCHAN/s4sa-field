import type { CardTier, SimulateCardResponse, SimulateMode } from "@s4sa-field/shared";
import { useState } from "react";
import { Button, Notice, Segmented } from "../components/ui";
import { api } from "../lib/api";
import { describeError } from "../lib/errors";
import { formatPercent } from "../lib/format";
import { draftToCandidateCard, type EditorCardDraft } from "./types";

/** つくりかけのカードを入れた対戦を何度も行い、手ごたえを測る。 */
export function TrialPane({ draft, tier }: { draft: EditorCardDraft; tier: CardTier }) {
  const [simMode, setSimMode] = useState<SimulateMode>("1v1");
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<SimulateCardResponse | null>(null);

  const runSimulation = async () => {
    setSimLoading(true);
    setSimError(null);
    try {
      const candidate = draftToCandidateCard(draft, tier);
      const res = await api.simulateCard({
        candidateCard: {
          id: candidate.id,
          name: candidate.name,
          description: candidate.description,
          category: draft.category,
          element: candidate.element,
          tier: candidate.tier,
          costMp: candidate.costMp,
          price: candidate.price,
          drawWeight: candidate.drawWeight,
          effectGraph: candidate.effectGraph,
          vfxPreset: candidate.vfxPreset,
        },
        mode: simMode,
        trials: 100,
      });
      setSimResult(res);
    } catch (err) {
      setSimError(describeError(err, "試し撃ちできませんでした。もう一度お試しください。"));
    } finally {
      setSimLoading(false);
    }
  };

  return (
    <section>
      <p className="mb-3 text-[13px] text-ink-soft">
        このカードを入れた対戦を100回行い、手ごたえを測ります。
      </p>
      <div className="flex gap-2">
        <Segmented
          label="試す人数"
          size="sm"
          value={simMode}
          options={[
            { value: "1v1", label: "2人" },
            { value: "4p", label: "4人" },
          ]}
          onChange={setSimMode}
        />
        <Button
          size="sm"
          className="flex-1"
          disabled={simLoading}
          onClick={() => void runSimulation()}
        >
          {simLoading ? "試しています…" : "試し撃ちする"}
        </Button>
      </div>
      {simError ? (
        <Notice tone="error" className="mt-3">
          {simError}
        </Notice>
      ) : null}
      {simResult ? (
        <>
          <dl className="mt-3 text-sm">
            {(
              [
                ["1回あたりのダメージ", simResult.avgDamageDealt.toFixed(1)],
                ["発動率", formatPercent(simResult.procRateObserved)],
                ["勝率", formatPercent(simResult.winRate)],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex justify-between border-t border-rule py-2">
                <dt className="text-ink-soft">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {simResult.sampleLogs.length > 0 ? (
            <details className="text-[13px]">
              <summary className="cursor-pointer text-ink-soft">1戦目の記録</summary>
              <ol className="mt-2 max-h-40 space-y-1 overflow-y-auto bg-paper-deep p-3 leading-relaxed">
                {simResult.sampleLogs.map((line, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 記録は追記も並べ替えもされない
                  <li key={i}>{line}</li>
                ))}
              </ol>
            </details>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
