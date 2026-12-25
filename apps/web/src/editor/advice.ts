import type { BalanceFix, BalanceReport, BalanceViolation } from "@s4sa-field/shared";
import type { EditorCardDraft } from "./types";

/** 作れるカードについて、1つだけ伝えること。止めはしない。MPと値段は、押せば目安に合う */
export function adviceOf(
  { category, costMp, price }: EditorCardDraft,
  { violations, recommendedMp, recommendedPrice }: BalanceReport,
): Pick<BalanceViolation, "message" | "fix"> | undefined {
  const warning = violations.find(({ severity }) => severity === "warning");
  if (warning) return warning;

  const mp = { param: "costMp", from: costMp, to: recommendedMp };
  const cost = { param: "price", from: price, to: recommendedPrice };
  const isShort = category === "miracle" && mp.from < mp.to;
  const isOff = cost.from !== cost.to;
  const advise = (reason: string, ...numbers: BalanceFix["numbers"]) => ({
    message: reason,
    fix: { reason, action: "合わせる", numbers },
  });
  // どちらもずれていれば、1回で済むようにまとめる
  if (isShort && isOff) return advise(`目安はMP${mp.to}以上、値段¥${cost.to}`, mp, cost);
  if (isShort) return advise(`MPの目安は${mp.to}以上`, mp);
  return isOff ? advise(`値段の目安は¥${cost.to}`, cost) : undefined;
}
