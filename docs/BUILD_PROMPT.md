# Build Prompt: Cascade (PS-BLK-01 MVP)

> Paste everything below the line into your AI coding agent (Claude Code, Cursor, etc.), opened at the repo root.

---

You are a senior full-stack Web3 engineer building a hackathon MVP called **Cascade**: programmable, escrow-backed WHEN / IF / THEN commitments between open-source projects, triggered by signed GitHub events and able to cascade on-chain.

## 0. Source of truth
- **Read `docs/PS-BLK-01-MVP-Design.md` completely before writing any code.** It is the spec. Sections are referenced below as §N.
- If this prompt and the design doc conflict, the design doc wins. If something is ambiguous or you want to change a decision in §2, **stop and ask me**; don't improvise.
- Build **P0 scope only** (§11) until I say P0 is accepted.

## 1. Environment and stack
- OS: **Windows 11** (use Git Bash for Foundry commands; avoid bash-only scripts in `package.json`, use cross-platform Node scripts).
- Node 20+, **pnpm workspaces**. Foundry (`forge`, `anvil`, `cast`).
- Chain: **Ethereum Sepolia (chainId 11155111)**, plus **local Anvil (31337)** for development and the offline fallback.
- Contracts: Solidity `^0.8.24`, **OpenZeppelin v5** (`EIP712`, `ECDSA`, `ReentrancyGuard`, `SafeERC20`, `Ownable`).
- Adapter: Node + TypeScript + **Hono**, `@octokit/webhooks`, **viem**, vitest.
- Web: **Next.js (App Router) + TypeScript**, **wagmi v2 + viem**, **RainbowKit**, **@xyflow/react** (React Flow), **Tailwind**, **framer-motion**.

## 2. Repository layout (§12)
```
contracts/   Foundry project (src, test, script)
adapter/     Event adapter service
web/         Next.js frontend
shared/      ABIs, deployed addresses per chainId, EIP-712 types, enums: the single source of truth, imported by adapter and web
docs/        Design doc, this prompt, RUNBOOK.md (you create it)
```
Root files: `pnpm-workspace.yaml`, `package.json` with scripts (`dev`, `test`, `deploy:local`, `deploy:sepolia`, `seed`, `scenario`), `.gitignore`, `.env.example` (never real secrets), `README.md`.

## 3. Shared constants (use these exactly everywhere)
```
enum EventType  { NONE, CRITICAL_RELEASE, BREAKING_RELEASE, MAINTAINER_INACTIVE }
enum Severity   { LOW, MEDIUM, HIGH, CRITICAL }
enum TriggerKind{ UPSTREAM_EVENT, COMMITMENT_EXECUTED }
enum ActionType { RELEASE_BOUNTY, MATCH_CLAIMANT, PAUSE_STREAM, RESUME_STREAM, ARM_BOUNTY }
enum State      { ACTIVE, TRIGGERED, CLAIMED, EXECUTED, EXPIRED, REFUNDED }

EIP-712 domain: name "CascadeOracle", version "1", chainId, verifyingContract = EventOracle
EIP-712 type:   EventAttestation(uint256 projectId,uint8 eventType,uint8 severity,string version,string evidenceURI,bytes32 sourceId,uint64 timestamp)

MAX_DEPTH = 3, MAX_SUBSCRIBERS = 10, MockUSDC decimals = 6
```
`triggerKey = keccak256(abi.encode(TriggerKind.UPSTREAM_EVENT, projectId, eventType))` or `keccak256(abi.encode(TriggerKind.COMMITMENT_EXECUTED, sourceCommitmentId))`.

## 4. Build phases
Work **phase by phase**. At the end of each phase: run its checks, show me the output, summarise what was built, and **wait for my "go"** before the next phase.

### Phase 0: Scaffold
- Monorepo, workspaces, Foundry init with OpenZeppelin, Next.js app, adapter skeleton, shared package, `.env.example`, `.gitignore` (covers `.env*`, `broadcast/` secrets, `out/`, `cache/`, `node_modules`).
- ✅ Check: `pnpm install` and `forge build` succeed; `pnpm --filter web dev` serves a placeholder page.

