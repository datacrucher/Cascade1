# Chain of Consequences: MVP Design Document

> **Problem statement:** PS-BLK-01, *Chain of Consequences*
> **Working name:** **Cascade**, programmable incident response for the open-source supply chain
> **One-liner:** *If-this-then-that for open-source funding, enforced by smart contracts.*

---

## 1. Summary

Open-source projects depend on each other in code, but their **money and commitments are disconnected**. When an upstream library ships a critical release, gets a vulnerability or is abandoned, downstream projects can only coordinate by issues, Discord messages and goodwill.

**Cascade** lets any project publish an enforceable commitment:

```
WHEN   Library A publishes a CRITICAL release
IF     a migration PR is submitted AND 2-of-3 maintainers approve before the deadline
THEN   release 500 USDC from escrow to the contributor
```

Commitments are funded up front (escrow), triggered by **signed, verifiable events** from GitHub, and can **react to each other's execution**. That last part is the "chain of consequences": one event starts an automatic sequence of funding actions across organisations that don't trust each other.

### What the MVP must prove (the official scenario)
1. An ecosystem graph: Library A → Project B, Project C.
2. Project B creates a WHEN / IF / THEN commitment and **deposits testnet funds into escrow**.
3. A **critical release event in Library A** is detected (real GitHub release → signed attestation → on-chain).
4. Project B's commitment is triggered.
5. A contributor **submits a migration PR** as a claim.
6. An **authorised maintainer approves** it on-chain.
7. The contract **releases escrow** to the contributor.
8. **A second downstream commitment (Project C) automatically reacts** to the first execution.

---

## 2. Key decisions (alternatives considered)

| # | Decision | Chosen | Alternatives rejected | Why |
|---|---|---|---|---|
| D1 | Chain | **Ethereum Sepolia** (fallback: local Anvil) | Base Sepolia, Polygon Amoy | The canonical Ethereum testnet: judges recognise it, Etherscan support is the best, and every tool supports it. ~12s blocks are acceptable because **the whole cascade runs in one transaction** (see §6), so it lands in a single block. The UI covers the wait with pending states (see §8). Anvil keeps the demo working offline. |
| D2 | Bounty currency | **MockUSDC (ERC-20, open faucet mint)** | Native testnet ETH | Bounties are naturally priced in stablecoins; no faucet shortage on demo day; amounts read cleanly ("500 USDC"). |
| D3 | Contract toolchain | **Foundry + OpenZeppelin** | Hardhat | Fast Solidity tests, fuzzing, `forge script` for deployment and seeding. |
| D4 | Event source | **Real GitHub repo + webhook** (release published with a `critical` label) | A "simulate" button only | A real `git tag` unlocking funds on stage is the strongest moment. A simulate button stays as a fallback that goes through the **same signing path**. |
| D5 | Oracle model | **EIP-712 signed attestations from registered attesters (threshold M-of-N; MVP runs 1-of-1, contract supports more)** | Trusted admin call; Chainlink Functions | Signatures can be verified on-chain, replay-protected and auditable. Chainlink is the production roadmap; too slow to integrate in a hackathon. |
| D6 | Approval | **On-chain maintainer approval, M-of-N** (MVP: 1-of-2) | PR merge = automatic approval | Explicit, wallet-signed authorisation is what the scenario asks for. Approving on PR merge is P1. |
| D7 | Cascade execution | **On-chain, same transaction, bounded recursion** | Off-chain bot listening and calling the next commitment | Atomic and trustless: no bot in the loop. The state machine plus a depth limit make it safe (see §6). |
| D8 | Chain indexing | **viem `getLogs` + `watchContractEvent` in the frontend** | The Graph / Ponder | No extra infrastructure to deploy or fail. Enough for demo-scale data. |
| D9 | Frontend | **Next.js + React Flow + wagmi/viem + RainbowKit + Tailwind + Framer Motion** | Vite SPA, D3 | React Flow gives an interactive node graph almost for free; Framer Motion animates the cascade. |
| D10 | Adapter backend | **Node.js (Hono) + `@octokit/webhooks` + viem** | Python | Same language as the frontend; Octokit handles GitHub signature verification correctly. |
| D11 | Sepolia access | **Alchemy or Infura RPC** (own API key); Sepolia ETH from the Google Cloud Web3 faucet / Alchemy faucet, **collected days in advance** for deployer, relayer and 4 demo wallets | Public RPC endpoints | Public RPCs rate-limit and drop event subscriptions; faucets have daily limits, and some require a mainnet balance. |
| D12 | Hosting | **Vercel (frontend), Railway/Render (adapter), smee.io for local webhook forwarding** | Self-hosted | Quick setup; smee.io is GitHub's recommended webhook proxy for development. |

