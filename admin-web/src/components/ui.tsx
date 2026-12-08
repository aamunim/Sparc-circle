"use client";

import React, { useEffect } from "react";
import { ChevronRight, Loader2, RefreshCw, X } from "lucide-react";

/* ============================================================
   SPARC v5.0 "Calm Academic Studio" UI primitives.
   All colors come from semantic tokens (light + dark aware).
   Exported API of the original primitives is unchanged.
   ============================================================ */

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`bg-surface text-ink p-5 rounded-card border border-line/70 shadow-card ${className}`}>
      {children}
    </div>
  );
}

export function SectionTitle({
  children,
  onRefresh,
  loading,
  right,
}: {
  children: React.ReactNode;
  onRefresh?: () => void;
  loading?: boolean;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
      <h2 className="text-base font-semibold text-ink tracking-tight">{children}</h2>
      <div className="flex items-center gap-2">
        {right}
        {onRefresh && (
          <button
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border border-line text-muted hover:text-ink hover:bg-surface-2 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        )}
      </div>
    </div>
  );
}

export function Btn({
  children,
  onClick,
  variant = "primary",
  disabled,
  busy,
  type = "button",
  className = "",
  title,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost" | "danger" | "amber" | "soft" | "text";
  disabled?: boolean;
  busy?: boolean;
  type?: "button" | "submit";
  className?: string;
  title?: string;
}) {
  const styles = {
    primary: "bg-brand hover:bg-brand-strong text-brand-on shadow-sm",
    ghost: "border border-line bg-surface hover:bg-surface-2 text-ink",
    danger: "bg-danger hover:opacity-90 text-white",
    amber: "bg-gold hover:opacity-90 text-white",
    soft: "bg-brand-soft hover:opacity-90 text-brand",
    text: "text-brand hover:bg-brand-soft",
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      title={title}
      disabled={disabled || busy}
      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition disabled:opacity-50 cursor-pointer ${styles} ${className}`}
    >
      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      {children}
    </button>
  );
}

export function Pill({
  children,
  tone = "slate",
}: {
  children: React.ReactNode;
  tone?: "slate" | "green" | "emerald" | "red" | "amber" | "blue";
}) {
  const t = {
    slate: "bg-surface-2 text-muted",
    green: "bg-brand-soft text-brand",
    emerald: "bg-brand-soft text-brand",
    red: "bg-danger/10 text-danger",
    amber: "bg-gold-soft text-gold",
    blue: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${t}`}>
      {children}
    </span>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted py-6 text-center">{children}</p>;
}

export function Loading({ label = "Loading from server…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-10 text-muted text-sm gap-2">
      <Loader2 className="w-4 h-4 animate-spin" /> {label}
    </div>
  );
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="bg-danger/10 border border-danger/30 text-danger text-xs px-3 py-2 rounded-xl mb-3">{message}</div>
  );
}

export const inputCls =
  "border border-line bg-surface text-ink placeholder:text-muted rounded-xl px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand/50";

/* ---------------------------- v5.0 additions ---------------------------- */

/** Page header: title + optional subtitle + right-side actions. */
export function PageHeader({
  title,
  subtitle,
  right,
  className = "",
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-end justify-between gap-3 mb-5 ${className}`}>
      <div className="min-w-0">
        <h1 className="text-xl font-semibold text-ink tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-muted mt-0.5">{subtitle}</p>}
      </div>
      {right && <div className="flex items-center gap-2">{right}</div>}
    </div>
  );
}

/** Card with an optional heading row. */
export function SectionCard({
  title,
  subtitle,
  right,
  children,
  className = "",
  padded = true,
}: {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={`bg-surface text-ink rounded-card border border-line/70 shadow-card ${padded ? "p-5" : ""} ${className}`}>
      {(title || right) && (
        <div className={`flex items-start justify-between gap-3 ${padded ? "mb-4" : "px-5 pt-5 mb-3"}`}>
          <div className="min-w-0">
            {title && <h3 className="text-[15px] font-semibold text-ink">{title}</h3>}
            {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/** Segmented control. Only one option active at a time. */
export function SegmentedPills<T extends string>({
  options,
  value,
  onChange,
  className = "",
  size = "md",
}: {
  options: { key: T; label: React.ReactNode; icon?: React.ElementType; badge?: React.ReactNode }[];
  value: T;
  onChange: (key: T) => void;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div
      role="tablist"
      className={`inline-flex max-w-full overflow-x-auto no-scrollbar items-center gap-1 p-1 rounded-full bg-surface-2 border border-line/60 ${className}`}
    >
      {options.map((o) => {
        const active = o.key === value;
        const Icon = o.icon;
        return (
          <button
            key={o.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.key)}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-full font-medium transition cursor-pointer whitespace-nowrap ${
              size === "sm" ? "px-3 py-1 text-xs" : "px-4 py-1.5 text-sm"
            } ${active ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink"}`}
          >
            {Icon && <Icon className="w-4 h-4" />}
            {o.label}
            {o.badge}
          </button>
        );
      })}
    </div>
  );
}

