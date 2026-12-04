# Cascade runbook: Sepolia, GitHub and the live demo

For the team running the demo. It covers keys and faucets, deploying to Sepolia, the GitHub repos and webhook, running the adapter and web (local or hosted), the stage run, the reset, and the fallbacks.

Golden rule: **`pnpm preflight` must report no ❌ before you deploy and again before you go on stage.**

```
library-a release ──webhook──▶ adapter ──EIP-712 attestation──▶ EventOracle ──▶ CommitmentEngine
   (GitHub)          (smee or     (attester key signs,              (Sepolia)        B#1 → C#1 cascade
                      public URL)   relayer key pays gas)                                  ▲
web (Next.js) ◀──────────── reads chain + adapter stage stream ───────────────────────────┘
```

---

## 1. Keys and wallets

Never use Anvil's keys on Sepolia: they are public, so funded ones get swept within seconds. The scripts, the adapter and `pnpm preflight` all refuse them off chain 31337.

Generate one fresh key per role:

```bash
cast wallet new --number 8     # 8 address + private key pairs
```

| Role | `.env` variable | Needs | Who holds it on stage |
|---|---|---|---|
| Deployer / contract owner | `DEPLOYER_PRIVATE_KEY` | ≈ 0.15 ETH (see preflight) | operator laptop only |
| Attester (only signs) | `ATTESTER_PRIVATE_KEY` | no ETH | adapter host only |
| Relayer (only pays gas) | `RELAYER_PRIVATE_KEY` | topped up by seed | adapter host only |
| Library A maintainer | `A_MAINTAINER_PRIVATE_KEY` | topped up by seed | none needed |
| Project B maintainer | `B_MAINTAINER_PRIVATE_KEY` | topped up by seed + 10,000 MockUSDC | browser profile 1 (MetaMask) |
| Project B maintainer #2 | `B_MAINTAINER_2` (address only) | – | anyone (backup approver) |
| Project C maintainer | `C_MAINTAINER_PRIVATE_KEY` | topped up by seed + 10,000 MockUSDC | browser profile 3 (MetaMask) |
| Contributor | `CONTRIBUTOR_PRIVATE_KEY` | topped up by seed | browser profile 2 (MetaMask) |

Attester and relayer **must** differ. B maintainer, C maintainer and contributor **must** be three different wallets. Preflight checks both.

**Browsers.** Create three Chrome profiles: B maintainer, Contributor, C maintainer. Install MetaMask in each, enable *Show test networks*, select **Sepolia**, and import that role's key. On Sepolia the web app offers browser wallets only, not the Anvil demo accounts.

## 1b. Or: sign deploy and seed with MetaMask (`SIGNER=browser`)

With `SIGNER=browser`, no deployer or maintainer private key is stored on disk. Each deploy or seed run starts a local page at `http://localhost:9545`. You connect MetaMask there and approve every transaction. The adapter still needs `ATTESTER_PRIVATE_KEY` and `RELAYER_PRIVATE_KEY`, because it signs webhook attestations unattended, with nobody there to click approve.

1. **Accounts.** In MetaMask (*Show test networks* on, **Sepolia** selected), create or pick these accounts. Put each address in `.env`:

   | Role | `.env` variable | May reuse |
   |---|---|---|
   | Deployer / contract owner | `DEPLOYER_ADDRESS` | – |
   | Library A maintainer | `A_MAINTAINER_ADDRESS` | the deployer |
   | Project B maintainer | `B_MAINTAINER_ADDRESS` | – |
   | Project B maintainer #2 | `B_MAINTAINER_2` | the deployer |
   | Project C maintainer | `C_MAINTAINER_ADDRESS` | – |
   | Contributor | `CONTRIBUTOR_ADDRESS` | – |

   B maintainer, C maintainer and contributor must still be three different accounts. For the attester and relayer, run `cast wallet new --number 2` and put the two keys in `ATTESTER_PRIVATE_KEY` and `RELAYER_PRIVATE_KEY`.
2. **`.env`.** Set `SIGNER=browser` and add the addresses. **Delete** the `DEPLOYER_`, `A_MAINTAINER_`, `B_MAINTAINER_`, `C_MAINTAINER_` and `CONTRIBUTOR_PRIVATE_KEY` lines. If a role has both an address and a key, they must match, and Anvil's public keys are refused off chain 31337. Fund only the deployer (§2).
3. **Deploy and seed** (§3). Switch the MetaMask account between runs; each run prints the account it needs:

   ```bash
   pnpm preflight        # ✅ signer: MetaMask signs deploy + seed
   pnpm deploy:sepolia   # account: deployer      (4 contracts + setEngine)
   pnpm seed:projects    # account: deployer      (3 projects, 2 MockUSDC mints, gas top-ups)
   pnpm seed:b           # account: B maintainer  (A → B dependency, approve, B#1)
   pnpm seed:c           # account: C maintainer  (A → C dependency, approve, C#1); writes 11155111.seed.json
   pnpm preflight        # all ✅
   ```

