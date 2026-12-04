"use client";

import { explorerAddressUrl, explorerTxUrl } from "@cascade/shared";
import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { CHAIN_ID } from "@/lib/env";
import { STATE_META, shortAddr, shortHash } from "@/lib/format";
import { Icon } from "./icons";

// ── layout ──────────────────────────────────────────────────────────────────

export function Page({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[1280px] px-6 py-6 lg:px-8">{children}</div>;
}

export function PageHeader({
  title,
  description,
  actions,
  crumbs,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  crumbs?: { href?: string; label: string }[];
}) {
  return (
    <div className="mb-6">
      {crumbs && (
        <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[13px] text-zinc-500">
          {crumbs.map((c, i) => (
            <span key={c.label} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-zinc-300">/</span>}
              {c.href ? (
                <Link href={c.href} className="hover:text-zinc-900">
                  {c.label}
                </Link>
              ) : (
                <span className="text-zinc-700">{c.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900">{title}</h1>
          {description && <p className="mt-1 text-sm text-zinc-500">{description}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-zinc-200 bg-white shadow-xs ${className}`}>{children}</section>;
}

export function CardHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-zinc-200 px-5 py-3">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-zinc-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`px-5 py-4 ${className}`}>{children}</div>;
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-6 py-10 text-center">
      <p className="text-sm font-medium text-zinc-900">{title}</p>
      {body && <p className="mx-auto mt-1 max-w-md text-sm text-zinc-500">{body}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <Card className="px-5 py-4">
      <div className="text-[13px] text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900 tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-zinc-500">{hint}</div>}
    </Card>
  );
}

/** Key/value rows for detail sidebars. */
export function DescList({ children }: { children: ReactNode }) {
  return <dl className="divide-y divide-zinc-100">{children}</dl>;
}

export function DescRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="shrink-0 text-zinc-500">{term}</dt>
      <dd className="min-w-0 text-right text-zinc-900">{children}</dd>
    </div>
  );
}

const NOTICE = {
  amber: "border-amber-200 bg-amber-50 text-amber-900",
  red: "border-red-200 bg-red-50 text-red-800",
  green: "border-emerald-200 bg-emerald-50 text-emerald-900",
  neutral: "border-zinc-200 bg-zinc-50 text-zinc-700",
};

export function Notice({ tone = "neutral", children }: { tone?: keyof typeof NOTICE; children: ReactNode }) {
  return <div className={`rounded-md border px-3 py-2 text-[13px] leading-5 ${NOTICE[tone]}`}>{children}</div>;
}

// ── controls ────────────────────────────────────────────────────────────────

type Variant = "primary" | "secondary" | "success" | "danger" | "ghost";
type Size = "sm" | "md";

const VARIANT: Record<Variant, string> = {
  primary: "bg-zinc-900 text-white shadow-xs hover:bg-zinc-700",
  secondary: "border border-zinc-300 bg-white text-zinc-800 shadow-xs hover:bg-zinc-50",
  success: "bg-emerald-600 text-white shadow-xs hover:bg-emerald-700",
  danger: "bg-red-600 text-white shadow-xs hover:bg-red-700",
  ghost: "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900",
};
const SIZE: Record<Size, string> = { sm: "h-8 px-3 text-[13px]", md: "h-9 px-4 text-sm" };

export const buttonCls = (variant: Variant = "primary", size: Size = "md") =>
  `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:pointer-events-none disabled:opacity-45 ${VARIANT[variant]} ${SIZE[size]}`;

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={`${buttonCls(variant, size)} ${className}`} {...props} />;
}

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  children,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={buttonCls(variant, size)}>
      {children}
    </Link>
  );
}

export function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-zinc-700">
      {children}
    </label>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="mt-1.5 text-xs text-zinc-500">{children}</p>;
}

export const inputCls =
  "block h-9 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm text-zinc-900 shadow-xs placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900 disabled:bg-zinc-50 disabled:text-zinc-500";

// ── data display ────────────────────────────────────────────────────────────

const PILL = {
  neutral: "bg-zinc-100 text-zinc-700 ring-zinc-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-blue-50 text-blue-700 ring-blue-200",
  purple: "bg-violet-50 text-violet-700 ring-violet-200",
};
export type PillTone = keyof typeof PILL;

export function Pill({ tone = "neutral", children, title }: { tone?: PillTone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${PILL[tone]}`}>
      {children}
    </span>
  );
}

export function StateBadge({ state }: { state?: number }) {
  if (state === undefined) return null;
  const m = STATE_META[state];
  // Be defensive when a newer contract enum reaches an older frontend build.
  const badge = m ?? {
    label: `Unknown state (${state})`,
    badge: "bg-zinc-100 text-zinc-700 ring-zinc-200",
    dot: "bg-zinc-400",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${badge.badge}`}
      aria-label={`Commitment status: ${badge.label}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
      {badge.label}
    </span>
  );
}

/** Tx hash: Etherscan link on Sepolia, plain mono text on Anvil. */
export function TxLink({ hash, className = "" }: { hash?: string; className?: string }) {
  if (!hash) return null;
  const url = explorerTxUrl(CHAIN_ID, hash);
  return url ? (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1 font-mono text-xs text-blue-600 hover:underline ${className}`}
    >
      {shortHash(hash)}
      <Icon name="external" className="h-3 w-3" />
    </a>
  ) : (
    <span className={`font-mono text-xs text-zinc-500 ${className}`} title={hash}>
      {shortHash(hash)}
    </span>
  );
}

export function AddressText({ address, you }: { address?: string; you?: string }) {
  if (!address) return null;
  const url = explorerAddressUrl(CHAIN_ID, address);
  const isYou = you && address.toLowerCase() === you.toLowerCase();
  const text = (
    <span className="inline-flex items-center gap-1.5 font-mono text-[13px]">
      {shortAddr(address)}
      {isYou && <span className="rounded bg-zinc-100 px-1.5 py-px font-sans text-[11px] font-medium text-zinc-600">you</span>}
    </span>
  );
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" className="hover:text-blue-600" title={address}>
      {text}
    </a>
  ) : (
    <span title={address}>{text}</span>
  );
}

export function ExternalLink({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 text-blue-600 hover:underline ${className}`}>
      {children}
      <Icon name="external" className="h-3 w-3 shrink-0" />
    </a>
  );
}