/** Big calm hero card with eyebrow, title, body and one primary action. */
export function HeroCard({
  eyebrow,
  title,
  body,
  action,
  aside,
  progress,
  className = "",
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  body?: React.ReactNode;
  action?: React.ReactNode;
  aside?: React.ReactNode;
  progress?: number;
  className?: string;
}) {
  return (
    <section
      className={`relative overflow-hidden rounded-card bg-brand text-brand-on p-6 shadow-card ${className}`}
    >
      <div className="pointer-events-none absolute -right-16 -top-16 w-56 h-56 rounded-full bg-white/10" />
      <div className="relative flex flex-col sm:flex-row sm:items-end gap-5">
        <div className="flex-1 min-w-0">
          {eyebrow && <p className="text-xs font-medium uppercase tracking-wider text-white/70">{eyebrow}</p>}
          <h2 className="text-xl font-semibold mt-1 leading-snug">{title}</h2>
          {body && <div className="text-sm text-white/80 mt-1.5">{body}</div>}
          {typeof progress === "number" && (
            <div className="mt-4 h-1.5 rounded-full bg-white/20 overflow-hidden max-w-sm">
              <div className="h-full bg-gold rounded-full" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
            </div>
          )}
          {action && <div className="mt-5">{action}</div>}
        </div>
        {aside}
      </div>
    </section>
  );
}

/** Primary button style for use on top of HeroCard. */
export const heroBtnCls =
  "inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-[#0F5132] text-sm font-semibold shadow-sm hover:bg-white/90 transition cursor-pointer";

/** Small stat tile. */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  onClick,
  children,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ElementType;
  onClick?: () => void;
  children?: React.ReactNode;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`text-left w-full bg-surface rounded-card border border-line/70 shadow-card p-4 ${
        onClick ? "hover:border-brand/40 transition cursor-pointer" : ""
      }`}
    >
      <div className="flex items-center gap-2 text-xs text-muted">
        {Icon && <Icon className="w-4 h-4" />}
        {label}
      </div>
      <div className="text-2xl font-semibold text-ink mt-1.5">{value}</div>
      {hint && <div className="text-xs text-muted mt-0.5">{hint}</div>}
      {children}
    </Tag>
  );
}

/** Tappable settings-style row. */
export function ListRow({
  icon: Icon,
  title,
  subtitle,
  right,
  onClick,
  danger,
}: {
  icon?: React.ElementType;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  onClick?: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-surface-2 transition cursor-pointer first:rounded-t-card last:rounded-b-card"
    >
      {Icon && (
        <span
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
            danger ? "bg-danger/10 text-danger" : "bg-brand-soft text-brand"
          }`}
        >
          <Icon className="w-[18px] h-[18px]" />
        </span>
      )}
      <span className="flex-1 min-w-0">
        <span className={`block text-sm font-medium ${danger ? "text-danger" : "text-ink"}`}>{title}</span>
        {subtitle && <span className="block text-xs text-muted truncate">{subtitle}</span>}
      </span>
      {right ?? <ChevronRight className="w-4 h-4 text-muted" />}
    </button>
  );
}

/** Slide-over drawer (right on desktop) / bottom sheet (mobile). */
export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  side = "right",
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  side?: "right" | "left" | "bottom";
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const panelPos =
    side === "bottom"
      ? "inset-x-0 bottom-0 max-h-[88vh] rounded-t-card"
      : side === "left"
      ? `left-0 inset-y-0 w-full ${width}`
      : `inset-x-0 bottom-0 max-h-[88vh] rounded-t-card sm:left-auto sm:right-0 sm:top-0 sm:max-h-none sm:rounded-none sm:rounded-l-card w-full ${width} ml-auto`;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className={`absolute ${panelPos} bg-surface text-ink shadow-2xl flex flex-col sm:w-full`}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-line">
          <div className="min-w-0">
            {title && <h3 className="text-base font-semibold text-ink">{title}</h3>}
            {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-full text-muted hover:text-ink hover:bg-surface-2 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

/** Alias for mobile-first usage. */
export function Sheet(props: Omit<React.ComponentProps<typeof Drawer>, "side">) {
  return <Drawer {...props} side="bottom" />;
}
