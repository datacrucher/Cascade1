# Security policy

Cascade is a hackathon MVP. **It has not been audited.** Don't deploy it to mainnet or use it to hold real funds. The only token it uses is `MockUSDC`, which anyone can mint.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub: on the repository page, open **Security → Report a vulnerability**. Don't open a public issue for anything that could put escrowed funds or signing keys at risk.

Include:

- the affected component (contract, adapter or web app) and the commit hash,
- the steps to reproduce, ideally as a failing Foundry or vitest test,
- the impact you expect: which funds or which trust assumption are affected.

We'll acknowledge the report, confirm or dispute it, and credit you in the fix unless you'd rather not be named.

## Scope

| In scope | Out of scope |
|---|---|
| `contracts/src/` (`ProjectRegistry`, `EventOracle`, `CommitmentEngine`, `CascadeTypes`) | `MockUSDC`'s open mint (intentional, demo only) |
| `adapter/src/`: webhook verification, attestation signing, relaying | Anvil's public dev keys in `.env.example` (local chain 31337 only, and refused elsewhere) |
| `web/src/app/api/`: the server routes that proxy `/simulate` and read PR status | Third-party dependencies (report those upstream) |

## Threat model

Every mitigation below is enforced in code. The right-hand column names the test that proves it.

| Threat | Mitigation | Evidence (tests) |
|---|---|---|
| A forged or tampered GitHub event triggers bounties | The adapter verifies the webhook's HMAC-SHA256 signature (`X-Hub-Signature-256`). `EventOracle` accepts only EIP-712 signatures from registered attesters, M-of-N | `adapter/test/webhook.test.ts` (bad, missing and tampered signatures); `test_attest_badSigner_reverts`, `test_attest_tamperedPayload_reverts`, `test_attest_malformedSignature_reverts` |
| A valid attestation is replayed | Each `sourceId` (the keccak-256 hash of the GitHub delivery id) is accepted once. The EIP-712 domain binds signatures to one chain id and one oracle address | `test_attest_replayedSourceId_reverts`; `adapter/test/signer.test.ts` ("domain is bound to chain and oracle address") |
| One attester signs twice to reach the threshold | Duplicate signers are counted once | `test_attest_duplicateSigner_doesNotCountTwice`, `test_attest_belowThreshold_reverts`, `test_attest_twoOfThree_succeeds` |
| Anyone but the oracle triggers commitments | `CommitmentEngine.onEvent` is callable only by the oracle, and the oracle's engine address can be set only once | `test_onEvent_onlyOracle`, `test_setEngine_onlyOnce_onlyOwner` |
| A bounty is paid without maintainer consent | Payouts need M-of-N approvals from the owner project's maintainers. Claimants can't approve their own claims, and no maintainer can approve twice | `test_approve_revertsForNonMaintainer`, `test_approve_claimantCannotApproveOwnClaim`, `test_approve_sameMaintainerCannotApproveTwice` |
| A cascade loops forever or runs out of gas | Depth is capped at `MAX_DEPTH` = 3. Only `ACTIVE` commitments react, so cycles stop. Each trigger allows at most `MAX_SUBSCRIBERS` = 10 subscribers | `test_cycle_AB_commitmentsSubscribedToEachOther_terminates`, `test_cycle_AB_projectsPingPong_terminatesAtMaxDepth`, `test_depthLimit_respected`, `test_create_revertsPastMaxSubscribers` |
| Escrow is created, lost or double-spent | Checks-effects-interactions, `nonReentrant` on every state-changing entry point, `SafeERC20`, and a `totalEscrowed` ledger | `invariant_escrowConserved`, `invariant_noValueCreatedOrLost`, `testFuzz_escrowConserved` |
| Funds are stuck forever | After the deadline, the funder can refund any commitment that hasn't executed, and only the funder can | `test_refund_afterDeadline_fromActive`, `test_refund_afterDeadline_fromTriggeredAndClaimed`, `test_refund_onlyFunder`, `test_refund_double_reverts` |
| A late event triggers an expired commitment | Commitments past their deadline are skipped during dispatch and can't be claimed or approved | `test_expiredActive_notTriggeredByLateEvent`, `test_afterDeadline_noTriggerClaimOrApprove` |
| Public dev keys reach a real network | The forge scripts, the adapter and `pnpm preflight` refuse Anvil's public keys and addresses on any chain other than 31337 | `ScriptGuard.t.sol` (`test_offAnvil_rejectsDevKey`, `test_offAnvil_rejectsDevAddress`, …); `adapter/test/config.test.ts` |
| The attester key also controls submission | The attester (signs) and the relayer (pays gas) must be different keys. The relayer has no authority of its own | `adapter/test/config.test.ts` ("refuses the same key for attester and relayer") |
| The demo secret leaks to the browser | The web app's server route `/api/simulate` proxies the call, so `DEMO_SECRET` never reaches the client. The adapter compares it in constant time | `adapter/test/simulate.test.ts` |

## Trust assumptions (not mitigated, stated plainly)

- **The attester set.** The `EventOracle` owner (the deployer) chooses the attesters and the threshold. The demo runs a single attester (1-of-1). Even so, a malicious attester can only *trigger* bounties: every payout still needs maintainer approvals.
- **Maintainers.** Maintainer sets are fixed when a project registers, and can't be rotated. Approval is a human decision; the contract doesn't check that the PR was merged.
- **Operational components.** The adapter, relayer and web app must be kept running and secured. Webhook de-duplication is in memory; on-chain replay protection still applies.
- **No admin over escrow.** `CommitmentEngine` has no owner, no admin functions and no upgrade path, so nobody, including the deployers, can move escrowed funds except through the rules above.

## Static analysis and checks

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs on every push to `main` and on every pull request. It runs `forge fmt --check`, `forge lint`, `forge build --sizes`, the full Foundry suite (unit, fuzz and invariant tests), coverage, the TypeScript type checks, the vitest suites, ESLint, the production web build, and an end-to-end run on Anvil (deploy, seed, then the official scenario).

## Known dependency advisories

`pnpm audit --prod` still reports two high-severity advisories in transitive dependencies (`zod` and `decode-uri-component`). They are not overridden here, because forcing newer major or minor lines risks breaking the wallet libraries that depend on them. CI prints the audit on every run.
