import { X } from "lucide-react";
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef } from "react";

/* 画面全体で使う部品。ページ側では独自のボタンや入力欄のスタイルを書かない。 */

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-ink text-paper hover:bg-ink-soft",
  secondary: "border border-ink/25 bg-paper text-ink hover:border-ink",
  quiet: "text-ink-soft hover:bg-paper-edge hover:text-ink",
  danger: "border border-blood/40 bg-paper text-blood hover:border-blood hover:bg-blood-wash",
};

const BUTTON_SIZES = {
  sm: "gap-1.5 px-3 py-1.5 text-[13px]",
  md: "gap-2 px-4 py-2.5 text-sm",
  lg: "gap-2 px-7 py-3.5 text-base",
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
      className={`inline-flex items-center justify-center rounded-lg font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
      {...rest}
    />
  );
}

export const INPUT_CLASS =
  "w-full rounded-lg border border-ink/25 bg-white px-3 py-2.5 text-sm text-ink placeholder:text-ink-faint/80 transition-colors hover:border-ink/50 focus:border-ink focus:outline-none disabled:opacity-50";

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
      className="inline-flex rounded-lg border border-ink/20 bg-paper-deep p-0.5"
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

export function CheckRow({
  checked,
  disabled,
  label,
  hint,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  hint?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4.5 w-4.5 shrink-0 accent-ink"
      />
      <span>
        <span className="font-medium">{label}</span>
        {hint ? <span className="mt-0.5 block text-[13px] text-ink-faint">{hint}</span> : null}
      </span>
    </label>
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
      className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm ${NOTICE_TONES[tone]} ${className}`}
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

export function PageHeader({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-5 pt-4 pb-9 sm:flex-row sm:items-end sm:justify-between sm:pt-8">
      <div className="max-w-xl">
        <h1 className="font-serif text-[34px] leading-tight font-medium sm:text-[44px]">{title}</h1>
        {children ? <p className="mt-3 leading-relaxed text-ink-soft">{children}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

/** 見出しと罫線だけで区切る節。枠で囲わない。 */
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
    <section className="border-t border-ink/80 pt-5 pb-12">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-2xl font-medium">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg bg-paper-deep px-5 py-10 text-center text-sm text-ink-soft">
      {children}
    </p>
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
      className={`m-auto rounded-xl bg-paper text-ink backdrop:bg-night/70 ${className}`}
    >
      {/* 長い中身を送っても、閉じるボタンは右上に残す */}
      <div className="sticky top-3 z-10 h-0">
        <button
          type="button"
          onClick={() => ref.current?.close()}
          aria-label="閉じる"
          className="absolute top-0 right-3 rounded-lg bg-paper p-2 text-ink-soft hover:bg-paper-edge hover:text-ink"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="p-5 sm:p-8">{children}</div>
    </dialog>
  );
}
