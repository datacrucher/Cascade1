# Cascade: Programmable incident response for the open-source supply chain

[![CI](https://github.com/datacrucher/Cascade1/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/datacrucher/Cascade1/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Solidity 0.8.24](https://img.shields.io/badge/Solidity-0.8.24-363636?logo=solidity)
![Built with Foundry](https://img.shields.io/badge/built%20with-Foundry-FFDB1C)
![Next.js 15](https://img.shields.io/badge/Next.js-15.5-black?logo=next.js)
![Tests: 168 passing](https://img.shields.io/badge/tests-168%20passing-brightgreen)
![Contract line coverage: 100%](https://img.shields.io/badge/contract%20line%20coverage-100%25-brightgreen)

Cascade lets open-source projects publish **escrow-backed WHEN / IF / THEN commitments**. A verified GitHub event, such as an upstream project publishing a critical release, triggers them on-chain. Maintainers approve the contributor's fix on-chain, the contract pays out from escrow, and that payout can **trigger other commitments in the same transaction**.

Built for problem statement **PS-BLK-01, "Chain of Consequences"**. Status: hackathon MVP that runs end to end on a local Anvil chain (Anvil is Foundry's local Ethereum node). It is not audited, and there is no public testnet deployment yet.

Design doc: [docs/PS-BLK-01-MVP-Design.md](docs/PS-BLK-01-MVP-Design.md) · Runbook: [docs/RUNBOOK.md](docs/RUNBOOK.md) · Build plan: [docs/BUILD_PROMPT.md](docs/BUILD_PROMPT.md) · Deck: [docs/Cascade-PS-BLK-01.pptx](docs/Cascade-PS-BLK-01.pptx) · Security: [SECURITY.md](SECURITY.md) · Jump to: [Requirement coverage](#ps-blk-01-requirement-coverage) · [Screenshots](#screenshots) · [Testing](#testing-and-quality) · [Demo](#running-the-end-to-end-cascade-demo)

![Cascade overview after one maintainer approval: Project B's 500 USDC bounty and Project C's 250 USDC match both executed in the same transaction](docs/screenshots/03-overview-cascade-executed.png)

*One maintainer approval on Project B's bounty paid the contributor 500 USDC, and Project C's commitment reacted in the same transaction with a 250 USDC match. Captured from a local Anvil run; see [Screenshots](#screenshots).*

---

## Submission summary

**Chosen vertical:** blockchain, problem statement PS-BLK-01 "Chain of Consequences". The users are open-source project maintainers (who fund and approve) and contributors (who fix and get paid).

**Approach and logic:** each incident-response policy is a WHEN / IF / THEN rule with its funds locked in escrow. The contracts decide from context:

- **Which event:** only commitments watching that project and event type react.
- **How severe:** an event below the rule's minimum severity is ignored.
- **State and time:** only active, unexpired commitments trigger.
- **Who is acting:** only the owner project's maintainers approve, and never their own claim.
- **What happens next:** a payout can trigger further commitments, up to depth 3.

The logic is deterministic on-chain rules. No AI model makes any decision.

**How it works:** GitHub release → adapter verifies and signs it → `EventOracle` checks the signature → `CommitmentEngine` triggers matching rules → contributor claims with a PR → maintainers approve → escrow pays out and cascades. See [Cascading, atomic execution](#cascading-atomic-execution).

**Assumptions:**

- Maintainers review the PR themselves; the contract does not check that it was merged.
- The attester set is trusted to report releases honestly. The demo uses one attester.
- A release is critical if its tag ends in `-critical`, or its title or body contains `[critical]`.
- MockUSDC on a local chain stands in for real money.
- INR estimates are planning figures, not an exchange rate.

## The problem

Modern software is built on open-source libraries. When an upstream library ships a critical release (a security fix or a breaking change), every downstream project has to migrate, and quickly.

Today that response is improvised:

- **Funding comes after the incident.** Budgets are argued over while the vulnerable version is still in production.
- **Contributors don't know what they will be paid**, or whether they will be paid at all, so the people best placed to fix things wait.
- **Teams duplicate work.** Two products built on the same dependency often commission the same migration twice.
- **There is no audit trail** connecting the upstream event, the fix, the approval and the payment.

## Our solution

Cascade turns an incident-response policy into a commitment that is funded in advance and enforced by a contract:

| | |
|---|---|
| **Pre-funded** | The project locks the bounty in escrow when it writes the rule, not after the incident. |
| **Event-driven** | A signed, verified GitHub release event triggers the rule on-chain. Nobody has to notice it and file a ticket. |
| **Human-approved** | Money moves only when the project's own maintainers approve the contributor's claim on-chain (M-of-N, no self-approval). |
| **Composable** | One commitment's payout can trigger other commitments, so co-funding happens in the same transaction. |
| **Auditable** | The event, the claim (including the PR URL), every approval and every payout are on-chain records. |

This repository contains the four smart contracts, the event adapter that turns GitHub webhooks into signed attestations, a Next.js web app, and tests for each part.

## PS-BLK-01 requirement coverage

The problem statement's official scenario ([design doc §1](docs/PS-BLK-01-MVP-Design.md#what-the-mvp-must-prove-the-official-scenario)), point by point. Test names are Foundry tests in [contracts/test/](contracts/test/) unless a file is named.

| # | Requirement | Implementation | Verified by |
|---|---|---|---|
| 1 | Ecosystem graph: Library A → Project B, Project C | `ProjectRegistry.registerProject` and `addDependency`; [Seed.s.sol](contracts/script/Seed.s.sol); graph in [EcosystemGraph.tsx](web/src/components/graph/EcosystemGraph.tsx) | `test_seededGraph`, `test_addDependency_rules` |
| 2 | Project B creates a WHEN / IF / THEN commitment and deposits testnet funds into escrow | `CommitmentEngine.createCommitment` pulls MockUSDC into escrow; guided builder at `/commitments/new` | `test_create_storesCommitmentAndPullsEscrow`, plus 9 `test_create_reverts*` validation cases |
| 3 | A critical release in Library A is detected: real GitHub release → signed attestation → on-chain | Adapter: [webhook.ts](adapter/src/webhook.ts) (HMAC) → [normalize.ts](adapter/src/normalize.ts) → [signer.ts](adapter/src/signer.ts) (EIP-712) → [relayer.ts](adapter/src/relayer.ts) → `EventOracle.attest` | [webhook.test.ts](adapter/test/webhook.test.ts), [normalize.test.ts](adapter/test/normalize.test.ts), [signer.test.ts](adapter/test/signer.test.ts); `test_attest_validSignature_emitsAndTriggers`; `test_typescriptDigestAndSignature_acceptedOnChain` (TypeScript ↔ Solidity golden vector) |
| 4 | Project B's commitment is triggered | `EventOracle` → `CommitmentEngine.onEvent` → `_dispatch` (matches the project and event type, filters by severity and deadline, reacts only if `ACTIVE`) | `test_trigger_recordsCauseAndDepth`, `test_severityBelowMin_doesNotTrigger`, `test_otherProjectOrType_doesNotTrigger` |
| 5 | A contributor submits a migration PR as a claim | `submitClaim(id, prUrl)`; *Submit claim* on `/bounties` | `test_submitClaim_recordsClaim`, `test_submitClaim_revertsOnEmptyPrAndUnknownId` |
| 6 | An authorised maintainer approves it on-chain | `approveClaim`: only the owner project's maintainers, M-of-N, no self-approval; *Approve* on `/commitments/[id]` | `test_approve_revertsForNonMaintainer`, `test_approve_claimantCannotApproveOwnClaim`, `test_approve_sameMaintainerCannotApproveTwice` |
| 7 | The contract releases escrow to the contributor | `_execute`: checks-effects-interactions, then a `SafeERC20` transfer | `test_officialScenario_endToEnd`, `invariant_escrowConserved`, `invariant_noValueCreatedOrLost` |
| 8 | A second downstream commitment (Project C) automatically reacts | C#1 (`MATCH_CLAIMANT`, triggered by B#1's execution) runs in the same transaction at depth 1 | `test_officialScenario_endToEnd`, `test_fanOut_multipleSubscribers`, `test_depthLimit_respected`, `test_cycle_AB_*`; the CI `e2e` job checks the contributor ends with 750 MockUSDC |

Beyond the scenario: refunds after the deadline, an M-of-N attester threshold, replay protection, depth and cycle limits, the Bounty Estimator, and a scripted offline demo (`pnpm scenario`).

## Screenshots

Captured from a production build of the web app against local Anvil. The adapter's `/simulate` endpoint produced the signed attestation (the same code path as a GitHub webhook). Then the contributor's claim and the Project B maintainer's approval were sent on-chain. The demo PR URL is a placeholder, so its live GitHub status reads *Not found*. For this capture the adapter ran on port 8788 instead of 8787.

| | |
|---|---|
| ![Overview before the event: 750 USDC in escrow across B#1 and C#1, both Active](docs/screenshots/01-overview-armed.png)<br>**Before:** 750 USDC escrowed in B#1 (bounty) and C#1 (match). | ![Overview after one approval: B#1 and C#1 Executed, 750 USDC paid out](docs/screenshots/03-overview-cascade-executed.png)<br>**After one approval:** B#1 and C#1 executed in one transaction; 750 USDC paid out. |
| ![Commitment builder with the Bounty Estimator expanded on the Critical tier](docs/screenshots/02-builder-bounty-estimator.png)<br>**Builder:** WHEN / IF / THEN with the Bounty Estimator (Critical tier: ₹50,000). It never changes the escrow amount. | ![B#1 detail page: lifecycle, rule, approved claim, history and the linked C#1](docs/screenshots/04-commitment-b1-executed.png)<br>**B#1 detail:** lifecycle, rule, approved claim, history with transaction hashes, and the linked C#1. |
| ![Activity log with adapter stages and on-chain events](docs/screenshots/05-activity-log.png)<br>**Activity:** adapter stages (received, signed, submitted, confirmed) followed by the on-chain trigger, claim, approval and both payouts. | ![Sandbox: simulate a release, adapter health checks, contract addresses](docs/screenshots/06-sandbox.png)<br>**Sandbox:** simulate a critical release, adapter health checks, test accounts and contract addresses. |

## Illustrative example: OSRM, Swiggy, Instamart and Zomato

> **Illustrative scenario. The integrations, incident, dependencies and amounts are hypothetical. We do not claim that any of these companies uses OSRM or Cascade, or experienced this incident.**

**Project A: OSRM (Open Source Routing Machine).** A real open-source routing engine for OpenStreetMap data: https://github.com/Project-OSRM/osrm-backend.

- In the story, it is the upstream project, and it publishes a *hypothetical* critical routing release.
- **In the live demo, this role is played by our own test repository, "Library A" (`REPO_A_URL`).** Cascade is not connected to OSRM's real repository, and no OSRM vulnerability is implied.

**Project B: Swiggy Food Delivery.** A hypothetical downstream user of OSRM. Its commitment:

- **WHEN** OSRM publishes a critical release,
- **IF** a contributor submits their migration PR as a claim, and an authorised Swiggy maintainer approves that claim on-chain before the deadline,
- **THEN** release the escrowed bounty to the contributor.
- Illustrative budget: ₹50,000. In the demo: **B#1 = 500 MockUSDC**.

**Project C: Instamart.** Swiggy's quick-commerce business: part of Swiggy, not a separate company. Its commitment watches Swiggy Food Delivery's:

- **WHEN** Swiggy Food Delivery's commitment executes,
- **THEN** automatically pay the **same contributor** a matching reward of 50% of Swiggy's bounty (illustrative ₹25,000). In the demo: **C#1 = 250 MockUSDC**, paid in the same transaction.
- Why: the approved migration can be reused for the same dependency, so Instamart co-funds that work instead of commissioning it again.
- To be candid: B and C belong to one company, so this pair shows automation across teams and budgets, not trust between strangers.

**Zomato.** An independent company. Illustratively, it could register its own project and create its own migration bounty on the same OSRM release.

- One attested release triggers every subscribed commitment (up to 10 per trigger) in the same oracle transaction.
- Each bounty then needs its own claim, approved by its own project's maintainers.
- Zomato does not depend on Swiggy and does not watch Swiggy's commitment.
- **Zomato is not part of the seeded demo.**

**The flow:**

1. OSRM publishes a critical release (signed and verified).
2. Swiggy's commitment becomes TRIGGERED.
3. A contributor submits their migration PR as a claim.
4. A Swiggy maintainer approves the claim on-chain.
5. The contract pays the contributor.
6. **In the same transaction**, Instamart's match pays the same contributor.

Separately, the same release also triggers Zomato's own commitment, which waits for its own claim and approval.

```mermaid
flowchart LR
  subgraph H["Hypothetical scenario (illustrative INR budgets)"]
    A["OSRM (Project A)<br/>publishes a critical release"]
    B["Swiggy Food Delivery (Project B)<br/>migration bounty · ₹50,000"]
    CL["Contributor submits<br/>migration PR as a claim"]
    AP["Swiggy maintainer<br/>approves the claim on-chain"]
    P["Payout to the contributor<br/>₹50,000"]
    C["Instamart (Project C, part of Swiggy)<br/>matching reward · ₹25,000"]
    Z["Zomato (independent)<br/>its own migration bounty"]
    ZC["Zomato's own claim<br/>and maintainer approval"]
  end
  A -->|"signed event triggers"| B
  B --> CL --> AP --> P
  P -->|"same transaction"| C
  A -.->|"same event, separate commitment"| Z
  Z -.-> ZC
```

## WHEN / IF / THEN explained

Every commitment is one rule with three parts, stored on-chain in `CommitmentEngine`:

| Part | Meaning | Options today | Swiggy's B#1 |
|---|---|---|---|
| **WHEN** (trigger) | The event that arms the rule | An **upstream event** (a project plus an event type), or **another commitment's execution** | Library A publishes a `CRITICAL_RELEASE` |
| **IF** (conditions) | What must be true before money moves | Minimum severity (upstream triggers only), whether a claim is required, how many maintainer approvals (M of N), and a deadline | Severity High or above; a claim; 1 approval; within 7 days |
| **THEN** (action) | What the contract does | `RELEASE_BOUNTY` (pays an approved claimant) or `MATCH_CLAIMANT` (pays whoever the source commitment paid) | `RELEASE_BOUNTY` of 500 MockUSDC |

Rules the contract enforces at creation:

- `RELEASE_BOUNTY` must require a claim. Its approvals must be at least the project's threshold and at most its maintainer count.
- `MATCH_CLAIMANT` must use a "commitment executed" trigger and needs no claim.
- `PAUSE_STREAM`, `RESUME_STREAM` and `ARM_BOUNTY` exist in the enum but revert with `UnsupportedAction`: they are planned work.
- The contract also accepts a `RELEASE_BOUNTY` whose trigger is another commitment's execution. The builder UI doesn't offer that combination yet.

**Lifecycle.** `ACTIVE` → `TRIGGERED` → `CLAIMED` (shown as "In review") → `EXECUTED`. A commitment past its deadline reads as `EXPIRED` (computed from the deadline, never stored), and the funder can then move it to `REFUNDED`.

**Event types:** `CRITICAL_RELEASE`, `BREAKING_RELEASE`, `MAINTAINER_INACTIVE`. **Severities:** `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`. The adapter currently produces only `CRITICAL_RELEASE` events.

## Economic model: why an illustrative ₹50,000

The bounty pays for an agreed, verified **remediation deliverable**: analysis, implementation, integration, testing and documentation. It is not the price of one line of code, and it is not a reward for merely reporting a bug.

- A **vulnerability-report reward** pays for *finding* a flaw.
- A **remediation bounty** pays for a *delivered, approved fix* in your own product.

| Activity | Estimated hours |
|---|---:|
| Vulnerability analysis and triage | 4 |
| Implementation of the fix | 10 |
| Integration and compatibility work | 6 |
| Testing and validation | 6 |
| Documentation and PR preparation | 4 |
| **Total** | **30** |

```
Bounty = (Estimated hours × Hourly rate) × (1 + Urgency premium)
       = (30 × ₹1,500) × 1.10
       = ₹45,000 + ₹4,500
       = ₹49,500 ≈ ₹50,000
```

Assumptions:

- 30 hours is the estimated effort for the whole remediation scope.
- ₹1,500 per hour is an illustrative blended rate, not any company's rate.
- 10% is a hypothetical urgency premium.
- Real budgets depend on severity, complexity, business impact, effort and available budget.
- This is a proposed example, not an industry standard.

For scale, IBM's *Cost of a Data Breach Report 2025* puts the average cost of a data breach in India at INR 220 million, about ₹22 crore ([IBM India newsroom, 7 August 2025](https://in.newsroom.ibm.com/2025-08-07-India-Records-Highest-Average-Cost-of-a-Data-Breach-IBM)). Seen that way, a pre-funded remediation bounty works like insurance: a small, known cost committed in advance so that the response to an incident is funded and automatic.

## Severity tiers and the Bounty Estimator

**Illustrative planning tiers.** Every tier uses the same ₹1,500/h rate and 10% premium; only the hours differ, so the tiers always agree with the formula above:

| Tier | Hours | Unrounded | Suggested |
|---|---:|---:|---:|
| Low | 3 | ₹4,950 | ₹5,000 |
| Medium | 9 | ₹14,850 | ₹15,000 |
| High | 18 | ₹29,700 | ₹30,000 |
| Critical (default) | 30 | ₹49,500 | ₹50,000 |

Tiers are planning guidance only. Each commitment escrows a fixed amount, and on-chain severity is only the WHEN filter.

**The Bounty Estimator** ("Bounty Estimator — Calculate your remediation budget") sits in the commitment builder at `/commitments/new`, below the *Escrow amount* field. It is collapsed by default and works for both commitment types.

- Pick a tier, or type your own hours, hourly rate (₹) and urgency premium (0–100%). Editing any value after picking a tier shows "Custom".
- It shows base cost, urgency premium, unrounded and suggested bounty, using exactly this calculation:
  ```
  Base cost         = Estimated hours × Hourly rate
  Urgency premium   = Base cost × Urgency % / 100
  Unrounded bounty  = Base cost + Urgency premium
  Suggested bounty  = Unrounded bounty rounded to the nearest ₹1,000 (halves round up)
  ```
  It computes in integer paise, so rounding is exact.
- Invalid inputs (empty, zero or negative hours or rate, urgency outside 0–100) show inline errors, and no result is shown until they are fixed.
- It shows the INR estimate and the on-chain escrow deposit in two separate boxes. The escrow box is a read-only echo of what you typed in *Escrow amount*.
- **Planning only.** It never writes the escrow amount, never converts INR to tokens, and does not change the *Minimum severity* condition.
- **Not saved.** Cascade has no off-chain database, and the on-chain `Commitment` struct has no metadata field, so the estimate is not stored with the commitment.

Code: [web/src/lib/bounty.ts](web/src/lib/bounty.ts) (a pure module with no blockchain imports), tests in [web/src/lib/bounty.test.ts](web/src/lib/bounty.test.ts), and UI in [web/src/components/builder/BountyEstimator.tsx](web/src/components/builder/BountyEstimator.tsx).

## INR budget versus on-chain escrow

> [!NOTE]
> **Illustrative real-world budget (INR, off-chain planning)**
> - Swiggy Food Delivery's bounty: ₹50,000
> - Instamart's matching reward: ₹25,000

> [!IMPORTANT]
> **On-chain demo escrow (test tokens on local Anvil)**
> - B#1: **500 MockUSDC**
> - C#1: **250 MockUSDC**
> - When B#1's claim is approved, the contributor receives **500 + 250 = 750 MockUSDC in one transaction**.
> - MockUSDC is a test ERC-20 token (ERC-20 is Ethereum's standard token interface): symbol `USDC`, 6 decimals, mintable by anyone. It has no value.

> INR figures are illustrative budgeting examples. The local Anvil demo uses test tokens and does not process actual INR payments. No fixed INR equivalence is assumed for the demo token.

## Blockchain architecture overview

Cascade has three parts: four smart contracts, an off-chain **event adapter**, and a **web app**.

**Why an oracle is needed.** A smart contract cannot make web requests: every node must compute the same result, and GitHub's answer could differ from node to node or over time. So an off-chain adapter watches GitHub and submits **signed facts** to the chain. The adapter is part of the trust boundary.

**Event adapter pipeline:**

1. A release is published on GitHub.
2. GitHub sends a webhook to the adapter.
3. The adapter checks the webhook's HMAC-SHA256 signature (HMAC: a hash-based message authentication code made with a shared secret).
4. It classifies the release as critical or not.
5. The attester key signs an EIP-712 attestation (a signed, structured statement of the event; see [EIP-712 and the EventOracle](#eip-712-and-the-eventoracle)).
6. The relayer key submits `attest()` and pays the gas.
7. `EventOracle` verifies the attestation.
8. `CommitmentEngine.onEvent` triggers the subscribed commitments.

The adapter streams each stage to the web app's activity feed over Server-Sent Events (SSE, a one-way stream from server to browser over HTTP).

From then on, people act through their own wallets: contributors submit claims and maintainers approve them, directly against `CommitmentEngine`.

## Smart-contract components

Four contracts in [contracts/src/](contracts/src/), built with Solidity 0.8.24 and OpenZeppelin Contracts v5.1.0.

| Contract | Role |
|---|---|
| [`ProjectRegistry`](contracts/src/ProjectRegistry.sol) | Projects, maintainers, approval thresholds and dependency edges |
| [`EventOracle`](contracts/src/EventOracle.sol) | Verifies M-of-N EIP-712 attestations of GitHub events, blocks replays, forwards them to the engine |
| [`CommitmentEngine`](contracts/src/CommitmentEngine.sol) | Holds **all** escrow; stores rules, claims and approvals; runs the cascade |
| [`MockUSDC`](contracts/src/MockUSDC.sol) | Test ERC-20: "Mock USDC", symbol `USDC`, 6 decimals; anyone may mint up to 100,000 per call |

There is no separate escrow contract.

### ProjectRegistry

- `registerProject(name, repoUrl, maintainers, threshold)` is permissionless, and project ids start at 1.
- Each repo URL can be registered only once (`projectIdByRepo`).
- Each project has 1–20 distinct maintainers and an approval threshold, both **fixed at registration**. There is no function to add or remove maintainers.
- `addDependency(downstream, upstream)` must be called by a maintainer of the downstream project. The edges draw the ecosystem graph.

### CommitmentEngine

The engine has **no owner and no admin functions**, and it is not upgradeable. Nobody can move escrow except through the rules below.

| Function | Who | What it does |
|---|---|---|
| `createCommitment(ownerProject, trigger, condition, action, escrowAmount)` | A maintainer of `ownerProject`, who becomes the `funder` | Validates the rule, then pulls the escrow with `transferFrom` (approve the engine first). The amount must be above 0, the deadline in the future, and at most 10 commitments may subscribe to one trigger. |
| `onEvent(eventId, projectId, eventType, severity)` | `EventOracle` only | Triggers matching `ACTIVE` commitments at cascade depth 0 |
| `submitClaim(id, prUrl)` | Anyone (the claimant) | Allowed while `TRIGGERED` or `CLAIMED` and before the deadline. The PR URL is **stored on-chain**. Several claims may compete. |
| `approveClaim(id, claimIndex)` | A maintainer of the owner project, not the claimant | Each maintainer approves once, before the deadline. The approval that reaches `approvalsRequired` pays out and runs the cascade **in that same transaction**. Self-approval reverts with `SelfApproval`. |
| `rejectClaim(id, claimIndex)` | Any single maintainer of the owner project | Rejects a pending claim. With no pending claims left, the state returns to `TRIGGERED`. |
| `refund(id)` | The funder | After the deadline, if the commitment was neither executed nor refunded |

Limits: `MAX_DEPTH = 3` cascade levels and `MAX_SUBSCRIBERS = 10` per trigger. `totalEscrowed()` tracks the escrow of live commitments; a fuzz test ([contracts/test/Escrow.t.sol](contracts/test/Escrow.t.sol)) checks that escrow is conserved across payout, cascade and refund paths.

## EIP-712 and the EventOracle

**EIP-712** (Ethereum Improvement Proposal 712) is a standard for signing *structured data* instead of an opaque blob. Wallets can show what is being signed, and contracts can rebuild the exact same hash and recover who signed it. The signature is also bound to one chain and one contract, so it cannot be replayed elsewhere.

Cascade's attestation:

```
Domain:  name "CascadeOracle", version "1", chainId, verifyingContract = EventOracle address

EventAttestation(
  uint256 projectId,    // the upstream project the event is about
  uint8   eventType,    // CRITICAL_RELEASE, BREAKING_RELEASE or MAINTAINER_INACTIVE
  uint8   severity,     // LOW, MEDIUM, HIGH or CRITICAL
  string  version,      // the release tag, e.g. v2.0.0-critical
  string  evidenceURI,  // the GitHub release URL (or simulated://… for the demo button)
  bytes32 sourceId,     // a unique id for the source event, used for replay protection
  uint64  timestamp     // when the event happened (the release's published_at)
)
```

- **`sourceId`** makes every event single-use. For webhooks it is `keccak256(GitHub delivery id)`; for the simulate button, `keccak256("simulate:<uuid>")`. The oracle rejects a `sourceId` it has seen before.
- **`timestamp`** records when the event happened at the source, separately from the block time.
- The EIP-712 digest becomes the on-chain **`eventId`**.

`attest(attestation, signatures)` can be submitted by anyone (in practice, the relayer). Its authority comes only from the signatures: at least `threshold` signatures from **distinct** registered attesters. It also rejects out-of-range event types and severities. On success it emits `EventAttested` and calls `CommitmentEngine.onEvent`.

The oracle's owner (the deployer account) can `addAttester`, `removeAttester` and `setThreshold`, and can call `setEngine` once. **M-of-N attestation is implemented; the demo runs 1-of-1.**

**Attester and relayer keys** are deliberately separate:

| Key | Does | Never does |
|---|---|---|
| Attester | Signs EIP-712 attestations off-chain | Sends transactions or holds gas money |
| Relayer | Submits `attest()` and pays gas | Has any authority: a relayer without a valid attester signature achieves nothing |

The adapter refuses to start if the two keys are identical.

> **Trust caveat.** The attester is an explicit trust assumption, and separating the keys does not remove it. A dishonest or compromised attester could forge an event. But a forged event can only *trigger* bounties: each bounty still needs its own project's maintainers to approve a claim before any money moves.

## Cascading, atomic execution

**Atomic execution** means the payout and every reaction it causes are part of one transaction, so they all succeed together, or the transaction reverts and nothing moves.

When the deciding approval lands, `approveClaim` calls `_execute`, which:

1. marks the commitment `EXECUTED`;
2. records the recipient;
3. transfers the tokens;
4. emits `CommitmentExecuted`;
5. if the depth is below 3, dispatches every commitment subscribed to this execution, at depth + 1.

`_dispatch` **skips** subscribers that are not `ACTIVE`, are past their deadline, or (for upstream triggers) are below their minimum severity. Matching commitments (`MATCH_CLAIMANT`) execute immediately. Skipping a subscriber, or reaching the depth cap, ends that branch quietly; neither reverts the transaction.

There is no try/catch around transfers: transfers either all succeed or the whole transaction reverts.

**Loops are safe.** Each commitment executes at most once, and the depth is capped, so even two commitments subscribed to each other terminate. See `test_cycle_AB_*` in [contracts/test/Cascade.t.sol](contracts/test/Cascade.t.sol).

```mermaid
sequenceDiagram
  actor M as B maintainer
  participant E as CommitmentEngine
  participant T as MockUSDC
  actor K as Contributor
  Note over M,K: One transaction: approveClaim on B#35;1
  M->>E: approveClaim(B#35;1, claim index)
  E->>E: B#35;1 reaches its approval threshold, marked EXECUTED
  E->>T: transfer 500 MockUSDC
  T-->>K: +500
  E->>E: dispatch subscribers of B#35;1, finds C#35;1
  E->>E: C#35;1 TRIGGERED, then EXECUTED (no claim needed)
  E->>T: transfer 250 MockUSDC
  T-->>K: +250
  Note over M,K: Contributor +750 MockUSDC, both events in the same transaction
```

> **About the animation.** The web graph replays the decoded events one step every 700 ms (`STEP_MS` in [web/src/lib/env.ts](web/src/lib/env.ts)) so people can follow them. That is animation only: on-chain, everything happened in one transaction, in one block.

## On-chain versus off-chain

| Off-chain | On-chain |
|---|---|
| Receiving the GitHub webhook and checking its HMAC (adapter) | Projects, repos, maintainers, thresholds and dependencies (`ProjectRegistry`) |
| Classifying critical releases (adapter) | Commitment rules and escrow balances (`CommitmentEngine`) |
| EIP-712 signing (adapter, attester key) | Attestation checks: signatures, threshold, replay, ranges (`EventOracle`) |
| Building and paying for transactions (relayer key) | The event record (`EventAttested`) and triggering |
| Webhook delivery de-duplication (adapter memory) | Claims, **including the PR URL** |
| PR status lookup (`/api/github/pr`) and the simulate proxy (`/api/simulate`) | Maintainer approvals and rejections, payouts, the cascade and refunds |
| UI, activity feed and graph animation | |

The blockchain enforces the verified inputs it receives. **It never fetches GitHub data itself.** The PR's live status (open, merged, closed) is shown to maintainers in the UI, but approval is a maintainer's on-chain decision.

## System architecture diagram

```mermaid
flowchart TB
  GH["GitHub<br/>release published"]
  subgraph OFF["Off-chain: event adapter (Hono, port 8787)"]
    AD["Verify HMAC · classify critical<br/>EIP-712 sign with the attester key"]
    RL["Relayer key<br/>submits attest(), pays gas"]
  end
  subgraph ON["On-chain (local Anvil, chain 31337)"]
    OR["EventOracle<br/>signatures · threshold · replay"]
    EN["CommitmentEngine<br/>escrow · claims · approvals · cascade"]
    REG["ProjectRegistry<br/>projects · maintainers · dependencies"]
    TOK["MockUSDC<br/>test ERC-20"]
  end
  subgraph APP["Web app (Next.js, port 3000) and wallets"]
    WEB["Builder · bounties · graph · activity"]
    MW["Maintainer wallet<br/>createCommitment · approveClaim"]
    CW["Contributor wallet<br/>submitClaim with PR URL"]
  end
  GH -->|"webhook (HMAC-SHA256)"| AD
  AD -->|"signed attestation"| RL
  RL -->|"attest()"| OR
  OR -->|"onEvent()"| EN
  EN -.->|"reads maintainers and thresholds"| REG
  EN -->|"escrow in, payouts out"| TOK
  TOK -->|"payout"| CW
  MW -->|"transactions"| EN
  CW -->|"transactions"| EN
  WEB -.->|"reads state and events"| EN
  AD -.->|"SSE progress (/events)"| WEB
```

## Repository structure

```
contracts/    Foundry project
  src/        ProjectRegistry, EventOracle, CommitmentEngine, MockUSDC, CascadeTypes, interfaces/
  script/     Deploy, Seed, Scenario (+ CascadeScript: shared helpers and the dev-key guard)
  test/       Registry, Oracle, Engine, Cascade, Escrow (fuzz), Refund, GoldenVector, ScriptGuard
  lib/        OpenZeppelin Contracts v5.1.0 and forge-std (git submodules)
adapter/      Event adapter (Hono, port 8787): GitHub webhook → EIP-712 attestation → EventOracle
  src/        app, webhook, simulate, normalize, signer, relayer, pipeline, events (SSE), registry, config, preflight
  test/       vitest unit tests
web/          Next.js App Router frontend (port 3000)
  src/app/    pages (see Frontend routes) and the /api/simulate and /api/github/pr server routes
  src/components/  builder (CommitmentBuilder, BountyEstimator), graph, claims, shared UI
  src/lib/    bounty (estimator), format, env, wagmi, cascade, snapshot, tx
shared/       Single source of truth: enums, EIP-712 types, ABIs, deployed addresses
  addresses/  31337.json (local deployment) and 31337.seed.json (seeded ids)
scripts/      Cross-platform Node helpers: forge-script, sync-shared, webhook-forward, load-env
docs/         Design doc, build prompt, runbook, pitch deck
  screenshots/  README screenshots from a local Anvil run
.github/workflows/ci.yml   CI: contracts, TypeScript, end to end on Anvil
SECURITY.md   Vulnerability reporting and threat model
LICENSE       MIT
```

## Technology stack

| Layer | Technology |
|---|---|
| Contracts | Solidity 0.8.24 (EVM `cancun`), Foundry (`forge`, `anvil`, `cast`), OpenZeppelin Contracts v5.1.0, forge-std |
| Event adapter | Node.js 20+, TypeScript, Hono 4 with `@hono/node-server`, `@octokit/webhooks` (signature verification), viem 2, tsx, vitest |
| Web app | Next.js 15.5 (App Router), React 19.1, wagmi 2, viem 2, RainbowKit 2, TanStack Query 5, React Flow (`@xyflow/react` 12), Framer Motion 12, Tailwind CSS 4, vitest |
| Shared | TypeScript enums, EIP-712 types, generated ABIs and addresses (`@cascade/shared`) |
| Tooling | pnpm 9 workspaces, smee-client for local webhook delivery |

## Frontend routes

| Route | Who | What |
|---|---|---|
| `/` | Everyone | Overview: escrow, bounty and payout stats; ecosystem graph; live activity; latest commitments |
| `/commitments` | Everyone | Table of all commitments, filterable by state |
| `/commitments/new` | Maintainer | Guided builder: Type → Owner → When → If → Then (with the Bounty Estimator) → Summary → *Approve* → *Create* (two wallet transactions) |
| `/commitments/[id]` | Everyone | Lifecycle, rule, claims with live GitHub PR status, Approve / Reject (owner project's maintainers only), history with evidence links, refund after the deadline, linked cascade commitments |
| `/bounties` | Contributor | Triggered bounties, *Submit claim* with a PR URL, own claims, payouts and balance |
| `/activity` | Everyone | Full event log: adapter stages and on-chain events |
| `/sandbox` | Presenter | Simulate a critical release (same signer path as the webhook), MockUSDC faucet, Anvil test accounts, adapter health, contract addresses, repositories |
| `/api/simulate` | (server) | Proxies the adapter's `POST /simulate`, so `DEMO_SECRET` never reaches the browser |
| `/api/github/pr` | (server) | Live PR status from the GitHub REST API (`GITHUB_TOKEN` is optional; a 404 is reported as `not_found`) |

**Graph colours:** Active grey, Triggered amber, In review blue (contract state `CLAIMED`), Executed green, Expired and Refunded grey.

**Anvil test accounts.** On `/sandbox` and in the *Connect wallet* modal you can act as a public, unlocked Anvil dev account. Anvil signs for it, so no browser extension is needed, and the transactions are real transactions through the real contracts.

The routes from before the UI restructure, `/builder`, `/contributor` and `/demo`, only redirect to `/commitments/new`, `/bounties` and `/sandbox` ([web/next.config.ts](web/next.config.ts)).

## Prerequisites

- **Node.js 20+** and **pnpm 9** (`npm i -g pnpm@9`, or `corepack enable`).
- **Foundry** (`forge`, `anvil`, `cast`). Anvil is Foundry's local Ethereum node.
  - On Windows, unzip the `win32_amd64` release into `%USERPROFILE%\.foundry\bin`.
  - Git Bash does not always see it on `PATH`. Run this first in each Git Bash session:
    ```bash
    export PATH="$HOME/.foundry/bin:$PATH"
    ```
  - In PowerShell: `$env:Path = "$env:USERPROFILE\.foundry\bin;$env:Path"`
- **Git**, with submodules (OpenZeppelin and forge-std live in `contracts/lib/`).

## Installation and setup

**Bash (macOS, Linux, Git Bash):**

```bash
git clone --recurse-submodules <repo-url>
cd <repo-folder>
pnpm install
cp .env.example .env
cp web/.env.example web/.env.local
pnpm build:contracts
```

**Windows PowerShell 5.1:**

```powershell
git clone --recurse-submodules <repo-url>
cd <repo-folder>
pnpm install
Copy-Item .env.example .env
Copy-Item web/.env.example web/.env.local
pnpm build:contracts
```

If you cloned without submodules, run `git submodule update --init --recursive`. If the repository was populated through GitHub's browser uploader (which does not create submodule gitlinks), run `bash scripts/install-contract-deps.sh` from the repository root instead.

The copied files work as they are on local Anvil. Values still written as `<placeholders>` are treated as unset. For example, the adapter's webhook endpoint stays disabled until `GITHUB_WEBHOOK_SECRET` is set, and `DEMO_SECRET` falls back to `anvil-demo` on Anvil.

## Environment configuration

The root `.env` (from [.env.example](.env.example)) is read by the forge scripts and the adapter. Real environment variables take precedence over `.env`.

| Group | Keys | Purpose |
|---|---|---|
| Chain and RPC | `CHAIN`, `ANVIL_RPC_URL`, `SEPOLIA_RPC_URL`, `ETHERSCAN_API_KEY`, `VERIFY` | Which chain to use (`anvil` or `sepolia`), its RPC URL, and contract verification for Sepolia deploys |
| Signing mode | `SIGNER`, optional `BROWSER_WALLET_PORT` | Who signs deploy and seed: `key` (default, the private keys below), `browser` (MetaMask through forge's browser wallet; roles need only addresses) or `unlocked` (Anvil's unlocked accounts, local only) |
| Deployer, attester, relayer | `DEPLOYER_PRIVATE_KEY` or `DEPLOYER_ADDRESS`, `ATTESTER_PRIVATE_KEY`, optional `ATTESTER_ADDRESS`, `RELAYER_PRIVATE_KEY` | Deploys and owns the oracle; signs attestations; submits them and pays gas. Attester and relayer must differ, and the adapter always needs their two keys. |
| Demo roles | `A_`, `B_` and `C_MAINTAINER_PRIVATE_KEY` or `_ADDRESS`, `B_MAINTAINER_2`, `CONTRIBUTOR_PRIVATE_KEY` or `CONTRIBUTOR_ADDRESS` | Actors used by the seed and scenario scripts. With `SIGNER=browser` the addresses are enough; if both are set they must match. |
| Repos | `REPO_A_URL`, `REPO_B_URL`, `REPO_C_URL` | GitHub repos registered by the seed. A release counts only if its repo matches a registered URL. |
| Seed options | `SEED_CREATE_B1`, `SEED_ETH_TOPUP_WEI`, `SCENARIO_PR_URL` | Whether the seed creates B#1 (see Flow 2); Sepolia gas top-ups; the PR URL the scenario claims with |
| Adapter | `ADAPTER_PORT`, `GITHUB_WEBHOOK_SECRET`, `DEMO_SECRET`, `CORS_ORIGINS` | Port (8787); webhook HMAC secret (unset: webhook answers 503); `x-demo-secret` for `/simulate`; allowed web origins |
| Webhook forwarding | `SMEE_URL` | Your smee.io channel for `pnpm webhook:forward` |

The private keys shipped in `.env.example` are **Anvil's public dev keys**, safe only on local chain 31337. The forge scripts, the adapter and `pnpm preflight` refuse Anvil's public keys and addresses on any other chain. For Sepolia, either generate fresh keys (`cast wallet new`) or set `SIGNER=browser` and approve each deploy and seed transaction in MetaMask, so no deployer or maintainer key is stored on disk. Both paths are in [docs/RUNBOOK.md](docs/RUNBOOK.md) (§1 and §1b).

The web app reads only `web/.env.local` (from [web/.env.example](web/.env.example)):

| Key | Purpose |
|---|---|
| `NEXT_PUBLIC_CHAIN` | `anvil` or `sepolia` |
| `NEXT_PUBLIC_ANVIL_RPC_URL`, `NEXT_PUBLIC_SEPOLIA_RPC_URL` | RPC endpoints the browser uses, for example `<your-rpc-url>` for Sepolia |
| `NEXT_PUBLIC_ADAPTER_URL` | Adapter URL for the live activity feed (SSE) and health checks |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | Optional; without it only browser-extension wallets (and Anvil accounts) are offered |
| `ADAPTER_URL` | Server-only: adapter URL as seen from the Next.js server |
| `DEMO_SECRET` | Server-only: must equal the adapter's `DEMO_SECRET` (defaults to `anvil-demo` on Anvil) |
| `GITHUB_TOKEN` | Server-only, optional: raises the GitHub API rate limit for PR status (no scopes needed) |

`NEXT_PUBLIC_*` values are inlined into the browser bundle, so never put secrets in them.

## Available scripts

Run from the repository root:

| Command | What it does |
|---|---|
| `pnpm dev` | Adapter (port 8787) and web (port 3000) together |
| `pnpm build` | Builds every workspace that has a build script |
| `pnpm test` | `test:contracts`, then every workspace's tests (adapter, shared and web vitest suites) |
| `pnpm test:contracts` | Contract tests (`forge test`) |
| `pnpm build:contracts` | `forge build`, then syncs `shared/` |
| `pnpm anvil` | Local chain, id 31337 |
| `pnpm deploy:local` | Deploys to local Anvil and writes `shared/addresses/31337.json` |
| `pnpm deploy:sepolia` | Deploys to Sepolia. Adds `--verify` (needs `ETHERSCAN_API_KEY`) unless `VERIFY=false`; extra flags such as `--resume` pass through |
| `pnpm seed` | Seeds the demo projects and commitments; writes `shared/addresses/<chainId>.seed.json` |
| `pnpm seed:projects` | Seed step 1, signed by the deployer: registers the three projects, mints MockUSDC and (on Sepolia) tops up gas. Used with `SIGNER=browser`, one MetaMask account per step |
| `pnpm seed:b` | Seed step 2, signed by the Project B maintainer: adds the A → B dependency and, if `SEED_CREATE_B1`, creates B#1 |
| `pnpm seed:c` | Seed step 3, signed by the Project C maintainer: adds the A → C dependency, creates C#1 and writes the seed file |
| `pnpm scenario` | Scripted offline end-to-end run on Anvil, after deploy and seed |
| `pnpm typecheck` | Type-checks every workspace |
| `pnpm sync:shared` | Regenerates `shared/abi` and `shared/addresses/index.ts` from the contract build |
| `pnpm preflight` | Read-only checklist: config and keys, GitHub repos, RPC, contracts, attester, balances, adapter health |
| `pnpm webhook:forward` | Forwards your smee.io channel to the local adapter's `/webhooks/github` |

Workspace scripts: `web` has `dev`, `build`, `start`, `lint`, `typecheck` and `test`; `adapter` has `dev`, `start`, `typecheck`, `test` and `preflight`; `shared` has `typecheck` and `test`. Run one with `pnpm --filter <workspace> <script>`, for example `pnpm --filter web lint`.

## Testing and quality

**168 automated tests pass**, and CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs all of them on every push to `main` and on every pull request.

| Suite | Runner | Tests | What it covers |
|---|---|---|---|
| Contracts | Foundry `forge test` | 83 in 9 suites | Each contract's state machine and validation; the official scenario end to end; cascade depth, cycles and fan-out; severity filtering; expiry and refunds; M-of-N oracle signatures and replay; a TypeScript ↔ Solidity EIP-712 golden vector; the deploy scripts' dev-key guard; a 256-run fuzz test and an invariant campaign (2 invariants, 128 runs × 40 calls) proving escrow is conserved |
| Adapter | vitest | 43 | Webhook HMAC verification (bad, missing and tampered signatures); release normalisation from real GitHub payload fixtures; de-duplication; EIP-712 signer against the golden vector; `/simulate` auth; config guards (dev keys, attester ≠ relayer); SSE replay |
| Web | vitest | 37 | Bounty Estimator: defaults, presets, rounding, integer-paise arithmetic, input validation, INR formatting, independence from the on-chain escrow |
| Shared | vitest | 5 | EIP-712 type string matches the field list; deterministic trigger keys; Anvil dev-address list |

**Solidity coverage** of `contracts/src` (`forge coverage --report summary --no-match-coverage "(script|test)/"`):

| Contract | Lines | Statements | Branches | Functions |
|---|---|---|---|---|
| `CommitmentEngine` | 100% (152/152) | 99.48% (192/193) | 97.73% (43/44) | 100% (21/21) |
| `EventOracle` | 100% (54/54) | 100% (70/70) | 100% (14/14) | 100% (10/10) |
| `ProjectRegistry` | 100% (45/45) | 100% (56/56) | 100% (8/8) | 100% (10/10) |
| `MockUSDC` | 100% (6/6) | 100% (4/4) | 100% (1/1) | 100% (3/3) |
| `CascadeTypes` | 100% (4/4) | 100% (4/4) | n/a | 100% (2/2) |
| **Total** | **100% (261/261)** | **99.69% (326/327)** | **98.51% (66/67)** | **100% (46/46)** |

The one uncovered branch is the defensive check `if (!c.condition.requiresClaim) revert ClaimNotRequired();` in `submitClaim` ([CommitmentEngine.sol](contracts/src/CommitmentEngine.sol)). It can't be reached. A commitment that needs no claim executes in the same call that triggers it, so it is never `TRIGGERED` or `CLAIMED` when `submitClaim` runs. `test_submitClaim_onAutoCommitment_reverts` shows the call reverting with `InvalidState(EXECUTED)` instead.

**What CI runs** (three jobs):

| Job | Steps |
|---|---|
| Contracts | `forge fmt --check`, `forge lint`, `forge build --sizes`, `forge test`, coverage (posted to the job summary) |
| TypeScript | `pnpm install --frozen-lockfile`, `pnpm typecheck` (shared, adapter, web), the vitest suites, `pnpm --filter web lint`, `pnpm --filter web build` |
| End to end | Starts Anvil, then `pnpm deploy:local`, `pnpm seed` and `pnpm scenario`, and asserts with `cast` that the contributor ends with exactly 750 MockUSDC |

`forge build --sizes` puts `CommitmentEngine` at 10,461 bytes of runtime code, 14,115 bytes under the EIP-170 limit. `forge lint` covers `contracts/src`; its three exclusions are explained in [contracts/foundry.toml](contracts/foundry.toml).

**Run the same checks locally:**

```bash
pnpm test                                  # forge test, then every vitest suite
pnpm typecheck
pnpm --filter web lint
cd contracts
forge fmt --check && forge lint
forge coverage --report summary --no-match-coverage "(script|test)/"
```

## Running the End-to-End Cascade Demo

**Roles.** Default Anvil accounts by index. These are public dev accounts for local use only; the scripts and the adapter refuse them on any other chain. Use one browser profile or window per role, and pick the account under *Test accounts* on `/sandbox` (or in *Connect wallet*).

| Index | Role | Address |
|---:|---|---|
| 0 | Deployer, oracle owner | `0xf39F…2266` |
| 1 | Attester | `0x7099…79C8` |
| 2 | Relayer | `0x3C44…93BC` |
| 3 | **B maintainer** | `0x90F7…b906` |
| 4 | **Contributor** | `0x15d3…6A65` |
| 5 | **C maintainer** | `0x9965…A4dc` |
| 6 | A maintainer | `0x976E…0aa9` |
| 7 | B maintainer 2 | `0x14dC…9955` |

**What the seed creates:** Library A (1 maintainer), Project B (2 maintainers, 1-of-2 approval) and Project C (1 maintainer), with dependencies B → A and C → A. It mints 10,000 MockUSDC each to the B and C maintainers.

- **B#1:** WHEN Library A publishes a `CRITICAL_RELEASE`; IF severity is High or above, a claim is made and 1 maintainer approves within 7 days; THEN `RELEASE_BOUNTY` 500 MockUSDC.
- **C#1:** WHEN B#1 executes; THEN `MATCH_CLAIMANT` 250 MockUSDC (no claim, 7-day deadline).
- The seed refuses a second run on the same deployment ("already seeded. Redeploy first").

### Flow 1: seeded (fastest)

```bash
pnpm anvil            # terminal 1
pnpm deploy:local     # terminal 2
pnpm seed
pnpm dev              # adapter + web
```

With the default seed, **B#1 is commitment #1** and **C#1 is #2**.

1. Open `http://localhost:3000/sandbox` and press *Publish simulated critical release*. Alternatively, once the GitHub webhook is set up as in [docs/RUNBOOK.md](docs/RUNBOOK.md) §4, publish a release with a `-critical` tag on the repo in `REPO_A_URL`. B#1 turns amber (Triggered).
2. As the **contributor**, open `/bounties`, paste a PR URL and press *Submit claim*. B#1 turns blue (In review).
3. As the **B maintainer**, open B#1 at `/commitments/1` and press *Approve and release*.

### Flow 2: stage, with B's rule built live

Seed without B#1:

```bash
SEED_CREATE_B1=false pnpm seed
```

```powershell
$env:SEED_CREATE_B1 = "false"; pnpm seed; Remove-Item Env:SEED_CREATE_B1
```

Now C#1 is commitment #1, and it watches commitment **#2**, which doesn't exist yet.

1. As the **B maintainer**, open `/commitments/new`. The defaults are B's rule: Migration bounty, upstream Library A, minimum severity High, 1 approval, 7-day deadline, 500 escrow. Press *Approve*, then *Create commitment*. **It must be the next commitment created on that deployment**, so that it becomes #2.
2. Continue with step 1 of Flow 1. In step 3, B's commitment is at `/commitments/2`.

### Flow 3: scripted offline

After `pnpm deploy:local` and `pnpm seed`, `pnpm scenario` runs the whole story from the command line: it signs the attestation with the attester key, submits it with the relayer key, claims as the contributor and approves as the B maintainer, printing states and balances after each step. If the seed left out B#1, it creates it first.

### Expected results

- B turns amber on trigger, blue after the claim, then green.
- C turns amber, then green (shown 700 ms apart; on-chain it is one transaction).
- Both `CommitmentExecuted` events have the **same transaction hash**.
- The contributor's balance rises by **750 MockUSDC** (500 + 250), and the engine's escrow falls by 750.
- The activity feed shows the adapter stages and both executions.

Check from the command line with `cast`. The addresses are in [shared/addresses/31337.json](shared/addresses/31337.json); the values below are what a fresh Anvil produces. The ids are for the default seed (swap 1 and 2 for Flow 2). In PowerShell, set the variables with `$ENGINE = "0x…"`; the `cast` lines are the same.

```bash
ENGINE=0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9   # commitmentEngine
USDC=0x5FbDB2315678afecb367f032d93F642f64180aa3     # mockUSDC
CONTRIBUTOR=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65

cast call $ENGINE "currentState(uint256)(uint8)" 1          # B#1: 3 = EXECUTED
cast call $ENGINE "currentState(uint256)(uint8)" 2          # C#1: 3 = EXECUTED
cast call $USDC "balanceOf(address)(uint256)" $CONTRIBUTOR  # 750000000 = 750 MockUSDC (6 decimals)
cast call $ENGINE "totalEscrowed()(uint256)"                # 0 (was 750000000 before the approval)
cast logs --from-block 0 --address $ENGINE "CommitmentExecuted(uint256 indexed,address indexed,uint256,uint8)"
                                                            # both logs show the same transactionHash
```

State numbers: 0 `ACTIVE`, 1 `TRIGGERED`, 2 `CLAIMED`, 3 `EXECUTED`, 4 `EXPIRED`, 5 `REFUNDED`.

### Reset between runs

Right after seeding, take a snapshot and note the id it prints:

```bash
cast rpc evm_snapshot
```

To reset, run `cast rpc evm_revert <id>`, take a new snapshot (a revert consumes it), and restart the adapter so its activity buffer is empty. Alternatively, restart Anvil and redeploy.

## Event adapter API reference

The adapter listens on port 8787 ([adapter/src/](adapter/src/)).

### `POST /webhooks/github`

GitHub `release` webhooks. A `release.published` event counts as **critical** when its tag ends in `-critical` (case-insensitive), or its title or body contains `[critical]`. Drafts never count. Webhook events get severity `CRITICAL`; `sourceId = keccak256(GitHub delivery id)` and `evidenceURI` is the release URL.

| Status | When |
|---|---|
| 503 | `GITHUB_WEBHOOK_SECRET` is unset |
| 401 | Invalid `X-Hub-Signature-256` |
| 200 `{pong}` | `ping` event |
| 400 | Missing `X-GitHub-Delivery`, or the body is not JSON |
| 200 `{ignored: …}` | Not a critical `release.published`, a duplicate delivery, or a repo that isn't registered |
| 502 | Registry lookup failed (GitHub can redeliver) |
| 202 `{accepted, projectId, sourceId}` | Accepted. It then signs and submits in the background, with progress on `/events` |

The adapter answers 202 straight away because confirmation can take longer than GitHub's webhook timeout. Delivery de-duplication is in memory and resets on restart; the on-chain `sourceId` check still blocks replays.

### `POST /simulate`

A demo fallback that sends a `CRITICAL_RELEASE` attestation through the same signer, relayer and contracts as a real webhook, with `evidenceURI = simulated://…` and `sourceId = keccak256("simulate:<uuid>")`.

- Header `x-demo-secret`.
- Optional JSON body: `{ "projectId": 1, "version": "v2.0.1-critical", "severity": "HIGH" }`. Severity is `LOW|MEDIUM|HIGH|CRITICAL` or `0..3`. Defaults: the seeded Library A, a dated `-critical` version, severity `CRITICAL`.

| Status | When |
|---|---|
| 503 | `DEMO_SECRET` is unset (on Sepolia it has no default) |
| 401 | Wrong `x-demo-secret` |
| 400 | Body is not JSON, a bad severity or version, or an unknown project |
| 502 | Chain or registry error |
| 200 | Confirmed: `{ ok, projectId, evidenceURI, sourceId, eventId, txHash, blockNumber, triggered }` |

```bash
curl -X POST http://localhost:8787/simulate -H "x-demo-secret: anvil-demo"
curl -X POST http://localhost:8787/simulate -H "x-demo-secret: anvil-demo" \
  -H "content-type: application/json" -d '{"projectId":1,"severity":"HIGH"}'
```

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:8787/simulate -Headers @{ "x-demo-secret" = "anvil-demo" }
Invoke-RestMethod -Method Post -Uri http://localhost:8787/simulate -Headers @{ "x-demo-secret" = "anvil-demo" } -ContentType "application/json" -Body '{"projectId":1,"severity":"HIGH"}'
```

`anvil-demo` is the local Anvil default only. Off Anvil, set a long random `DEMO_SECRET` on both the adapter and the web app. The web app never calls `/simulate` from the browser: `/sandbox` goes through the server route `/api/simulate`, which adds the secret.

### `GET /events`

Server-Sent Events, event name `stage`: `received → signed → tx_pending → confirmed`, or `error`. The last 100 events are replayed to each new listener.

```bash
curl -N http://localhost:8787/events
```

### `GET /health`

Live self-checks. HTTP 200 when every check passes, 503 otherwise. Example from a local run:

```json
{
  "ok": true,
  "service": "cascade-adapter",
  "webhook": "disabled (GITHUB_WEBHOOK_SECRET unset)",
  "simulate": "enabled",
  "chain": "anvil",
  "chainId": 31337,
  "eventOracle": "0x9fE4…a6e0",
  "commitmentEngine": "0xCf7E…0Fc9",
  "attester": "0x7099…79C8",
  "relayer": "0x3C44…93BC",
  "checks": { "oracleDeployed": true, "attesterRegistered": true, "eip712DomainMatches": true, "relayerHasGas": true },
  "relayerBalanceEth": "10000"
}
```

## Security and trust assumptions

Cascade is **not audited and not trustless**. [SECURITY.md](SECURITY.md) explains how to report a vulnerability and maps each threat to the code and the test that covers it. In short:

- **Anvil keys are for development only.** The forge scripts, the adapter and `pnpm preflight` refuse Anvil's public keys and addresses on any chain other than 31337.
- **The attester and relayer keys must differ.** The adapter refuses identical keys, and the relayer has no authority of its own.
- **Webhooks are verified** with HMAC-SHA256 (`X-Hub-Signature-256`) against `GITHUB_WEBHOOK_SECRET`.
- **The attester set is a trust assumption.** The `EventOracle` owner (the deployer account) controls who the attesters are and the signature threshold.
- **A forged event cannot move money by itself.** It can only trigger bounties; each payout still needs maintainer approval.
- **`CommitmentEngine` has no admin over escrow.** It has no owner, no admin functions and no upgrade path.
- **Maintainer approval is permissioned and M-of-N**, and claimants cannot approve their own claims.
- **Attestations are replay-protected** by `sourceId`, and bound to one chain and contract by the EIP-712 domain.
- **`DEMO_SECRET` stays server-side**, behind the `/api/simulate` proxy.
- **MockUSDC is not money**, and testnet transactions are not real settlement.
- **The adapter, relayer and web app are extra operational components** that must be kept running and secured.

## Known limitations

- The demo runs a 1-of-1 attester.
- There is no maintainer rotation: maintainer sets are fixed at registration.
- Approval is a human's on-chain action; the contract does not check whether the PR was merged.
- Webhook de-duplication is in memory (on-chain replay protection still applies).
- Only `CRITICAL_RELEASE` events are produced by the adapter.
- The builder does not offer a bounty opened by another commitment's execution (the contract supports it).
- The Bounty Estimator's figures are not saved with the commitment.
- Streams (`PAUSE_STREAM` / `RESUME_STREAM`) and `ARM_BOUNTY` are not implemented; `IFundingStream` is a reserved interface.
- There is no Sepolia deployment yet (only `shared/addresses/31337*.json` exists).

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| GitHub delivery shows **401** | Webhook secret mismatch, or the body changed in transit | Same `GITHUB_WEBHOOK_SECRET` on both sides; content type `application/json`; try a tunnel instead of smee |
| Delivery shows **503** | Adapter has no `GITHUB_WEBHOOK_SECRET` | Set it and restart the adapter |
| Delivery **400** *body is not JSON* | Webhook content type is form-encoded | Set *Content type* to `application/json` |
| Delivery **200** `ignored: not a critical release.published event` | Tag lacks `-critical` and title and body lack `[critical]`, or it's a draft | Publish a new release with a `-critical` tag |
| Delivery **200** `ignored: duplicate delivery` | *Redeliver* of a delivery that already went through | Publish a new release instead |
| Delivery **200** `ignored: repo not registered` | The release's repo isn't the registered `REPO_A_URL` | Release on the seeded repo, or redeploy and seed with the right URL |
| `/health` returns **503** | A check failed: `oracleDeployed` (wrong RPC or Anvil restarted), `attesterRegistered` (attester key differs from the deployed one), `eip712DomainMatches` (wrong chain or address), `relayerHasGas` | Redeploy and seed; check the keys in `.env`; fund the relayer |
| `/simulate` returns **503** / **401** | `DEMO_SECRET` unset on the adapter / different on the web app | Set the same value on both |
| Seed: *this deployment is already seeded. Redeploy first* | The seed runs once per deployment | `pnpm deploy:local`, then `pnpm seed` (or revert to your snapshot) |
| Preflight: *another commitment took id N* | Someone created a commitment before B's live one (Flow 2) | Redeploy and seed |
| `EADDRINUSE`, or a port already in use (8545, 3000, 8787) | Anvil, the web app or the adapter is already running | Reuse it, or stop it. Find the process with `netstat -ano \| findstr :3000` (Windows) or `lsof -i :3000` |
| PowerShell: *The token '&&' is not a valid statement separator*, or `VAR=value` not recognised | Windows PowerShell 5.1 syntax | Use `;` between commands, and `$env:VAR = "value"` |
| `forge: command not found` in Git Bash | Foundry isn't on Git Bash's `PATH` | `export PATH="$HOME/.foundry/bin:$PATH"` |
| Wallet shows old balances, or transactions fail after restarting Anvil | The wallet or page still holds the previous chain's state | Reload the page and reconnect the Anvil test account. In MetaMask, clear the activity tab data for the local network. |
| UI: *Cannot read the chain … Cannot decode zero data* | `NEXT_PUBLIC_CHAIN` doesn't match the RPC | Fix `web/.env.local` and restart the web app |
| Pages render but nothing is clickable; `/_next/static/chunks/main-app.js` returns 404 | A production build (`pnpm build`) ran while `pnpm dev` was running; they share `web/.next` | Stop `pnpm dev` and start it again |

More rows, including Sepolia-specific ones, are in [docs/RUNBOOK.md](docs/RUNBOOK.md) §10.

## Future scope

From the design doc's roadmap (§17) and the planned "P1" actions:

- OSV.dev and GitHub Security Advisories as event sources
- Chainlink Functions or staked attesters instead of a single attester
- Streaming funding with programmable pauses (`PAUSE_STREAM` / `RESUME_STREAM`)
- `ARM_BOUNTY`
- Approval when the PR merges (design decision D6 chose explicit on-chain approval for the MVP)
- A dispute window
- Safe multisig maintainer sets
- Maintainer rotation

## License and acknowledgements

Released under the [MIT License](LICENSE), matching the `SPDX-License-Identifier: MIT` headers in the Solidity sources.

Built with [OpenZeppelin Contracts](https://github.com/OpenZeppelin/openzeppelin-contracts), [Foundry](https://github.com/foundry-rs/foundry), [viem](https://viem.sh), [wagmi](https://wagmi.sh), [RainbowKit](https://rainbowkit.com), [Next.js](https://nextjs.org), [Hono](https://hono.dev) and [React Flow](https://reactflow.dev).

[OSRM](https://github.com/Project-OSRM/osrm-backend) appears only as the illustrative upstream project in the scenario above.

Further reading: [docs/PS-BLK-01-MVP-Design.md](docs/PS-BLK-01-MVP-Design.md) (design), [docs/RUNBOOK.md](docs/RUNBOOK.md) (Sepolia, GitHub webhook, stage run), [docs/BUILD_PROMPT.md](docs/BUILD_PROMPT.md) (build plan) and [docs/Cascade-PS-BLK-01.pptx](docs/Cascade-PS-BLK-01.pptx) (deck).