---

## 3. System architecture

```mermaid
flowchart LR
    subgraph GitHub
        LA[library-a repo]:::gh
        PB[project-b repo]:::gh
    end

    subgraph Adapter["Event Adapter (Node.js)"]
        WH[Webhook receiver<br/>verifies GitHub HMAC]
        NORM[Event normaliser<br/>release → CRITICAL_RELEASE]
        SIGN[EIP-712 attester signer]
        RELAY[Relayer<br/>submits tx, pays gas]
    end

    subgraph Chain["Ethereum Sepolia"]
        REG[ProjectRegistry]
        ORC[EventOracle]
        ENG[CommitmentEngine<br/>escrow + rules + cascade]
        STR[FundingStream]
        USDC[MockUSDC]
    end

    subgraph UI["Frontend (Next.js)"]
        GRAPH[Ecosystem graph]
        BUILDER[WHEN/IF/THEN builder]
        DETAIL[Commitment + claims]
        FEED[Live activity feed]
    end

    LA -- release webhook --> WH --> NORM --> SIGN --> RELAY --> ORC
    ORC -- onEvent --> ENG
    ENG <--> USDC
    ENG --> STR
    ENG --> REG
    UI <-- wallet tx / reads --> Chain
    UI -. PR status .-> PB

    classDef gh fill:#24292e,color:#fff
```

### Components

| Component | Responsibility |
|---|---|
| **ProjectRegistry** | Projects (name, repo URL), maintainer sets + approval threshold, dependency edges (used to draw the graph). |
| **EventOracle** | Attester set + threshold. Verifies EIP-712 signatures, blocks replays, records events, forwards them to the engine. |
| **CommitmentEngine** | The core: commitment storage, escrow, trigger matching, claims, approvals, execution, refunds, **cascade dispatch**. |
| **FundingStream** | Simple linear per-second streams (Project → maintainer) that commitments can pause or resume. |
| **MockUSDC** | ERC-20 with 6 decimals and a public `mint()` faucet. |
| **Event Adapter** | Turns GitHub webhooks into signed, normalised attestations and submits them. Also exposes a "simulate event" endpoint that uses the **same signer**. |
| **Frontend** | Graph, rule builder, commitment detail, claim and approve flows, live feed with explorer links. |

---

## 4. Domain model

### Events (WHEN)

| Event type | Source in MVP | Priority |
|---|---|---|
| `CRITICAL_RELEASE` | GitHub `release.published` with label or tag suffix `critical` | **P0** |
| `BREAKING_RELEASE` | Major semver bump in a release | P1 |
| `MAINTAINER_INACTIVE` | Adapter cron: no commits or releases for N days (demo: minutes) | P1 |
| `COMMITMENT_EXECUTED` | Emitted **internally** by the engine; never comes from the oracle | **P0** (makes the cascade possible) |

### Conditions (IF)
- `minSeverity` (LOW / MEDIUM / HIGH / CRITICAL)
- `requiresClaim` (a contributor must submit work)
- `approvalsRequired` (M-of-N maintainers of the owning project)
- `deadline` (after it passes, the funder can claim a refund)

### Actions (THEN)

| Action | Effect | Priority |
|---|---|---|
| `RELEASE_BOUNTY` | Pay the escrowed amount to the approved claimant | **P0** |
| `MATCH_CLAIMANT` | Pay the contributor who completed *another* commitment (the matching reward) | **P0** (the cascade action in the demo) |
| `PAUSE_STREAM` / `RESUME_STREAM` | Control a FundingStream | P1 |
| `ARM_BOUNTY` | Open a follow-on bounty from pre-deposited funds | P1 |
| Refund | Funder reclaims escrow after the deadline if nothing executed | **P0** |

