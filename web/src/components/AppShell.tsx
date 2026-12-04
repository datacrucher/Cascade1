"use client";

import { State } from "@cascade/shared";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useAccount } from "wagmi";
import { useAdapterEvents } from "@/lib/adapter";
import { useCascade } from "@/lib/cascade";
import { CHAIN, IS_ANVIL } from "@/lib/env";
import { isLive, isMaintainerOf } from "@/lib/snapshot";
import { Icon, Logo, type IconName } from "./icons";
import { Button } from "./ui";

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  count?: number;
}

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-screen bg-zinc-50">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-zinc-900 focus:px-3 focus:py-2 focus:text-sm focus:text-white">
        Skip to main content
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

function Sidebar() {
  const path = usePathname();
  const { snapshot, displayState } = useCascade();
  const { connected } = useAdapterEvents();

  const commitments = snapshot?.commitments ?? [];
  const live = commitments.filter((c) => {
    const s = displayState(c.id);
    return s !== undefined && isLive(s);
  }).length;
  const openBounties = commitments.filter((c) => {
    const s = displayState(c.id);
    return c.condition.requiresClaim && (s === State.TRIGGERED || s === State.CLAIMED);
  }).length;

  const workspace: NavItem[] = [
    { href: "/", label: "Overview", icon: "grid" },
    { href: "/commitments", label: "Commitments", icon: "list", count: live || undefined },
    { href: "/bounties", label: "Bounties", icon: "target", count: openBounties || undefined },
    { href: "/activity", label: "Activity", icon: "activity" },
  ];
  const tools: NavItem[] = [{ href: "/sandbox", label: "Sandbox", icon: "wrench" }];

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-zinc-200 bg-white">
      <Link href="/" className="flex h-14 items-center gap-2.5 border-b border-zinc-200 px-5">
        <Logo className="h-5 w-5" />
        <span className="text-[15px] font-semibold tracking-tight">Cascade</span>
      </Link>

      <nav aria-label="Main" className="flex-1 space-y-6 px-3 py-4">
        <NavGroup items={workspace} path={path} />
        <NavGroup title="Tools" items={tools} path={path} />
      </nav>

      <div className="space-y-2 border-t border-zinc-200 px-5 py-4 text-xs text-zinc-500">
        <StatusLine label="Network" ok value={IS_ANVIL ? "Anvil (local)" : CHAIN.name} />
        <StatusLine label="Block" ok={!!snapshot} value={snapshot ? `#${snapshot.blockNumber.toString()}` : "–"} />
        <StatusLine label="Event adapter" ok={connected} value={connected ? "Connected" : "Offline"} />
      </div>
    </aside>
  );
}

function NavGroup({ title, items, path }: { title?: string; items: NavItem[]; path: string }) {
  return (
    <div>
      {title && <div className="mb-1 px-2 text-xs font-medium text-zinc-500">{title}</div>}
      <ul className="space-y-0.5">
        {items.map((n) => {
          const active = isActive(path, n.href);
          return (
            <li key={n.href}>
              <Link
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`flex h-8 items-center gap-2.5 rounded-md px-2 text-sm transition-colors ${
                  active ? "bg-zinc-100 font-medium text-zinc-900" : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                }`}
              >
                <Icon name={n.icon} className={`h-4 w-4 ${active ? "text-zinc-900" : "text-zinc-400"}`} />
                <span className="flex-1">{n.label}</span>
                {n.count !== undefined && (
                  <span className="rounded-full bg-zinc-100 px-1.5 text-[11px] font-medium text-zinc-600 tabular-nums">{n.count}</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function StatusLine({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span>{label}</span>
      <span className="flex items-center gap-1.5 text-zinc-700">
        <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-500" : "bg-zinc-300"}`} />
        {value}
      </span>
    </div>
  );
}

/** Role of the connected wallet, so whoever is driving knows which hat they're wearing. */
function useRole(): string | undefined {
  const { address } = useAccount();
  const { snapshot } = useCascade();
  if (!address || !snapshot) return undefined;
  const roles = snapshot.projects.filter((p) => isMaintainerOf(p, address)).map((p) => `${p.name} maintainer`);
  return roles.length ? roles.join(", ") : "Contributor";
}

function Topbar() {
  const role = useRole();
  return (
    <header className="flex h-14 shrink-0 items-center justify-end gap-3 border-b border-zinc-200 bg-white px-6">
      {role && (
        <span className="hidden items-center gap-1.5 text-[13px] text-zinc-500 md:flex">
          <Icon name="user" className="h-3.5 w-3.5" />
          <span className="font-medium text-zinc-800">{role}</span>
        </span>
      )}
      <WalletButton />
    </header>
  );
}

/** RainbowKit's modals behind a button that matches the rest of the UI. */
function WalletButton() {
  return (
    <ConnectButton.Custom>
      {({ account, chain, mounted, openAccountModal, openChainModal, openConnectModal }) => {
        if (!mounted) return <div className="h-8 w-36" aria-hidden />;
        if (!account)
          return (
            <Button size="sm" onClick={openConnectModal}>
              <Icon name="wallet" className="h-3.5 w-3.5" />
              Connect wallet
            </Button>
          );
        if (chain?.unsupported)
          return (
            <Button size="sm" variant="danger" onClick={openChainModal}>
              Switch to {CHAIN.name}
            </Button>
          );
        return (
          <button
            onClick={openAccountModal}
            className="inline-flex h-8 items-center gap-2 rounded-md border border-zinc-300 bg-white px-2.5 text-[13px] font-medium text-zinc-800 shadow-xs hover:bg-zinc-50"
          >
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span className="font-mono">{account.displayName}</span>
          </button>
        );
      }}
    </ConnectButton.Custom>
  );
}
