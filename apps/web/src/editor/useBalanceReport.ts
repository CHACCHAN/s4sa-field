import type { BalanceReport, EffectGraphV1 } from "@s4sa-field/shared";
import { useEffect, useState } from "react";
import { ApiRequestError, api } from "../lib/api";
import { describeError } from "../lib/errors";
import type { EditorCardDraft } from "./types";

const RETRY_MS = 3000;

/** 通信やサーバーの一時的な失敗か。カードのまちがいではないので、保存を止めずに確かめ直す */
function isTemporary(err: unknown): boolean {
  return !(err instanceof ApiRequestError) || err.status >= 500 || err.status === 429;
}

/** 編集中のカードの強さを、手が止まるたびに測り直す。 */
export function useBalanceReport(draft: EditorCardDraft, enabled: boolean) {
  const [report, setReport] = useState<BalanceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { effectGraph, graphId, category, costMp, price, drawWeight, element } = draft;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer = 0;
    const measure = async () => {
      try {
        const next = await api.evaluateCardBalance({
          effectGraph: { ...effectGraph, id: graphId },
          category,
          costMp,
          price,
          drawWeight,
          element,
        });
        if (cancelled) return;
        setReport(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        const temporary = isTemporary(err);
        setError(temporary ? null : describeError(err, "強さを計算できませんでした。"));
        if (temporary) timer = window.setTimeout(measure, RETRY_MS);
      }
    };
    timer = window.setTimeout(measure, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, effectGraph, graphId, category, costMp, price, drawWeight, element]);

  return { report, error };
}

/** 配線のまちがいを、手が止まるたびに確かめる。問題が無ければ null。 */
export function useWiringError(graph: EffectGraphV1, enabled: boolean): string | null {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer = 0;
    const check = async () => {
      try {
        const { errors } = await api.validateEffectGraph({ effectGraph: graph });
        if (!cancelled) setMessage(errors?.[0]?.message ?? null);
      } catch (err) {
        if (cancelled) return;
        const temporary = isTemporary(err);
        setMessage(temporary ? null : describeError(err, "配線を確かめられませんでした。"));
        if (temporary) timer = window.setTimeout(check, RETRY_MS);
      }
    };
    timer = window.setTimeout(check, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [graph, enabled]);
  return message;
}