### Commitment state machine

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: create + deposit escrow
    ACTIVE --> TRIGGERED: matching event received
    ACTIVE --> EXPIRED: deadline passed
    TRIGGERED --> EXECUTED: action needs no claim (auto)
    TRIGGERED --> CLAIMED: contributor submits PR
    CLAIMED --> EXECUTED: M-of-N maintainers approve
    CLAIMED --> TRIGGERED: claim rejected
    TRIGGERED --> EXPIRED: deadline passed
    CLAIMED --> EXPIRED: deadline passed
    EXPIRED --> REFUNDED: funder withdraws
    EXECUTED --> [*]
    REFUNDED --> [*]
```

**Every commitment executes at most once.** That property is what makes cascades safe.

---

## 5. Smart contract interfaces (high level)

```solidity
// ProjectRegistry
function registerProject(string name, string repoUrl, address[] maintainers, uint8 threshold) returns (uint256 projectId);
function addDependency(uint256 downstream, uint256 upstream);           // graph edges
function isMaintainer(uint256 projectId, address who) view returns (bool);

// EventOracle
struct EventAttestation {
    uint256 projectId;      // upstream project the event is about
    uint8   eventType;      // CRITICAL_RELEASE, ...
    uint8   severity;
    string  version;        // e.g. "v2.0.0-critical"
    string  evidenceURI;    // GitHub release URL
    bytes32 sourceId;       // hash of GitHub delivery id (dedupe)
    uint64  timestamp;
}
function attest(EventAttestation calldata a, bytes[] calldata sigs);    // verifies M-of-N, replay-protected
event EventAttested(bytes32 indexed eventId, uint256 indexed projectId, uint8 eventType, uint8 severity, string evidenceURI);

// CommitmentEngine
function createCommitment(Trigger t, Condition c, Action a, uint256 escrowAmount) returns (uint256 id); // pulls USDC
function submitClaim(uint256 id, string prUrl);                         // claimant = msg.sender
function approveClaim(uint256 id, uint256 claimIdx);                    // maintainer of owning project
function rejectClaim(uint256 id, uint256 claimIdx);
function refund(uint256 id);                                            // after deadline
function onEvent(bytes32 eventId, uint256 projectId, uint8 eventType, uint8 severity) external onlyOracle;

event CommitmentCreated(uint256 indexed id, uint256 indexed ownerProject, bytes32 triggerKey, uint256 amount);
event CommitmentTriggered(uint256 indexed id, bytes32 indexed cause, uint8 depth);
event ClaimSubmitted(uint256 indexed id, uint256 claimIdx, address claimant, string prUrl);
event ClaimApproved(uint256 indexed id, uint256 claimIdx, address maintainer);
event CommitmentExecuted(uint256 indexed id, address indexed recipient, uint256 amount, uint8 depth);
event CommitmentRefunded(uint256 indexed id, uint256 amount);
```

### Trigger matching
- `triggerKey = keccak256(UPSTREAM_EVENT, projectId, eventType)` or `keccak256(COMMITMENT_EXECUTED, sourceCommitmentId)`
- `mapping(bytes32 triggerKey => uint256[] subscribers)` gives O(subscribers) dispatch, capped at `MAX_SUBSCRIBERS = 10` per key.

---

## 6. The cascade engine

```
_execute(id, depth):
    require state is TRIGGERED or CLAIMED-and-approved
    state = EXECUTED                          // effects first (CEI)
    transfer funds / perform action           // interaction
    emit CommitmentExecuted(id, ..., depth)
    if depth < MAX_DEPTH (3):
        _dispatch(keccak(COMMITMENT_EXECUTED, id), depth + 1)

_dispatch(key, depth):
    for sub in subscribers[key]:
        if sub.state != ACTIVE: continue      // already fired → cycle-safe
        sub.state = TRIGGERED; emit CommitmentTriggered(sub, key, depth)
        if !sub.requiresClaim: _execute(sub, depth)
