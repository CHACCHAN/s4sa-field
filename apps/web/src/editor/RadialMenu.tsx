import { type LucideIcon, X } from "lucide-react";
import { type CSSProperties, useEffect, useRef } from "react";
import { ArtImage } from "../components/ArtImage";
import { statusArt } from "../lib/art";

export interface RadialItem {
  key: string;
  label: string;
  icon: LucideIcon;
  /** 印の代わりに絵を出すもの */
  statusId?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

const ITEM = 60;
/** 輪のふちに刻む目盛りの角度 */
const TICKS = Array.from({ length: 48 }, (_, nth) => nth * 7.5);

/** 長押ししたところに開く、星図の輪のメニュー。選ぶと閉じるか、次の輪に替わる。 */
export function RadialMenu({
  label,
  at,
  items,
  onBack,
  onClose,
}: {
  label: string;
  /** 開く場所。画面からはみ出すときは、内側へ寄せる */
  at: { x: number; y: number };
  items: readonly RadialItem[];
  /** ひとつ前の輪へ戻る。はじめの輪では渡さない */
  onBack?: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  /** 開いたあとに、あらためて押されたか */
  const pressed = useRef(false);
  // 部品が多いほど、輪を広げる
  const radius = Math.max(86, (items.length * (ITEM + 4)) / (2 * Math.PI));
  const half = radius + ITEM / 2 + 6;
  const inside = (value: number, size: number) =>
    Math.max(half, Math.min(Math.max(half, size - half), value));

  // biome-ignore lint/correctness/useExhaustiveDependencies: 輪が替わるたびに、はじめの項目へ移る
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("[data-item]:not(:disabled)")?.focus({
      preventScroll: true,
    });
  }, [label]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 外側を押すと閉じる。キーボードでは Esc で閉じる
    <div
      className="fixed inset-0 z-50 touch-none"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      onPointerDownCapture={() => {
        pressed.current = true;
      }}
      onClickCapture={(event) => {
        // 長押しした指を離しただけのときは、押したことにしない（キーボードは detail が 0）
        if (!pressed.current && event.detail > 0) event.stopPropagation();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={ref}
        role="menu"
        aria-label={label}
        style={
          {
            left: inside(at.x, window.innerWidth),
            top: inside(at.y, window.innerHeight),
            "--half": `${half}px`,
          } as CSSProperties
        }
        className="absolute h-0 w-0"
      >
        <div key={label} className="ring-open absolute -top-(--half) -left-(--half)">
          <svg
            viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}
            aria-hidden="true"
            className="pointer-events-none h-[calc(var(--half)*2)] w-[calc(var(--half)*2)] fill-none stroke-ink-faint"
          >
            <circle r={half - 1} className="fill-paper/95 stroke-ink/60" />
            <circle r={radius} strokeDasharray="1 5" strokeWidth="2" />
            <circle r={radius - ITEM / 2 - 5} />
            {TICKS.map((degrees) => (
              <line
                key={degrees}
                x1={half - 1}
                x2={half - (degrees % 30 === 0 ? 9 : 5)}
                transform={`rotate(${degrees})`}
              />
            ))}
          </svg>
          {items.map((item, nth) => {
            const angle = (nth / items.length) * 2 * Math.PI - Math.PI / 2;
            const art = item.statusId ? statusArt(item.statusId) : undefined;
            return (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                data-item
                disabled={item.disabled}
                onClick={item.onSelect}
                style={{
                  left: half + Math.cos(angle) * radius - ITEM / 2,
                  top: half + Math.sin(angle) * radius - ITEM / 2,
                  width: ITEM,
                  height: ITEM,
                }}
                className={`absolute flex flex-col items-center justify-center gap-1 rounded-full bg-paper transition-colors hover:bg-ink hover:text-paper focus-visible:bg-ink focus-visible:text-paper disabled:pointer-events-none disabled:opacity-35 ${item.danger ? "text-blood" : ""}`}
              >
                {art ? (
                  <span className="h-7 w-7 overflow-hidden rounded-full">
                    <ArtImage art={art} width={28} />
                  </span>
                ) : (
                  <item.icon aria-hidden="true" className="h-5 w-5" strokeWidth={1.6} />
                )}
                <span className="text-[11px] leading-none whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            aria-label={onBack ? "ひとつ前に戻る" : "閉じる"}
            onClick={onBack ?? onClose}
            style={{ left: half - 28, top: half - 28 }}
            className="absolute flex h-14 w-14 flex-col items-center justify-center gap-1 rounded-full font-dot text-xs text-ink-soft hover:text-ink"
          >
            {onBack ? label : <X className="h-5 w-5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
