import type { BalanceReport } from "@s4sa-field/shared";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { describeError } from "../lib/errors";
import type { EditorCardDraft } from "./types";

/** 編集中のカードの強さを、手が止まるたびに測り直す。 */
export function useBalanceReport(draft: EditorCardDraft, enabled: boolean) {
  const [report, setReport] = useState<BalanceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { effectGraph, graphId, category, costMp, costGold, drawWeight, element } = draft;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const next = await api.evaluateCardBalance({
          effectGraph: { ...effectGraph, id: graphId },
          category,
          costMp,
          costGold,
          drawWeight,
          element,
        });
        if (cancelled) return;
        setReport(next);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(describeError(err, "強さを計算できませんでした。"));
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, effectGraph, graphId, category, costMp, costGold, drawWeight, element]);

  return { report, error };
}