```

**Safety properties (good points to raise with judges):**
- **No infinite loops.** A commitment can only go from ACTIVE to EXECUTED once, so a cycle A→B→A stops automatically. `MAX_DEPTH` also bounds gas.
- **Atomic.** The whole chain happens in one transaction: either every reaction happens or none do.
- **No bot needed.** Reactions don't depend on anyone being online.

---

## 7. End-to-end flow (demo scenario)

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Library A maintainer
    participant GH as GitHub
    participant AD as Event Adapter
    participant OR as EventOracle
    participant EN as CommitmentEngine
    actor Bmt as Project B maintainer
    actor Ctr as Contributor
    actor Cmt as Project C maintainer

    Bmt->>EN: createCommitment(WHEN A CRITICAL → bounty 500 USDC) + deposit
    Cmt->>EN: createCommitment(WHEN B#1 EXECUTED → match 250 USDC to claimant) + deposit
    Dev->>GH: publish release v2.0.0 [critical]
    GH->>AD: webhook release.published
    AD->>AD: verify HMAC, normalise, sign EIP-712
    AD->>OR: attest(event, sig)
    OR->>EN: onEvent(A, CRITICAL)
    EN-->>EN: B#1 → TRIGGERED
    Ctr->>GH: open migration PR in project-b
    Ctr->>EN: submitClaim(B#1, prUrl)
    Bmt->>EN: approveClaim(B#1)
    EN->>Ctr: 500 USDC (B#1 EXECUTED)
    EN-->>EN: dispatch COMMITMENT_EXECUTED(B#1)
    EN->>Ctr: 250 USDC match (C#1 EXECUTED, depth 1)
```

---

## 8. Frontend

| Screen | Contents |
|---|---|
| **Ecosystem graph** (home) | React Flow nodes for each project, edges for dependencies. Node badges: escrow total, active commitments. Nodes **pulse and change colour** as states change: ACTIVE grey → TRIGGERED amber → EXECUTED green. Animated particles along edges during a cascade. |
| **Commitment builder** | Three stacked cards, **WHEN / IF / THEN**, with dropdowns. A live plain-English preview ("When Library A publishes a critical release, if…"). Approve + deposit in one flow. |
| **Commitment detail** | State timeline, escrow amount, claims list with PR link + **live GitHub PR status** (open/merged), Approve/Reject buttons for maintainers. |
| **Contributor view** | List of TRIGGERED bounties; "Submit claim" with a PR URL. |
| **Activity feed** (side panel) | Real-time list of events: GitHub event → attestation → triggers → executions, each with an explorer link and the GitHub evidence URL. |
| **Demo control panel** (hidden route) | Reset/seed, "simulate event" fallback (same signer), faucet. |

**Handling Sepolia's ~12s blocks:** every action shows its stage right away (*signing → pending → confirmed*), with the tx hash linked to Etherscan as soon as it's broadcast. When the cascade transaction confirms, animate its events **one after another** (B executed → C triggered → C executed) even though they share one block, so the domino effect stays visible.

Design principle: **judges should be able to follow the cascade from across the room.** Use large nodes, strong colours and one action per animation.

---

## 9. Event adapter design

1. **Receive** a GitHub webhook and verify `X-Hub-Signature-256` (Octokit).
2. **Filter:** `release.published` on a registered repo, with the `critical` label or tag suffix.
3. **Normalise** into an `EventAttestation` (projectId from repo URL via the registry; evidenceURI = release URL; sourceId = hash of the delivery ID).
4. **Deduplicate:** GitHub can redeliver, and the oracle also rejects a used `sourceId` on-chain.
5. **Sign** EIP-712 with the attester key (kept in env vars; separate from the relayer key).
6. **Relay:** submit `attest()` and push status to the frontend (optional SSE).
7. **Fallback:** `POST /simulate` builds the same attestation for a chosen project. It's labelled "simulated" in evidenceURI, so the demo stays honest.

P1: a `MAINTAINER_INACTIVE` cron (GitHub API, last commit date) and approval on PR merge.
P2: an **OSV.dev / GitHub Security Advisories** feed as a real-world event source.

---

## 10. Security and trust model

