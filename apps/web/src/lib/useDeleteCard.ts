import { useState } from "react";
import { api } from "./api";
import { describeError } from "./errors";

/** 作ったカードを、たしかめてから消す。消せたら true、やめたときや失敗したときは false を返す。 */
export function useDeleteCard(onError: (message: string) => void) {
  const [deleting, setDeleting] = useState(false);
  const deleteCard = async (id: string, name: string): Promise<boolean> => {
    if (!window.confirm(`「${name}」を削除しますか？ 元には戻せません。`)) return false;
    setDeleting(true);
    try {
      await api.deleteCard(id);
      return true;
    } catch (err) {
      onError(describeError(err, "削除できませんでした。もう一度お試しください。"));
      return false;
    } finally {
      setDeleting(false);
    }
  };
  return { deleting, deleteCard };
}
