import { X } from "lucide-react";
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef } from "react";

/* 画面全体で使う部品。ページ側では独自のボタンや入力欄のスタイルを書かない。 */

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-ink text-paper hover:bg-ink-soft",
  secondary: "border border-ink/35 bg-paper text-ink hover:border-ink",
  quiet: "text-ink-soft hover:bg-paper-edge hover:text-ink",
  danger: "border border-blood/40 bg-paper text-blood hover:border-blood hover:bg-blood-wash",
};

const BUTTON_SIZES = {
  sm: "gap-1.5 rounded-lg px-3 py-1.5 text-[13px]",
  md: "gap-2 rounded-xl px-5 py-2.5 text-[15px]",
  lg: "gap-2 rounded-2xl px-8 py-4 text-lg",
};

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: keyof typeof BUTTON_SIZES;
}) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
      {...rest}
    />
  );
}

export const INPUT_CLASS =
  "w-full rounded-xl border border-ink/25 bg-field px-4 py-3 text-base text-ink placeholder:text-ink-faint/80 transition-colors hover:border-ink/50 focus:border-ink focus:outline-none disabled:opacity-50";

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {children}
      {hint ? <p className="mt-1.5 text-[13px] text-ink-faint">{hint}</p> : null}
    </div>
  );
}

/** 2〜3 個の選択肢から 1 つを選ぶ切り替え。 */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  disabled = false,
  size = "md",
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  disabled?: boolean;
  size?: "sm" | "md";
  onChange: (value: T) => void;
}) {
  return (
    <fieldset
      aria-label={label}
      className="inline-flex rounded-xl border border-ink/20 bg-ink/5 p-1"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={`flex-1 rounded-md whitespace-nowrap transition-colors disabled:opacity-50 ${
              size === "sm" ? "px-2.5 py-1 text-[13px]" : "px-4 py-2 text-sm"
            } ${active ? "bg-ink font-medium text-paper" : "text-ink-soft hover:text-ink"}`}
          >
            {option.label}
          </button>
        );
      })}
    </fieldset>
  );
}

export type NoticeTone = "info" | "success" | "error";

const NOTICE_TONES: Record<NoticeTone, string> = {
  info: "border-ink/40 bg-paper-deep text-ink",
  success: "border-moss bg-moss-wash text-ink",
  error: "border-blood bg-blood-wash text-ink",
};

export function Notice({
  tone = "info",
  children,
  onDismiss,
  className = "",
}: {
  tone?: NoticeTone;
  children: ReactNode;
  onDismiss?: () => void;
  className?: string;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-[15px] ${NOTICE_TONES[tone]} ${className}`}
    >
      <div>{children}</div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="閉じる"
          className="-mr-1 rounded p-1 text-ink-soft hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

/** 見出しと余白だけで区切る節。枠で囲わない。 */
export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="pt-12">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-3xl font-medium">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-3xl bg-paper-deep px-6 py-12 text-center text-ink-soft">{children}</p>
  );
}

/** 画面の上に重ねて開く小窓。Esc キー、右上のボタン、外側を押すことで閉じる。 */
export function Dialog({
  label,
  className = "",
  onClose,
  children,
}: {
  label: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは Esc で閉じられる
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      aria-label={label}
      className={`on-paper m-auto rounded-3xl bg-paper backdrop:bg-night/80 ${className}`}
    >
      {/* 長い中身を送っても、閉じるボタンは右上に残す */}
      <div className="sticky top-3 z-10 h-0">
        <button
          type="button"
          onClick={() => ref.current?.close()}
          aria-label="閉じる"
          className="absolute top-0 right-3 rounded-full bg-paper p-2.5 text-ink-soft hover:bg-paper-edge hover:text-ink"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="p-6 sm:p-9">{children}</div>
    </dialog>
  );
}
