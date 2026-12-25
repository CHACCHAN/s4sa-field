import type { BalanceReport, BalanceViolation } from "@s4sa-field/shared";
import type { EditorCardDraft } from "./types";

/** 作れるカードについて、1つだけ伝えること。止めはしない。値段は、押せば目安に合う */
export function adviceOf(
  { category, costMp, price }: EditorCardDraft,
  { violations, recommendedMp, recommendedPrice }: BalanceReport,
): Pick<BalanceViolation, "message" | "fix"> | undefined {
  const warning = violations.find(({ severity }) => severity === "warning");
  if (warning) return warning;
  if (category === "miracle" && costMp < recommendedMp) {
    return { message: `MPの目安は${recommendedMp}以上` };
  }
  if (price === recommendedPrice) return undefined;
  const reason = `値段の目安は¥${recommendedPrice}`;
  const numbers = [{ param: "price", from: price, to: recommendedPrice }];
  return { message: reason, fix: { reason, action: "合わせる", numbers } };
}