| Threat | Mitigation in MVP | Production roadmap |
|---|---|---|
| Fake event from a compromised adapter | EIP-712 signatures from registered attesters; threshold supported; full evidence trail on-chain | M-of-N independent attesters, Chainlink Functions, attester staking + slashing |
| Event replay | `sourceId` + digest marked used | Same |
| Reentrancy on payout | Checks-effects-interactions, `ReentrancyGuard`, `SafeERC20` | Audit |
| Infinite or expensive cascades | Each commitment executes at most once; `MAX_DEPTH = 3`; `MAX_SUBSCRIBERS = 10` | Gas-metered async dispatch |
| Rogue maintainer approving a friend | M-of-N approvals; public claim history | Safe multisig as maintainer set, dispute window |
| Funds locked forever | Deadline + `refund()` | Same |
| Spam commitments for another project | Only maintainers of the owning project can create its commitments | Same |
| Claim front-running | Claim is bound to `msg.sender`; maintainers choose which claim to approve | GitHub ↔ wallet identity link (signed gist) |

**Be open with judges about the trust assumption:** the event source is an oracle. The MVP makes it **verifiable and replaceable**, but not trustless. Raising this yourself comes across as strong engineering.

---

## 11. Scope and priorities

### P0: must work end to end (the official scenario)
- [ ] Registry with 3 projects + dependency edges; MockUSDC
- [ ] EventOracle with EIP-712 verification + replay protection
- [ ] CommitmentEngine: create + escrow, trigger, claim, approve, execute, refund
- [ ] `RELEASE_BOUNTY` + `MATCH_CLAIMANT` actions; on-chain cascade with depth limit
- [ ] Adapter: real GitHub release webhook → attestation → chain; simulate fallback
- [ ] Frontend: graph with live state colours, builder, detail/claim/approve, activity feed
- [ ] Seed script + full-scenario script (doubles as a backup demo)

### P1: depth (add only once P0 is solid)
- [ ] M-of-N approvals in the UI (2-of-3)
- [ ] FundingStream + `PAUSE_STREAM` / `RESUME_STREAM`
- [ ] `MAINTAINER_INACTIVE` event → **succession bounty** (whoever adopts the package)
- [ ] Approval on PR merge
- [ ] Cascade animation with particles along edges; depth-2 cascade (a third domino)

### P2: stretch
- [ ] OSV.dev / GitHub Advisory adapter (real vulnerabilities)
- [ ] Multiple attesters with a 2-of-3 threshold
- [ ] GitHub ↔ wallet identity linking
- [ ] Commitment templates ("Security response", "Abandonment insurance")

### Out of scope (say so in the pitch as roadmap)
Mainnet, tokenomics, an attester network, legal agreements, The Graph indexing.

---

## 12. Repository structure

```
Vit-ClashofCommits/
├── contracts/                 # Foundry
│   ├── src/  ProjectRegistry.sol  EventOracle.sol  CommitmentEngine.sol  FundingStream.sol  MockUSDC.sol
│   ├── test/ Engine.t.sol  Cascade.t.sol  Oracle.t.sol  Refund.t.sol
│   └── script/ Deploy.s.sol  Seed.s.sol  Scenario.s.sol
├── adapter/                   # Node.js + Hono
│   └── src/  webhook.ts  normalize.ts  signer.ts  relayer.ts  simulate.ts
├── web/                       # Next.js
│   └── src/  app/  components/graph  components/builder  lib/contracts  lib/abi
├── shared/                    # ABIs, addresses, EIP-712 types (one source of truth)
└── docs/                      # this document, pitch, demo script
```

---

## 13. Testing strategy

| Layer | Tests |
|---|---|
| Contracts (Foundry) | State machine transitions; escrow accounting is conserved; cascade depth limit; **A↔B cycle terminates**; replay rejected; bad signature rejected; refund only after the deadline; non-maintainer can't approve; fuzz amounts |
| Adapter | Webhook signature verification; normalisation fixtures from real GitHub payloads; dedupe |
| End to end | `Scenario.s.sol` runs the whole story on Anvil in one command. It's the CI check **and** the offline backup demo |
| Rehearsal | Run the live demo at least 5 times on the real testnet before judging |

---

## 14. Demo script (3 minutes)