- Keep the terminal and the `localhost:9545` tab open until the run ends. `--slow` sends one transaction at a time, so approve each MetaMask prompt as it appears.
- **Wrong account or rejected prompt?** Nothing is lost. Switch accounts and run the same step again: each step reads from the chain what earlier steps did. `seed:c` refuses to run before `seed:b` (with `SEED_CREATE_B1=true`), and `seed:projects` refuses a deployment that is already seeded.
- Port 9545 is busy? Set `BROWSER_WALLET_PORT` in `.env`.
- **Rehearse without MetaMask:** on Anvil, `SIGNER=unlocked` runs the same steps, signed by Anvil's unlocked dev accounts. In `.env` set `CHAIN=anvil` and `SIGNER=unlocked`, then run `pnpm deploy:local`, `pnpm seed:projects`, `pnpm seed:b` and `pnpm seed:c`.
- On stage nothing changes: the B maintainer, contributor and C maintainer act in the web app from MetaMask (§1 *Browsers*). If all three accounts live in one MetaMask, a single browser profile works too: switch accounts between beats.

## 2. Faucets

Each faucet drips about 0.05–0.1 Sepolia ETH a day, so collect a day ahead. Fund only the deployer: the seed tops up everyone else (`SEED_ETH_TOPUP_WEI`, default 0.02 ETH each).

| Faucet | Requirement |
|---|---|
| Google Cloud Web3 faucet: cloud.google.com/application/web3/faucet/ethereum/sepolia | Google account |
| Alchemy: alchemy.com/faucets/ethereum-sepolia | Alchemy account, small mainnet balance |
| Chainlink: faucets.chain.link/sepolia | wallet with mainnet activity |
| QuickNode: faucet.quicknode.com/ethereum/sepolia | ≥ 0.001 ETH on mainnet |
| PoW faucet: sepolia-faucet.pk910.de | none (mines in the browser) |

Limits change often, so check each page. Test USDC needs no faucet: MockUSDC is open-mint, and the seed mints 10,000 to each maintainer. The web `/sandbox` page has a mint button for top-ups.

## 3. Deploy to Sepolia

```bash
cp .env.example .env
# CHAIN=sepolia, SEPOLIA_RPC_URL, ETHERSCAN_API_KEY, every key from §1 (or SIGNER=browser + the addresses from §1b),
# REPO_A/B/C_URL (§4), GITHUB_WEBHOOK_SECRET and DEMO_SECRET (openssl rand -hex 24)
pnpm install && pnpm build:contracts
pnpm preflight              # before deploy: keys, RPC, Etherscan key, deployer gas budget
pnpm deploy:sepolia         # ≈ 2 min + Etherscan verification; writes shared/addresses/11155111.json
pnpm seed                   # ≈ 4 min (--slow: one receipt at a time); writes 11155111.seed.json
pnpm preflight              # after deploy: contracts, attester, repos, balances: all ✅
```

With `SIGNER=browser`, replace `pnpm seed` with `pnpm seed:projects`, `pnpm seed:b` and `pnpm seed:c`, switching MetaMask accounts between them (§1b).

- **Seed mode:** `SEED_CREATE_B1=true` arms B#1 in the seed (simplest; the Phase 5 check). `SEED_CREATE_B1=false` leaves B#1 to be built live in `/commitments/new` on stage (the demo script). C#1 then watches the next id, so nobody may create another commitment first.
- **Commit** `shared/addresses/11155111.json` and `11155111.seed.json`. They're public addresses, and a hosted web build needs them.
- **Etherscan down?** Deploy with `VERIFY=false pnpm deploy:sepolia`, then verify later with `pnpm deploy:sepolia --resume` (re-uses the broadcast; sends nothing new).
- Seed refuses to run twice on one deployment. A fresh run means a fresh deploy (§7).

## 4. GitHub repos and webhook

1. Create three **public** repos in your org: `library-a`, `project-b` and `project-c`. Each needs at least one commit, so a README is enough. Open one PR in `project-b` for the contributor to claim with.
2. Set `REPO_A_URL`, `REPO_B_URL` and `REPO_C_URL` to `https://github.com/<org>/<repo>` **before** `pnpm seed`. The registry stores them, and a release only counts if its repo matches `REPO_A_URL`.
3. Webhook on **`library-a`** only, under *Settings → Webhooks → Add webhook*:
   - **Payload URL:** your smee channel (local) or `https://<adapter-host>/webhooks/github` (hosted)
   - **Content type: `application/json`.** The form-encoded type breaks signature checks.
   - **Secret:** `GITHUB_WEBHOOK_SECRET`
   - **Events:** *Let me select individual events* → **Releases** only. Keep *Active* on.