### Phase 1: Smart contracts and tests (§4–§6, §10)
Implement in `contracts/src/`:
1. **MockUSDC**: ERC-20, 6 decimals, public `mint(to, amount)` capped per call.
2. **ProjectRegistry**: `registerProject`, `addDependency` (maintainer-only), `isMaintainer`, `threshold`, getters for the graph (`projectCount`, `getProject`, `getDependencies`).
3. **EventOracle**: attester set + threshold (owner-managed); `attest(EventAttestation, bytes[] sigs)` verifies M-of-N distinct attester signatures via EIP-712, rejects reused `sourceId`, emits `EventAttested`, calls `engine.onEvent(...)`. Engine address set once.
4. **CommitmentEngine**: everything in §5 and the cascade algorithm in §6, exactly:
   - `createCommitment` (caller must be a maintainer of `ownerProject`; pulls escrow with SafeERC20; registers subscriber under `triggerKey`; reverts past `MAX_SUBSCRIBERS`).
   - `onEvent` (onlyOracle) → `_dispatch` with `minSeverity` filter.
   - `submitClaim` (only in TRIGGERED/CLAIMED, before the deadline), `approveClaim` (M-of-N distinct maintainers of the owner project; executes when the threshold is reached), `rejectClaim`, `refund` (funder, after the deadline, if not executed).
   - `RELEASE_BOUNTY` pays the approved claimant. `MATCH_CLAIMANT` pays the recipient recorded when the source commitment executed (store `executedRecipient[id]`). Actions with no claim auto-execute on trigger.
   - Checks-effects-interactions, `nonReentrant`, every event from §5 with `depth`.
   - View helpers for the UI: `getCommitment(id)`, `getClaims(id)`, `commitmentCount()`.
5. **FundingStream**: a minimal linear stream with pause/resume callable by the engine. P1, so write the interface now and a simple implementation only if time allows.

Tests in `contracts/test/` (Foundry) must cover at least:
- Full official scenario: event → trigger → claim → approve → payout → C's MATCH auto-executes in **the same tx**
- **A↔B cycle terminates**; depth limit respected
- Severity below `minSeverity` does not trigger
- Replayed `sourceId`, bad signature and below-threshold signatures are all rejected
- A non-maintainer can't create commitments or approve; the same maintainer can't approve twice
- Refund only after the deadline and only if not executed; double refund reverts
- Escrow is conserved (fuzz amounts): engine balance always equals the sum of live escrows
- ✅ Check: `forge test -vv` all green; `forge test --gas-report` shown; `forge coverage` on the engine ≥ 90% of lines.

### Phase 2: Scripts and the shared package
- `Deploy.s.sol`: deploys all contracts, wires oracle↔engine, registers attester(s), and writes addresses + deploy block to `shared/addresses/<chainId>.json`.
- `Seed.s.sol`: registers **Library A, Project B, Project C** (repo URLs from env), dependencies A→B and A→C, maintainers from env, mints USDC, and creates **C#1: WHEN B#1 EXECUTED → MATCH_CLAIMANT 250 USDC**. B#1 (`WHEN A CRITICAL_RELEASE, minSeverity HIGH, requiresClaim, approvals 1, deadline +7 days → RELEASE_BOUNTY 500 USDC`) is created by a flag so it can be done live in the demo or pre-seeded.
- `Scenario.s.sol`: runs the whole story on Anvil (including a locally signed attestation) and logs balances at each step. This is the offline backup demo.
- A Node script exports ABIs from `contracts/out` into `shared/abi/*.ts` (typed `as const` for viem).
- ✅ Check: `anvil` + `pnpm deploy:local && pnpm seed && pnpm scenario` prints the contributor receiving 500 then 250 USDC.

