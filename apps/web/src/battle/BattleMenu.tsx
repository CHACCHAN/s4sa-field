import type { BattleEvent } from "@s4sa-field/shared";
import { Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui";
import { getSoundLevel, playSound, SOUND_LEVELS, setSoundLevel } from "../sound/player";

/** 対戦中のメニュー。ふだんは使わないものを、ここにまとめてしまっておく。 */
export function BattleMenu({
  log,
  fast,
  leaveLabel,
  confirmLeave,
  onToggleFast,
  onHelp,
  onLeave,
}: {
  log: readonly BattleEvent[];
  fast: boolean;
  leaveLabel: string;
  /** 抜けると負けになるとき、もう一度たしかめる */
  confirmLeave: boolean;
  onToggleFast: () => void;
  onHelp: () => void;
  onLeave: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [soundLevel, setSoundLevelState] = useState(getSoundLevel);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const logRef = useRef<HTMLOListElement | null>(null);

  // 記録は枠の中だけを末尾へ送る（ページ全体は動かさない）
  const count = log.length;
  useEffect(() => {
    const list = logRef.current;
    if (list && open && count > 0) list.scrollTop = list.scrollHeight;
  }, [count, open]);

  // 外を押すか Esc で閉じる
  useEffect(() => {
    if (!open) return;
    const onPress = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      rootRef.current?.querySelector("button")?.focus();
      setOpen(false);
    };
    window.addEventListener("pointerdown", onPress);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPress);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const cycleSound = () => {
    const index = SOUND_LEVELS.findIndex((entry) => entry.id === soundLevel);
    const next = SOUND_LEVELS[(index + 1) % SOUND_LEVELS.length]?.id ?? "normal";
    setSoundLevel(next);
    setSoundLevelState(next);
    playSound("yourTurn");
  };

  return (
    <div ref={rootRef} className="pointer-events-auto relative ml-auto">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setAsking(false);
          setOpen((prev) => !prev);
        }}
        className="flex h-11 items-center gap-1.5 px-3 text-[15px] transition-colors hover:bg-ink/10"
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        <span className="short:sr-only">{open ? "閉じる" : "メニュー"}</span>
      </button>
      {open ? (
        <div className="absolute top-full right-0 w-72 space-y-3 border border-ink bg-paper p-4 short:max-h-[calc(100dvh-3.5rem)] short:overflow-y-auto">
          <div className="grid grid-cols-2 gap-2">
            <Button
              className="col-span-2"
              onClick={() => {
                // 遊び方を閉じたあと、メニューのボタンへ戻れるようにする
                rootRef.current?.querySelector("button")?.focus();
                setOpen(false);
                onHelp();
              }}
            >
              遊び方
            </Button>
            <Button size="sm" aria-pressed={fast} onClick={onToggleFast}>
              進み方: {fast ? "速い" : "ふつう"}
            </Button>
            <Button size="sm" onClick={cycleSound}>
              音: {SOUND_LEVELS.find((entry) => entry.id === soundLevel)?.label}
            </Button>
          </div>
          <div>
            <h2 className="font-serif text-lg">これまでの流れ</h2>
            <ol
              ref={logRef}
              className="mt-2 max-h-56 space-y-1.5 overflow-y-auto border-y border-rule py-2 text-sm leading-relaxed text-ink-soft"
            >
              {log.map((event) => (
                <li key={event.seq}>{event.message}</li>
              ))}
            </ol>
          </div>
          <Button
            variant={asking ? "danger" : "quiet"}
            className="w-full"
            onClick={() => (confirmLeave && !asking ? setAsking(true) : onLeave())}
          >
            {asking ? `本当に${leaveLabel}` : leaveLabel}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