4. **Local delivery with smee.** Create a channel at https://smee.io/new, put it in `.env` as `SMEE_URL`, and run `pnpm webhook:forward` next to the adapter. GitHub's *Recent Deliveries* tab shows each attempt and has a *Redeliver* button.
   - smee re-serializes the JSON body. That matches GitHub's signature for `application/json` payloads, and it was rehearsed end to end.
   - If deliveries fail with **401**, skip smee and expose the adapter directly, with a raw tunnel (`cloudflared tunnel --url http://localhost:8787`) or the hosted adapter.

**What counts as critical.** A *published* release whose tag ends in `-critical` (for example `v2.0.0-critical`), or whose title or body contains `[critical]`. The adapter answers **202** when it accepts a delivery, and the feed then shows its progress. Anything else gets **200** with an `ignored: …` reason, which you can read under *Recent Deliveries → Response*.

## 5. Run the adapter and the web

### Local (one laptop)

```bash
# web/.env.local: NEXT_PUBLIC_CHAIN=sepolia, NEXT_PUBLIC_SEPOLIA_RPC_URL, NEXT_PUBLIC_ADAPTER_URL=http://localhost:8787,
#                 DEMO_SECRET (= root .env value)
pnpm dev                 # adapter :8787 + web :3000
pnpm webhook:forward     # second terminal: smee → adapter
```

### Hosted (recommended for stage: no laptop sleep, no smee)

**Adapter** on any always-on Node host (Render, Railway, Fly). It holds the attester and relayer keys.
- Build: `pnpm install --frozen-lockfile`. Start: `pnpm --filter adapter start`. Health check: `/health`.
- Env: `CHAIN=sepolia`, `SEPOLIA_RPC_URL`, `ATTESTER_PRIVATE_KEY`, `RELAYER_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, `DEMO_SECRET`, and `CORS_ORIGINS=https://<your-web-host>`. `PORT` is honoured.
- It needs no deployer or maintainer keys. Point the GitHub webhook at `https://<adapter-host>/webhooks/github`.

**Web** on Vercel, with *Root Directory* `web` (the pnpm workspace is detected from the repo root).
- Public env: `NEXT_PUBLIC_CHAIN=sepolia`, `NEXT_PUBLIC_SEPOLIA_RPC_URL`, `NEXT_PUBLIC_ADAPTER_URL=https://<adapter-host>`, and optionally `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`.
- Server env: `ADAPTER_URL`, `DEMO_SECRET`, and optionally `GITHUB_TOKEN`, which raises the PR-status rate limit from 60/h.
- `NEXT_PUBLIC_SEPOLIA_RPC_URL` ships to every browser. Use a **separate** Alchemy app restricted to your web domain, not the deployer's RPC key.
- Addresses are compiled in from `shared/addresses/`, so **redeploy the web after every Sepolia redeploy** (§7).

Check: `PREFLIGHT_ADAPTER_URL=https://<adapter-host> pnpm preflight` → adapter ✅ healthy, webhook enabled.

## 6. The stage run (3 minutes, design doc §14)

| Beat | Who | Action | What the room sees |
|---|---|---|---|
| Graph | presenter | `/` on the projector | Library A → Project B, Project C; C#1 armed |
| Commitment | B maintainer | `/commitments/new`, keep the defaults (A critical ≥ High, 1 approval, 500 USDC) → *Approve* → *Create* | B#1 chip appears on Project B (skip if seeded with B#1) |
| Trigger | teammate | Publish a release on `library-a` with tag **`v<next>-critical`** (GitHub UI, or `gh release create v2.0.1-critical -R <org>/library-a --title "v2.0.1 [critical]" --notes "Security fix"`) | Feed: *GitHub release event received → attestation signed → attest() pending*. B turns **amber** ≈ 12–25 s later |
| Fix | contributor | `/bounties` → paste the project-b PR URL → *Submit claim* | B shows In review (contract state CLAIMED); the PR badge shows its live GitHub status |
| Cascade | B maintainer | B#1 page → *Approve & release escrow* | One tx: B green → C amber → C green; contributor 750 USDC; open the tx on Etherscan |

Every tx shows *Signing → Pending (Etherscan link) → Confirmed*. On Sepolia "Pending" takes one or two blocks (12–24 s), so talk through it.

Use a **new tag every run**. GitHub won't publish the same tag twice, and the oracle rejects a replayed delivery.

## 7. Reset for the next run

**Sepolia:** a fresh run is a fresh deployment (seed refuses to reseed).