### Phase 3: Event adapter (§9)
Endpoints:
- `POST /webhooks/github`: verify `X-Hub-Signature-256` with Octokit; handle `release.published` where the release has a `critical` label or the tag ends in `-critical`; map repo URL → projectId (read from ProjectRegistry, cached); build the attestation (`sourceId = keccak256(delivery id)`, `evidenceURI = release html_url`); sign with `ATTESTER_PRIVATE_KEY`; submit `attest()` with `RELAYER_PRIVATE_KEY` (**separate keys**); dedupe deliveries in memory.
- `POST /simulate`: protected by the `DEMO_SECRET` header; builds the same attestation for a given projectId with `evidenceURI` prefixed `simulated://`; **must use the exact same signing + relaying code path**.
- `GET /events`: Server-Sent Events stream of adapter stages (`received`, `signed`, `tx_pending` with hash, `confirmed`, `error`) for the frontend feed.
- `GET /health`.
- Config is fully env-driven, with `CHAIN=anvil|sepolia`.
- Tests (vitest): signature verification with a real GitHub payload fixture; normalisation; the EIP-712 signature recovers the attester **and matches what the contract expects** (use shared types).
- ✅ Check: with Anvil running, `curl` to `/simulate` triggers B#1 on-chain (show `cast` output of the commitment state).

### Phase 4: Frontend (§8)
- Chain config from `NEXT_PUBLIC_CHAIN` (sepolia | anvil); addresses and ABIs from `shared/`.
- Data: read state with `useReadContract` / multicall; history with viem `getLogs` from the deploy block; live updates with `watchContractEvent`; adapter stages via SSE.
- Screens:
  1. **Ecosystem graph** (home): React Flow nodes per project (escrow total, commitment count, maintainers), edges per dependency; node colours ACTIVE grey → TRIGGERED amber → EXECUTED green with a pulse; particles along edges during a cascade.
  2. **Commitment builder**: WHEN / IF / THEN cards, a live plain-English preview, USDC approve → create in one guided flow.
  3. **Commitment detail**: state timeline, escrow, claims with PR link and **live GitHub PR status** (public GitHub API), approve/reject for maintainers.
  4. **Contributor view**: TRIGGERED bounties and a submit-claim form.
  5. **Activity feed** side panel: merged adapter stages + chain events, each with an Etherscan / GitHub link.
  6. `/demo` control panel: faucet mint, simulate event, links to the repos.
- **Sepolia UX:** every tx shows *signing → pending (Etherscan link) → confirmed*. When a block contains several cascade events, **animate them in order with ~700ms between steps** so the dominoes are visible.
- Visuals: dark theme, large nodes and type, readable from across a room; no layout shift during animation.
- ✅ Check: on Anvil, run the whole demo from the UI with 3 browser wallets (B maintainer, contributor, C maintainer) and record the steps.

### Phase 5: Sepolia integration and runbook
- Deploy to Sepolia with `--verify` (Etherscan); seed; point the adapter at Sepolia.
- Write `docs/RUNBOOK.md`: env setup, faucet list, creating the 3 GitHub repos (`library-a`, `project-b`, `project-c`), configuring the webhook (smee.io for local, a public URL for hosted), deploying adapter and web, the **reset-for-the-next-run** procedure, and the fallback order (simulate → Anvil → video).
- ✅ Check: publishing a real `-critical` release on `library-a` triggers B#1 on Sepolia, visible in the UI with Etherscan links.

### Phase 6: P1 (only once I've accepted P0)
In this order, from §11 P1: M-of-N approval UI → FundingStream + PAUSE/RESUME → MAINTAINER_INACTIVE succession bounty → approval on PR merge → depth-2 cascade (a third domino).

## 5. Rules
- **Never fake the core path.** The simulate button, scripts and UI all go through the real contracts and the real signer.
- **Never commit secrets.** Keys only in `.env` files that are git-ignored; give example values in `.env.example`.
- One source of truth for ABIs, addresses, enums and EIP-712 types (`shared/`). Never hand-copy them.
- Keep contracts small and readable; add NatSpec on public functions. No upgradeable proxies, no extra features beyond the spec.
- Write tests alongside code, not afterwards. Don't move to the next phase with failing checks.
- Prefer boring, reliable choices over clever ones: this has to work live on stage.
- At the end of every phase, report: what was built, the check output, known gaps, and what's next.

Start with Phase 0 after reading the design doc. Confirm in 5 bullet points how you understood the system, then begin.
