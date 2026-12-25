import { useEffect } from "react";

/** いま離れると失われるものがあるときの、たずねる文 */
let question: string | null = null;

/** `message` がある間は、端末の「戻る」や閉じる操作の前に、離れてよいかをたずねる。 */
export function useLeaveGuard(message: string | null): void {
  useEffect(() => {
    if (!message) return;
    question = message;
    const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      question = null;
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [message]);
}

export function mayLeave(): boolean {
  return question === null || window.confirm(question);
}