```bash
pnpm deploy:sepolia && pnpm seed && pnpm preflight
# SIGNER=browser: pnpm deploy:sepolia, then seed:projects, seed:b, seed:c (§1b), then pnpm preflight
# restart (or redeploy) the adapter; commit + push shared/addresses/11155111*.json and redeploy the web
```

Budget about 10 minutes, including the web redeploy, and do the final reset at least 30 minutes before stage. The deployer pays the top-ups again, so check *deployer gas* in preflight.

**Anvil:** after `pnpm deploy:local && SEED_CREATE_B1=false pnpm seed`, run `cast rpc evm_snapshot`. To reset, run `cast rpc evm_revert <id>`, then `evm_snapshot` again (a revert consumes the snapshot), and restart the adapter. That takes seconds (README, *Web app*).

## 8. Fallbacks, in order

1. **Simulate** (release or webhook not arriving within ≈ 30 s): on `/sandbox`, press *Publish simulated critical release*. Same EIP-712 signer, relayer and contracts; the evidence is labelled `simulated://…` on-chain. It needs `DEMO_SECRET` on both adapter and web.
2. **Local Anvil** (Sepolia or RPC trouble): keep a laptop running `pnpm anvil` + `pnpm deploy:local && SEED_CREATE_B1=false pnpm seed` + `pnpm dev` with `web/.env.local` set to `NEXT_PUBLIC_CHAIN=anvil`. Switch the projector to `http://localhost:3000`. Roles are one click under Test accounts on `/sandbox`, with no MetaMask.
3. **Recorded video** of a full run, kept on the presenting laptop's desktop (not streamed).

## 9. Checklists

**T-1 day:** faucet ETH collected · repos, PR and webhook created · `pnpm deploy:sepolia && pnpm seed` (or the §1b steps) · hosted adapter and web deployed · one full rehearsal with a real release · video recorded.

**T-30 min:** reset (§7) · `pnpm preflight` with no ❌ · the three browser profiles on Sepolia with the right accounts · GitHub *Recent Deliveries* shows the last delivery green · Anvil backup laptop up.

**T-5 min:** `/` open on the projector · `/sandbox` → Event adapter **Healthy** · release form pre-filled in `library-a` (tag `v<next>-critical`).

## 10. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Delivery shows **401** in GitHub | secret mismatch, or the body changed in transit | same `GITHUB_WEBHOOK_SECRET` both sides; content type `application/json`; try a tunnel instead of smee |
| Delivery shows **503** | adapter has no `GITHUB_WEBHOOK_SECRET` | set it, restart the adapter |
| Delivery **400** *body is not JSON* | webhook content type is form-encoded | set *Content type* to `application/json` |
| Delivery **200**, response `ignored: repo not registered` | release repo ≠ registered `REPO_A_URL` | release on the repo you seeded with, or redeploy and seed with the right URL |
| Delivery **200**, response `ignored: not a critical release.published event` | tag lacks `-critical` and title/body lack `[critical]`, or the release is a draft | publish a new release with a `-critical` tag |
| Delivery **200**, response `ignored: duplicate delivery` | *Redeliver* of a delivery that already went through | publish a new release instead |
| Feed stuck at *attest() pending* | relayer out of gas, or Sepolia congested | preflight → relayer gas; send it ETH; wait one or two blocks |
| `/sandbox` adapter **Offline** | adapter down, or CORS | start it; add the web origin to `CORS_ORIGINS` |
| UI: *Cannot read the chain … Cannot decode zero data* | `NEXT_PUBLIC_CHAIN` doesn't match the RPC (for example sepolia against Anvil) | fix `web/.env.local` or the host env, restart or redeploy the web |
| Preflight: *points at empty addresses* | chain reset or wrong RPC | redeploy and seed |
| Preflight: *another commitment took id N* | someone created a commitment before live B#1 | redeploy and seed |
| Simulate returns **503** / **401** | `DEMO_SECRET` unset on adapter / different on web | set the same value on both |
| Wallet tx fails *insufficient funds* | maintainer out of Sepolia ETH | send ETH from the deployer, or rerun the faucet |
| `SIGNER=browser`: the run waits and nothing happens in MetaMask | the `localhost:9545` page isn't open or connected | open `http://localhost:9545`, connect, keep the tab open; port busy → `BROWSER_WALLET_PORT` |
| `SIGNER=browser`: forge has no wallet for the address, or *the signer is not a Project B/C maintainer* | MetaMask is on a different account from the one the run printed | switch MetaMask to that account and run the same step again |
| *wallet signs as one account per run* | `pnpm seed` with `SIGNER=browser` | run `pnpm seed:projects`, `seed:b`, `seed:c` |
| *X_ADDRESS is not the address of X_PRIVATE_KEY* | an old key line left next to the new MetaMask address | delete the `*_PRIVATE_KEY` line (browser mode) or fix the address |
