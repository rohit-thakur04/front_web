"use client";

import Link from "next/link";
import { Icon, type IconName } from "./icons";

/** Page title bar with an optional subtitle and right-aligned actions. */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    /* A hairline under the header, so a page reads as a titled document rather
       than a title that happens to sit above some panels. Appears on every
       screen from this one place. */
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
      <div>
        <h1 className="text-[1.375rem] font-semibold tracking-[-0.015em]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A titled band of content, used to group stat tiles by area on the dashboard. */
export function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-7">
      {/* The display serif at a small size, in sentence case: it leads the eye
          without shouting, which the old all-caps eyebrow did. */}
      <h2 className="mb-3 font-[family-name:var(--font-display)] text-[15px] font-semibold tracking-[-0.005em] text-slate-800">
        {title}
      </h2>
      {children}
    </section>
  );
}

type Tone = "blue" | "green" | "violet" | "amber" | "slate" | "rose";

// One neutral icon treatment. A different tint per tile was decoration that
// said nothing, and it fought the coral accent; colour now means a problem.
const NEUTRAL = { bg: "bg-slate-100", fg: "text-slate-600" };
const TONE: Record<Tone, { bg: string; fg: string }> = {
  blue: NEUTRAL,
  green: NEUTRAL,
  violet: NEUTRAL,
  amber: NEUTRAL,
  slate: NEUTRAL,
  rose: { bg: "bg-rose-50", fg: "text-rose-600" },
};

/** KPI tile: label, tinted icon, big value, and a small status pill. */
export function StatTile({
  label,
  value,
  icon,
  tone = "blue",
  // No default: a tile only shows a pill when the caller has something real to
  // say. The old default read "in range" on every tile, implying a date filter
  // the app does not have.
  badge = "",
}: {
  label: string;
  value: string | number;
  icon: IconName;
  tone?: Tone;
  badge?: string;
}) {
  const IconEl = Icon[icon];
  const t = TONE[tone];
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-[var(--ark-shadow-rest)]">
      <div className="flex items-start justify-between">
        <span className="text-sm text-slate-500">{label}</span>
        <span
          className={`flex h-9 w-9 items-center justify-center rounded-md ${t.bg} ${t.fg}`}
        >
          <IconEl />
        </span>
      </div>
      <div className="mt-6 flex items-baseline gap-2">
        {/* Tabular figures, so a row of tiles lines up on the digits instead of
            jittering as the numbers change. */}
        <span className="text-[1.75rem] font-semibold tracking-[-0.02em] tabular-nums">
          {value}
        </span>
        {badge && (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
            {badge}
          </span>
        )}
      </div>
    </div>
  );
}

export interface Figure {
  label: string;
  value: string | number;
  /** Where the figure leads, when there is a screen behind it. */
  href?: string;
  /** The one key figure on the band, drawn in the brand accent. */
  accent?: boolean;
  /** A figure that is a problem right now. */
  danger?: boolean;
  note?: string;
}

/**
 * A band of figures divided by hairlines, read left to right like a ledger
 * line. Replaces a row of identical icon cards: one surface, figures in the
 * display serif, and only the figures with a screen behind them are links.
 */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 lg:grid-cols-4">
      {items.map((f) => {
        const body = (
          <>
            <span className="text-sm text-slate-500">{f.label}</span>
            <span
              className={`mt-3 block font-[family-name:var(--font-display)] text-[2rem] leading-none font-semibold tracking-[-0.02em] tabular-nums ${
                f.danger ? "text-rose-600" : f.accent ? "text-[var(--ark-primary)]" : "text-slate-900"
              }`}
            >
              {f.value}
            </span>
            {f.note && <span className="mt-2 block text-xs text-slate-500">{f.note}</span>}
          </>
        );
        const cell = "block bg-white px-5 py-4";
        return f.href ? (
          <Link
            key={f.label}
            href={f.href}
            className={`${cell} transition-colors hover:bg-slate-50 focus-visible:relative focus-visible:z-10`}
          >
            {body}
          </Link>
        ) : (
          <div key={f.label} className={cell}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** A segmented choice between a few mutually exclusive options. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly { key: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          onClick={() => onChange(o.key)}
          className={`rounded px-3 py-1 text-sm transition-colors ${
            value === o.key
              ? "bg-[var(--ark-ink)] font-medium text-[var(--ark-ink-inverse)]"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** iOS-style toggle switch matching the reference plan editor. */
export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition duration-200 ${
        checked ? "bg-blue-600" : "bg-slate-300 hover:bg-slate-400"
      }`}
    >
      {/* Eased rather than linear: a switch that decelerates into place reads
          as a physical thing being flipped. */}
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${
          checked ? "translate-x-5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

/** Plain surface card used across the feature pages. */
export function Card({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white shadow-[var(--ark-shadow-rest)] transition-[border-color,box-shadow] duration-200 ${className}`}
    >
      {children}
    </div>
  );
}
