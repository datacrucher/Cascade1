"use client";

import { mockUsdcAbi } from "@cascade/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { isAddress, type Address } from "viem";
import { useAccount, useConnect, useDisconnect, useWriteContract } from "wagmi";
import { Icon } from "@/components/icons";
import { TxStatus } from "@/components/TxStatus";
import { AddressText, Button, Card, CardBody, CardHeader, DescList, DescRow, ExternalLink, Hint, Label, Notice, Page, PageHeader, TxLink, inputCls } from "@/components/ui";
import { useCascade } from "@/lib/cascade";
import { ADAPTER_URL, CHAIN, IS_ANVIL, SEED } from "@/lib/env";
import { commitmentLabel, formatUsdc, parseUsdc, repoPath, SEVERITY_LABEL, shortAddr } from "@/lib/format";
import { useTxFlow } from "@/lib/tx";
import { fetchJson } from "@/lib/http";
import { ANVIL_ACCOUNTS } from "@/lib/wagmi";

interface SimResult {
  ok: boolean;
  error?: string;
  txHash?: string;
  triggered?: string[];
  evidenceURI?: string;
}

/** Testnet tools: simulate an upstream event (same signer path as the webhook), faucet, test accounts, health. */
export default function SandboxPage() {
  const { snapshot, deployment } = useCascade();
  return (
    <Page>
      <PageHeader
        title="Sandbox"
        description={`Testnet tools for ${IS_ANVIL ? "the local Anvil chain" : CHAIN.name}. Everything here goes through the deployed contracts.`}
      />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <SimulateCard />
          <FaucetCard />
          {IS_ANVIL && <AccountsCard />}
        </div>
        <div className="space-y-6">
          <HealthCard />
          <Card>
            <CardHeader title="Repositories" description="Publishing a release whose tag ends in -critical triggers the pipeline." />
            <ul className="divide-y divide-zinc-100 text-sm">
              {snapshot?.projects.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <span className="font-medium">{p.name}</span>
                  <ExternalLink href={p.repoUrl} className="text-[13px]">
                    {repoPath(p.repoUrl)}
                  </ExternalLink>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Contracts" description={CHAIN.name} />
            <div className="px-5 py-1">
              <DescList>
                <DescRow term="CommitmentEngine">
                  <AddressText address={deployment.commitmentEngine} />
                </DescRow>
                <DescRow term="EventOracle">
                  <AddressText address={deployment.eventOracle} />
                </DescRow>
                <DescRow term="ProjectRegistry">
                  <AddressText address={deployment.projectRegistry} />
                </DescRow>
                <DescRow term="MockUSDC">
                  <AddressText address={deployment.mockUSDC} />
                </DescRow>
                <DescRow term="Attester">
                  <AddressText address={deployment.attester} />
                </DescRow>
                <DescRow term="Deploy block">
                  <span className="tabular-nums">{deployment.deployBlock}</span>
                </DescRow>
              </DescList>
            </div>
            <div className="border-t border-zinc-200 px-5 py-3 text-xs text-zinc-500">
              Reset: {IS_ANVIL ? "restart Anvil, then " : ""}
              <code className="rounded bg-zinc-100 px-1 py-0.5 text-zinc-700">pnpm deploy:{IS_ANVIL ? "local" : "sepolia"} && pnpm seed</code>, restart the
              adapter and reload.
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}

function SimulateCard() {
  const { snapshot } = useCascade();
  const [projectId, setProjectId] = useState<number>(SEED?.libraryA ?? 1);
  const [severity, setSeverity] = useState(3);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SimResult>();

  async function simulate() {
    setBusy(true);
    setResult(undefined);
    try {
      const response = await fetchJson<SimResult>("/api/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId, severity }),
      });
      setResult(response);
    } catch (err) {
      setResult({ ok: false, error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Simulate upstream release"
        description="Signed and relayed by the same adapter code as a GitHub webhook. Evidence is recorded as simulated:// on-chain."
      />
      <CardBody className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="sim-project">Project</Label>
            <select id="sim-project" className={inputCls} value={projectId} onChange={(e) => setProjectId(Number(e.target.value))}>
              {snapshot?.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="sim-severity">Severity</Label>
            <select id="sim-severity" className={inputCls} value={severity} onChange={(e) => setSeverity(Number(e.target.value))}>
              {[3, 2, 1, 0].map((s) => (
                <option key={s} value={s}>
                  {SEVERITY_LABEL[s]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <Button className="w-full" disabled={busy} onClick={simulate}>
          {busy ? "Signing and relaying…" : "Publish simulated critical release"}
        </Button>
        {result?.ok && (
          <Notice tone="green">
            Attestation confirmed <TxLink hash={result.txHash} />.{" "}
            {result.triggered?.length
              ? `Triggered ${result.triggered.map((id) => commitmentLabel(snapshot, Number(id))).join(", ")}.`
              : "No commitments were waiting on this event."}
          </Notice>
        )}
        {result && !result.ok && <Notice tone="red">{result.error}</Notice>}
      </CardBody>
    </Card>
  );
}

function FaucetCard() {
  const { address } = useAccount();
  const { deployment } = useCascade();
  const { writeContractAsync } = useWriteContract();
  const tx = useTxFlow();
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("1000");
  const recipient = (to || address || "") as Address;
  const value = parseUsdc(amount);
  const ok = isAddress(recipient) && !!value && value <= 100_000_000_000n;

  return (
    <Card>
      <CardHeader title="Test USDC" description="MockUSDC is open-mint. Up to 100,000 per transaction." />
      <CardBody className="space-y-4">
        <div className="grid grid-cols-[1fr_140px] gap-3">
          <div>
            <Label htmlFor="mint-to">Recipient</Label>
            <input id="mint-to" className={`${inputCls} font-mono text-[13px]`} placeholder={address ?? "0x…"} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="mint-amount">Amount</Label>
            <input id="mint-amount" className={`${inputCls} tabular-nums`} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
        </div>
        <Button
          variant="secondary"
          className="w-full"
          disabled={!address || !ok || tx.busy}
          onClick={() =>
            tx.run(`Mint ${value ? formatUsdc(value) : ""}`, () =>
              writeContractAsync({ address: deployment.mockUSDC, abi: mockUsdcAbi, functionName: "mint", args: [recipient, value!] }),
            )
          }
        >
          Mint
        </Button>
        {!address && <Hint>Connect a wallet to pay for gas.</Hint>}
        <TxStatus tx={tx} />
      </CardBody>
    </Card>
  );
}

function AccountsCard() {
  const { address } = useAccount();
  const { connectors, connectAsync } = useConnect();
  const { disconnectAsync } = useDisconnect();
  const [err, setErr] = useState<string>();

  async function actAs(id: string) {
    setErr(undefined);
    const connector = connectors.find((c) => c.id === `anvil-${id}`);
    if (!connector) return setErr("Test account connector not found");
    try {
      if (address) await disconnectAsync();
      await connectAsync({ connector });
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <Card>
      <CardHeader title="Test accounts" description="Unlocked Anvil accounts. Anvil signs for them, so no browser extension is needed." />
      <ul className="divide-y divide-zinc-100">
        {ANVIL_ACCOUNTS.map((a) => {
          const active = address?.toLowerCase() === a.address.toLowerCase();
          return (
            <li key={a.id}>
              <button type="button" onClick={() => actAs(a.id)} className={`flex w-full items-center justify-between gap-3 px-5 py-2.5 text-left text-sm hover:bg-zinc-50 ${active ? "bg-zinc-50" : ""}`}>
                <span className="flex items-center gap-2.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: a.color }} />
                  <span className="font-medium text-zinc-900">{a.role}</span>
                </span>
                <span className="flex items-center gap-2 font-mono text-xs text-zinc-500">
                  {shortAddr(a.address)}
                  {active ? (
                    <span className="rounded bg-emerald-50 px-1.5 py-px font-sans text-[11px] font-medium text-emerald-700">Connected</span>
                  ) : (
                    <span className="font-sans text-[11px] text-zinc-400">Use</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {err && (
        <div className="px-5 pb-4">
          <Notice tone="red">{err}</Notice>
        </div>
      )}
    </Card>
  );
}

function HealthCard() {
  const { data, error, isLoading } = useQuery({
    queryKey: ["adapter-health"],
    refetchInterval: 5_000,
    retry: false,
    queryFn: async () => {
      return fetchJson<{
        ok: boolean;
        checks?: Record<string, boolean>;
        error?: string;
        relayerBalanceEth?: string;
        webhook?: string;
        simulate?: string;
      }>(`${ADAPTER_URL}/health`);
    },
  });

  const status = isLoading ? "Checking…" : error ? "Offline" : data?.ok ? "Healthy" : "Unhealthy";
  const ok = !!data?.ok && !error;
  return (
    <Card>
      <CardHeader
        title="Event adapter"
        description={<span className="font-mono">{ADAPTER_URL}</span>}
        actions={
          <span className={`flex items-center gap-1.5 text-xs font-medium ${ok ? "text-emerald-700" : isLoading ? "text-zinc-500" : "text-red-700"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-500" : isLoading ? "bg-zinc-300" : "bg-red-500"}`} />
            {status}
          </span>
        }
      />
      {error ? (
        <CardBody>
          <Notice tone="red">
            Can&apos;t reach the adapter. Start it with <code>pnpm dev</code> and check <code>CORS_ORIGINS</code>.
          </Notice>
        </CardBody>
      ) : data ? (
        <div className="px-5 py-1">
          <DescList>
            {data.checks &&
              Object.entries(data.checks).map(([k, v]) => (
                <DescRow key={k} term={k}>
                  <span className={`inline-flex items-center gap-1 text-[13px] ${v ? "text-emerald-700" : "text-red-700"}`}>
                    <Icon name={v ? "check" : "x"} className="h-3.5 w-3.5" />
                    {v ? "OK" : "Failing"}
                  </span>
                </DescRow>
              ))}
            <DescRow term="Relayer balance">
              <span className="tabular-nums">{data.relayerBalanceEth ?? "?"} ETH</span>
            </DescRow>
            {data.webhook && <DescRow term="Webhook">{data.webhook}</DescRow>}
          </DescList>
          {data.error && (
            <div className="pb-3">
              <Notice tone="red">{data.error}</Notice>
            </div>
          )}
        </div>
      ) : null}
    </Card>
  );
}
