import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

/** 台に重ねる引き出し。狭い画面では下から、広い画面では右から出る。台はそのまま触れる。 */
export function EditorSheet({
  title,
  hidden = false,
  onClose,
  children,
}: {
  title: string;
  /** 中身の状態を残したまま、しまっておく */
  hidden?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement | null>(null);

  // キーボードで開いたとき、行き場をなくした焦点を引き出しの中へ移す
  // biome-ignore lint/correctness/useExhaustiveDependencies: 中身が替わったときも移し直す
  useEffect(() => {
    const focused = document.activeElement;
    if (!hidden && (!focused || focused === document.body)) {
      ref.current?.focus({ preventScroll: true });
    }
  }, [hidden, title]);

  return (
    <section
      ref={ref}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      aria-label={title}
      hidden={hidden}
      className="sheet-open absolute outline-none inset-x-0 bottom-0 z-30 max-h-[58%] overflow-y-auto overscroll-contain border-t border-ink bg-paper sm:top-16 sm:left-auto sm:max-h-none sm:w-96 sm:border-t-0 sm:border-l short:top-14 short:left-auto short:max-h-none short:w-[22.5rem] short:border-t-0 short:border-l"
    >
      <header className="sticky top-0 z-10 flex items-center justify-between bg-paper py-2 pr-2 pl-5">
        <h2 className="font-serif text-xl">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="閉じる"
          className="p-2.5 text-ink-soft hover:text-ink"
        >
          <X className="h-5 w-5" />
        </button>
      </header>
      <div className="pb-safe px-5 pt-1">
        <div className="pb-5">{children}</div>
      </div>
    </section>
  );
}