| Time | Beat | Say / show |
|---|---|---|
| 0:00 | **Hook** | "December 2021: Log4Shell. Thousands of downstream projects scrambled, and none of them had a programmable way to fund the fix together. Their code was connected; their money wasn't." |
| 0:25 | **Graph** | Show Library A → Project B, Project C. "Each node is a real repo and real contracts." |
| 0:40 | **Commitment** | Build B's rule live in the WHEN/IF/THEN builder and deposit 500 USDC. C's matching commitment is already armed. |
| 1:10 | **Trigger** | Teammate pushes a `critical` release to the `library-a` repo **on screen**. The feed immediately shows "GitHub event received → attestation signed → tx pending". About 12–20s later B's node turns amber. Fill that wait by explaining the signed attestation. |
| 1:40 | **Fix** | Contributor submits the migration PR URL as a claim. Maintainer approves. |
| 2:05 | **Cascade** | Escrow releases, B turns green, **and C reacts automatically**: matching reward paid, C turns green. Show the single transaction on the explorer. |
| 2:30 | **Why blockchain** | "Three organisations, no shared bank account, no trust, and the commitments enforced themselves." |
| 2:45 | **Close** | "Cascade: programmable incident response for the open-source supply chain." |

**Backups, in order:** simulate button (same contract path) → local Anvil → recorded video.

---

## 15. Judge Q&A preparation

| Question | Answer |
|---|---|
| Why not a database + Stripe? | The parties are independent organisations with no shared legal entity or trust. Escrow must be enforced by code and publicly auditable. |
| Who verifies the event? | Signed EIP-712 attestations with the evidence URL on-chain. The contract supports M-of-N attesters. Production: Chainlink Functions or a staked attester set. |
| What stops infinite cascades? | Each commitment executes once, plus depth and subscriber limits. We have a test that proves an A↔B cycle terminates. |
| What if nobody fixes it? | Deadline → the funder gets a refund. No funds are ever stuck. |
| Why would projects deposit money? | Like insurance: pre-committing turns a chaotic incident into a funded, automatic response. Foundations and companies already pay for security response; this makes it programmable. |
| Can a maintainer cheat? | M-of-N approvals; every claim and approval is public. Roadmap: dispute window, Safe multisig. |
| How does this scale? | Any event source can plug into the oracle (OSV, npm, security advisories); any project can subscribe. |

---

## 16. Team plan (4 people, ~36 hours)

| Role | Owns |
|---|---|
| **A: Contracts lead** | CommitmentEngine, cascade logic, Foundry tests |
| **B: Contracts + adapter** | Registry, EventOracle, MockUSDC, adapter (webhook, signer, relayer), deploy/seed scripts |
| **C: Frontend lead** | Graph + animations, activity feed, wallet integration |
| **D: Frontend + pitch** | Builder, detail/claim/approve screens, GitHub repos setup, slides, demo video |

| Hours | Milestone |
|---|---|
| 0–3 | Freeze interfaces (§5) and EIP-712 types in `shared/`; create 3 GitHub repos; wireframes |
| 3–12 | Contracts + tests; adapter receiving webhooks; UI on mock data |
| 12–18 | Deploy to Ethereum Sepolia (verify on Etherscan); frontend reads/writes real contracts |
| 18–24 | **Full P0 scenario working end to end** ← most important checkpoint |
| 24–30 | P1 depth (M-of-N, stream pause, succession), cascade animation polish |
| 30–34 | Record backup video, seed/reset script, rehearse 5+ times |
| 34–36 | Buffer. No new features |

---

## 17. Roadmap (closing pitch slide)
1. **Real event sources:** OSV.dev, GitHub Security Advisories, npm deprecations.
2. **Decentralised attesters** with staking and slashing, or Chainlink Functions.
3. **Streaming payments** (e.g. Superfluid) for continuous maintainer funding with programmable pauses.
4. **Safe multisig** maintainer sets and dispute windows.
5. **Commitment marketplace:** foundations co-fund ecosystem-wide security commitments.

---

## 18. Definition of done
- A judge can watch a **real GitHub release** cause a **real on-chain payout** and an **automatic downstream reaction**, all inside 3 minutes, with every step linked to evidence (GitHub URL + transaction hash).
- `forge test` passes, including the cascade-cycle and refund tests.
- The demo works on the testnet, on local Anvil, and as a recorded video.
