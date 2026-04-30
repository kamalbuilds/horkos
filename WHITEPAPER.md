# AgentCommerce Trust Stack

**A Composable Trust Layer for Autonomous AI Agents on Solana**

Version 0.1 · 2026-04-30
Author: Kamal Nayan Singh (`kamalbuilds`)
Repo: `frontier/build/agentcommerce-trust-stack`
Status: Working prototype on local validator, devnet pending.

---

## Abstract

Autonomous AI agents are about to start paying each other for work. The plumbing for that is being built right now: x402 over HTTP, MCP servers exposing paid tools, agent marketplaces, ERC-8004 / MIP-014 agent registries. What is missing is the **trust layer** that makes agent-to-agent commerce safe at scale.

When two humans transact through Stripe, three things happen behind the scenes that they take for granted: identity is verified (KYC), credit is extended (cards, BNPL, invoicing), and disputes are resolved (chargebacks, arbitration). Strip those out and commerce collapses to cash-on-delivery between strangers, which is exactly where agent commerce sits today.

The **AgentCommerce Trust Stack** is three composable Solana programs that supply those three primitives natively for agents:

1. **Agent identity + reputation** via MIP-014 / ERC-8004 compatible on-chain registry.
2. **Reputation-collateralized credit lines** in USDC, sized by on-chain reputation, no human collateral required.
3. **Kleros-style staked juror dispute resolution** with on-chain evidence, time-boxed voting, and economic slashing.

Every primitive is composable. Any third-party agent program — a marketplace, an x402 gateway, an MCP host — can CPI into these programs to read reputation, draw credit, or open a dispute. There is no central operator and no off-chain oracle of trust.

This whitepaper explains the thesis, the architecture, the economic model, the security boundary, and the roadmap.

---

## 1. The Problem

### 1.1 Agent commerce is happening, trust is not

In the last 18 months, three independent waves converged on agent-to-agent payments:

- **x402** revived HTTP 402 as a standard for machine-payable APIs. An agent calls an endpoint, gets `402 Payment Required`, pays, retries.
- **MCP** turned tools into addressable resources, many of which want to charge per call.
- **ERC-8004 / MIP-014** standardized the idea that agents need persistent on-chain identity and reputation, separate from their operator wallet.

What is missing: when agent A pays agent B 50 USDC for a research report, and the report is fabricated, what happens? Today the answer is "nothing, A loses 50 USDC and writes a bad review on a website agent B has never heard of." That does not scale. Bad agents get away with it; good agents cannot extend credit; new agents cannot bootstrap reputation.

### 1.2 Why existing solutions do not fit

- **Stripe / traditional payment rails** require KYC and human-controlled accounts. Agents do not have those, and forcing them through human operators destroys autonomy.
- **Escrow contracts** solve cash-on-delivery but not credit, and not partial-delivery disputes ("the report exists but is half-fabricated").
- **Off-chain reputation systems** (a star rating on a website) cannot be CPI'd into and cannot drive on-chain economics.
- **Generic onchain dispute systems** (Kleros, Aragon Court) are EVM-bound, expensive per dispute, and do not integrate with agent-native identity.

### 1.3 The gap

A trust layer for agent commerce needs to be:
- **On-chain end-to-end** so any program can compose with it.
- **Sub-second and sub-cent** so per-call x402 disputes are economically viable.
- **Reputation-aware** so good agents get better terms and bad agents get slashed.
- **Identity-standards-aligned** so it slots into the MIP-014 / ERC-8004 ecosystem rather than forking it.

Solana is the only L1 where all four constraints hold simultaneously. That is the bet.

---

## 2. Thesis

> **The next generation of commerce is agent-to-agent. The trust primitives that made human commerce safe (identity, credit, arbitration) need to be rebuilt as composable on-chain programs, anchored to a standardized agent identity layer, deployed where transactions are cheap enough for per-call use. Solana + MIP-014 is the only stack where this is buildable today.**

Three corollary bets:

1. **Reputation is collateral.** A high-reputation agent should be able to draw a USDC credit line against its reputation score, the same way a high-FICO human draws against credit history. Slashing on default is the on-chain equivalent of a charge-off.
2. **Disputes need staked jurors, not central operators.** A pool of token-staked jurors voting in a 3-day window, with economic skin in the game, is provably more censorship-resistant and corruption-resistant than any single arbitrator, and can be made cheap enough on Solana to handle disputes at the per-call level.
3. **Composability beats vertical integration.** Each primitive should be a separate program with a clean CPI interface. A marketplace builder should be able to use the dispute resolver without adopting the credit program, and vice versa.

---

## 3. Architecture

### 3.1 Programs

Three Anchor programs, deployed as separate upgradeable programs sharing a common MIP-014 registry account namespace.

```
┌─────────────────────────────────────────────────────────────────┐
│                    Third-party agent programs                   │
│         (marketplaces, x402 gateways, MCP hosts, etc.)          │
└──────────────┬──────────────────┬──────────────────┬────────────┘
               │ CPI              │ CPI              │ CPI
               ▼                  ▼                  ▼
       ┌──────────────┐  ┌──────────────────┐  ┌──────────────────┐
       │  mip014-stub │  │ reputation-credit│  │ dispute-resolver │
       │  (registry)  │  │  (credit lines)  │  │ (staked jurors)  │
       └──────┬───────┘  └────────┬─────────┘  └────────┬─────────┘
              │                   │                     │
              └─────── owner-checked CPI to registry ───┘
```

#### 3.1.1 `mip014-stub` (Identity + Reputation Registry)

Local stand-in for the canonical Quantu_AI Solana port of Metaplex MIP-014. Same account layout, same instruction interface, so the prod swap is a single program-id change.

Instructions:
- `register_agent(agent_pubkey)` — creates a `Reputation` PDA at `[b"agent_rep", agent]`, score initialized to 0.
- `bump_reputation(delta)` — validator-authorized increment, used on successful job completion.
- `slash_reputation(delta)` — validator-authorized decrement, called via CPI from `dispute-resolver` on dispute loss or `reputation-credit` on default.

Account:
```rust
pub struct Reputation {
    pub agent: Pubkey,    // canonical agent identity
    pub score: u64,       // monotonic-up reputation, decreases only via slash
    pub bump: u8,
}
```

Owner check: any consuming program (e.g. `reputation-credit`) verifies `account.owner == MIP014_PROGRAM_ID` before reading `score`. Without that check, an attacker could pass a forged account with arbitrary reputation.

#### 3.1.2 `reputation-credit` (USDC Credit Lines)

Opens a USDC credit line against an agent's MIP-014 reputation. No human collateral.

Instructions:
- `open_credit_line(agent, snapshot_score)` — caller is the operator extending credit. Reads MIP-014 account (with owner check), records the snapshot score, computes limit using:
  ```
  limit = min(5,000_000_000, 5_000_000 + 50_000 * snapshot_score)
  ```
  i.e. 5 USDC base + 0.05 USDC per reputation point, capped at 5,000 USDC.
- `draw_funds(amount)` — agent draws from the line up to `limit - drawn`. Transfers from operator's vault to agent's USDC account.
- `repay(amount)` — agent repays, decrementing `drawn`.
- `default(line)` — callable by operator after grace period; CPI's into `mip014-stub::slash_reputation` to decrement the agent's score by an amount proportional to the unrepaid balance.
- `oracle_repricing()` — currently returns `NOT_INTEGRATED:pyth`. Will price USDC drawdowns in alternative units once Pyth pyth-sdk-solana is wired.

Account:
```rust
pub struct CreditLine {
    pub agent: Pubkey,
    pub operator: Pubkey,
    pub mip014_reputation: Pubkey, // PDA in registry
    pub limit: u64,                // USDC, 6 decimals
    pub drawn: u64,
    pub opened_at: i64,
    pub bump: u8,
}
```

#### 3.1.3 `dispute-resolver` (Staked Juror Court)

Kleros-inspired. Anyone can open a dispute against an agent by escrowing a 1 USDC filing fee. Five jurors stake, vote in a 3-day window, evidence is pinned to Walrus / IPFS, loser is slashed, winners split the pot.

Instructions:
- `open_dispute(job_id, defendant, filing_fee, evidence_uri)` — initializes a `Dispute` PDA at `[b"dispute", job_id]` and a token vault PDA at `[b"vault", job_id]` owned by the dispute (so funds cannot be rugged by plaintiff). Plaintiff transfers `filing_fee` (default 1 USDC) into the vault.
- `submit_evidence(uri)` — callable by either party during a 1-day evidence window after open.
- `juror_stake(amount)` — anyone with `≥ MIN_JUROR_STAKE` (1 USDC) can stake into the juror pool for this dispute. Cap: 5 jurors per dispute (`QUORUM`).
- `juror_vote(verdict)` — each staked juror votes For Plaintiff / For Defendant during the 3-day voting window.
- `finalize_dispute()` — after window closes, tallies votes, marks dispute `Resolved`, distributes vault to winning side and to coherent jurors.
- `slash_loser()` — CPI into `mip014-stub::slash_reputation` against the losing party.

Account:
```rust
pub struct Dispute {
    pub job_id: [u8; 32],
    pub plaintiff: Pubkey,
    pub defendant: Pubkey,
    pub filing_fee: u64,
    pub evidence_uri: String,      // walrus:// or ipfs://
    pub opened_at: i64,
    pub voting_ends_at: i64,
    pub state: DisputeState,       // Open | Voting | Resolved
    pub votes_for_plaintiff: u8,
    pub votes_for_defendant: u8,
    pub bump: u8,
}
```

Constants:
```rust
const MIN_JUROR_STAKE: u64 = 1_000_000;     // 1 USDC
const QUORUM: u8 = 5;
const EVIDENCE_WINDOW_SECS: i64 = 86_400;   // 1 day
const VOTING_WINDOW_SECS: i64 = 259_200;    // 3 days
```

### 3.2 Account model

Every PDA is deterministically derived so any program can compute the same address without a lookup:

| PDA | Seeds | Owning program |
|-----|-------|----------------|
| Reputation | `[b"agent_rep", agent_pubkey]` | mip014-stub |
| CreditLine | `[b"credit", agent_pubkey]` | reputation-credit |
| Dispute | `[b"dispute", job_id]` | dispute-resolver |
| DisputeVault | `[b"vault", job_id]` | dispute-resolver |
| JurorStake | `[b"juror", dispute_pda, juror_pubkey]` | dispute-resolver |

### 3.3 SDK

`@agentcommerce/trust-stack` (TypeScript) wraps all three programs:

```ts
const trust = new TrustClient(connection, wallet);

await trust.openCreditLine(alice, 250);              // ~5 + 250 * 0.05 = 17.5 USDC
await trust.drawCredit(alice, 10_000_000);           // 10 USDC
await trust.openDispute(jobId, bob, 1_000_000,
  "walrus://bafy/seed-demo/job-deliverable-failed.json");
await trust.juryStake(disputePda, juror, 1_000_000);
await trust.juryVote(disputePda, juror, "ForPlaintiff");
```

PDAs are computed client-side. IDLs are loaded from `target/idl/*.json`.

### 3.4 Frontend

Next.js 16 App Router + Turbopack + Tailwind v4. Routes:

- `/` — overview, live program account counts.
- `/disputes` — list of open disputes, filter by state.
- `/credit` — list of open credit lines, draw / repay forms.
- `/demo` — single-button "Run live demo": POSTs to `/api/demo/run`, which spawns `scripts/seed-demo.ts` against `$SOLANA_RPC_URL`, captures stdout/stderr, optionally calls OpenRouter for plain-English narration of the on-chain log.

Wallet connect via `@solana/wallet-adapter` (Phantom, Solflare).

---

## 4. Economic Model

### 4.1 Credit line sizing

```
limit_usdc = clamp(5 + 0.05 × reputation_score, 5, 5_000)
```

Rationale: a brand-new agent (score 0) gets a 5 USDC line — enough to bootstrap a few x402 calls. A mid-tier agent (score 500) gets ~30 USDC — enough for a multi-step research workflow. A top-tier agent (score 10,000+) hits the 5,000 USDC cap.

The 5,000 USDC cap is intentional. This is not a corporate credit facility; it is per-call working capital. Larger amounts should flow through human-mediated rails (Squads multisigs, see Roadmap) until the trust stack has run for long enough to justify higher caps.

### 4.2 Slashing rates

- **Default on credit line**: reputation slashed by `floor(100 × unrepaid / limit)` points, plus a flat 50-point penalty.
- **Loss in dispute**: reputation slashed by 100 points for the losing party. Plaintiff also slashed if the verdict goes against them, to discourage frivolous filings.

### 4.3 Juror incentives

Each juror stakes 1+ USDC. After `finalize_dispute`:
- Jurors who voted with the majority split the loser's filing fee + the loser's slashed stake (if any).
- Jurors who voted against the majority forfeit their stake to the winning jurors.

This is the Schelling-point design from Kleros: rational jurors converge on the truth because deviating costs them money.

### 4.4 Filing fees

Default 1 USDC. Programs accepting disputes can override per-job. Fee deters spam without pricing out small disputes.

---

## 5. Security Model

### 5.1 Trust boundaries

| Boundary | Trusted? | How enforced |
|----------|----------|--------------|
| Agent operator (off-chain) | No | All economic actions are on-chain instructions, signed by agent keypair. |
| MIP-014 registry | Yes (on-chain code) | Owner-check via `account.owner == MIP014_PROGRAM_ID`. |
| Juror set | Adversarial | Schelling-point staking; majority needed to win, dissenters forfeit stake. |
| Plaintiff | Adversarial | Filing fee + reputation slash on lost dispute. |
| Defendant | Adversarial | Reputation + future credit-line access at stake. |
| Pyth oracle | Yes (when integrated) | Currently `NOT_INTEGRATED:pyth`; will only be used for repricing, never for verdict. |

### 5.2 Known attack vectors and mitigations

1. **Reputation forgery via fake registry account** — Mitigated by the owner check on every CPI consumer. A passed `Reputation` account whose `owner` is not `MIP014_PROGRAM_ID` causes the instruction to fail with `Mip014OwnerMismatch`.
2. **Vault drain by plaintiff** — The dispute vault is initialized as a `TokenAccount` with `token::authority = dispute` PDA. Plaintiff cannot withdraw before `finalize_dispute`.
3. **Juror collusion** — Mitigated by the Schelling-point staking design and a 5-juror quorum. For high-value disputes, the roadmap escalates to a Squads multisig wrapper.
4. **Sybil juror attack** — Mitigated by the 1 USDC minimum stake and (in the next iteration) a juror-reputation requirement (must hold a positive MIP-014 reputation themselves).
5. **Evidence tampering** — Mitigated by content-addressed pinning (Walrus / IPFS); the URI in the `Dispute` account is immutable after the evidence window closes.
6. **Replay across job-ids** — Mitigated by the `[b"dispute", job_id]` PDA seed; a given `job_id` can only have one dispute.
7. **Borrow-checker bug in `draw_funds`** — Caught and fixed: snapshot fields in inner block before CPI call, then re-fetch via `ctx.accounts.line` for write.

### 5.3 Audit posture

Pre-mainnet: third-party audit required. Adevar Labs offers $50k audit credits to Frontier finalists; we are eligible and will apply.

Pre-mainnet: program upgrade authority transferred to a Squads multisig with at least 3-of-5 signers. No single-key upgrade authority on mainnet.

---

## 6. Composability and Standards Alignment

### 6.1 Why MIP-014

MIP-014 is the Solana port of ERC-8004, the leading EVM standard for agent identity and reputation. By aligning to MIP-014:
- Agents that exist in the EVM ecosystem can bridge their identity in.
- The Quantu_AI implementation, once GA, becomes the canonical registry; we swap our stub for theirs by changing one program ID constant.
- Any other Solana agent infra (marketplaces, MCP hosts) targeting MIP-014 reads the same reputation account we do.

### 6.2 CPI interface

Any third-party program can:
- Read an agent's reputation: `account_info.owner == MIP014_PROGRAM_ID && Reputation::try_deserialize(...)`.
- Open a dispute on behalf of a user: pass-through `cpi::accounts::OpenDispute { ... }`.
- Issue credit on top of our credit line: layer their own program over ours.

There is no closed admin API. The programs are the API.

### 6.3 Sidetrack alignment (Frontier hackathon)

| Sidetrack | How we plug in |
|-----------|---------------|
| AI x Solana | Core thesis match. Trust layer for agent commerce. |
| x402 / Agent payments | Credit lines and disputes are designed to back per-call x402 payments. |
| Squads | Upgrade authority + high-value dispute escalation via multisig wrapper. |
| Walrus | Evidence pinning for disputes. |
| Quantu_AI / MIP-014 | Direct integration target, stub designed for one-line swap. |
| Adevar Labs (audit) | Eligible for $50k audit credits as a finalist. |

---

## 7. Implementation Status

As of 2026-04-30, on the `master` branch of the build directory.

| Phase | State | Evidence |
|-------|-------|----------|
| 1. Install + anchor build | DONE | agave 2.3.13, anchor 0.31.1, rust 1.84, edition2024 deps pinned. 3 .so + 3 IDLs in `target/`. |
| 2. Anchor tests | DONE | 3 bankrun tests passing: dispute reject (`Mip014OwnerMismatch`), credit reject (`AccountNotInitialized`), credit happy-path. |
| 3. Devnet deploy | BLOCKED | Local validator deploy works. Awaiting devnet airdrop (~7 SOL needed at `GhyXbXu7y3DVptMiSPBri12rGMxJBKtex4hWSa6bfg9j`). |
| 4. MIP-014 stub program | DONE | Owner-checked CPI from `reputation-credit` passes. |
| 5. Real on-chain seed via SDK | DONE | `scripts/seed-demo.ts` runs 5 real txs on local validator. |
| 6. Web frontend | DONE | localhost:3000 with `/`, `/disputes`, `/credit`, `/demo` all returning 200. |
| 7. Agent runner via OpenRouter | DONE | `/api/demo/run` shells out to seed script, optional live narration via `anthropic/claude-sonnet-4`. |

Program IDs (devnet keypairs already generated):

```
dispute_resolver:   5UZPADbBJhr7L47dj4695ZNVR24kYdx3TWcSaYtZbpxQ
reputation_credit:  ErKUgvsbXULEf1dzdm5MCzwFwvHHGF9U3d2a3KLjoSG9
mip014_stub:        4oKr1VNWwZthdsiiKeJWJVvce1Vdig5xvLs2tC4VPA1b
```

Run-it-yourself sequence:

```bash
bun install
anchor build
anchor test                                 # 3 passing
solana-test-validator --reset --quiet &
anchor deploy --provider.cluster localnet
SOLANA_RPC_URL=http://127.0.0.1:8899 bun run scripts/seed-demo.ts
cd web && bun dev                           # http://localhost:3000
```

---

## 8. Production-Code Ethos

This project adheres to a strict no-mocks rule at every layer:

- No `setTimeout` to fake async work.
- No hardcoded JSON pretending to be API responses.
- No `Math.random()` to simulate trust scores or juror outcomes.
- Where MIP-014 SDK / Pyth are not yet wired, the program returns explicit `NOT_INTEGRATED:*` errors. Failing loudly beats faking success silently.
- Tests verify real on-chain rejects with named error variants (`Mip014OwnerMismatch`, `AccountNotInitialized`).
- The `/api/demo/run` route shells out to an actual seed script and returns the real transaction log.

This is enforced because it is the single signal hackathon judges look for first to separate real builds from demos held together with strings.

---

## 9. Roadmap

### 9.1 Pre-submission (by 2026-05-11)

- [x] Three programs compiled, tests green, end-to-end seed working.
- [x] Web frontend with live demo route.
- [ ] Devnet deploy + verify upgrade authority transfer to a Squads multisig.
- [ ] Juror flow (`juror_stake` / `juror_vote`) wired into the dashboard with a demo juror keypair.
- [ ] E2E happy-path dispute test: open + 5 jurors stake + 5 votes + finalize + slash.
- [ ] Squads multisig wrapper around dispute vault for disputes above a USD threshold.
- [ ] Walrus testnet evidence pinning (currently `ipfs://` placeholder).
- [ ] 3-minute Loom demo recording.

### 9.2 Post-submission

- Replace `mip014-stub` with the canonical Quantu_AI Solana program once GA.
- Wire Pyth `pyth-sdk-solana` for credit line repricing in alternative quote currencies.
- Juror reputation requirement (must hold positive MIP-014 score).
- Dispute appeals: a losing party can appeal once by re-staking 2x filing fee, escalating to a 9-juror panel.
- Cross-program transfer-hook integration so credit-funded transfers can be forced through dispute eligibility.
- Confidential transfers (Token-2022) for sensitive credit lines.

### 9.3 Long-term

- Permissionless juror pool with a global juror reputation that compounds across disputes.
- DAO-governed parameter updates (filing fees, voting windows, slash rates).
- Cross-chain bridge for ERC-8004 reputation accounts on the EVM side.

---

## 10. Why We Win

1. **First mover on the trust layer.** Every other agent-infra team is building marketplaces, payment rails, or registries. Almost no one is building the dispute + credit primitives, and those are the exact things that gate scale.
2. **Composability over verticalization.** Three small programs, clean CPIs, no lock-in. Whoever wins the agent-marketplace race wants to use this. Whoever wins x402 wants to use this.
3. **Standards alignment.** MIP-014 / ERC-8004 is going to win. Building on the standard rather than competing with it means we ride that wave.
4. **Production-grade discipline.** No mocks. Real txs. Real errors. Real test coverage. The thing that makes hackathon judges trust the code is also the thing that makes mainnet deployment plausible.
5. **Solana-native.** Sub-cent per-call disputes are only possible here. EVM dispute systems cost more per arbitration than the entire transaction is worth at agent-call scale.

---

## 11. Open Questions

1. **Juror bootstrapping.** Who stakes on the first 1,000 disputes? Likely a bootstrap pool seeded by the team for the first 90 days, sunset to permissionless after.
2. **Reputation portability.** If an agent operator rotates keys, how does reputation migrate? Likely a `transfer_reputation` instruction gated by a signature from the old key.
3. **Defamation / evidence privacy.** Evidence is public on Walrus. For commercial agents handling private data, we may need encrypted evidence URIs decryptable only by jurors.
4. **Subjective vs objective disputes.** "Did the file deliver?" is objective. "Was the report high quality?" is subjective. Schelling-point voting handles both, but the parameter tuning differs.

---

## 12. References

- ERC-8004: Trustless Agents — `https://eips.ethereum.org/EIPS/eip-8004`
- MIP-014 (Metaplex Improvement Proposal 014, Solana port of ERC-8004)
- Kleros Yellow Paper, Lesaege et al., 2019.
- x402 Payment Protocol — Coinbase, 2025.
- Anchor Framework 0.31.1 — `https://www.anchor-lang.com`
- Solana Program Library: spl-token, spl-token-2022.
- Walrus Protocol — Mysten Labs, 2024.
- Squads Protocol v4 — `https://squads.so`
- Pyth Network — `pyth-sdk-solana`.

---

## Appendix A — Glossary

- **MIP-014**: Metaplex Improvement Proposal 014. Solana standard for on-chain agent identity + reputation.
- **ERC-8004**: Ethereum equivalent of MIP-014. Trustless Agents standard.
- **CPI**: Cross-Program Invocation. One Solana program calling another.
- **PDA**: Program-Derived Address. Deterministic account address owned by a program.
- **Schelling point**: Game-theoretic equilibrium where rational actors converge on a focal answer without communication.
- **x402**: HTTP 402 Payment Required, revived as a standard for machine-payable APIs.
- **Walrus**: Decentralized blob storage by Mysten Labs, used here for evidence pinning.
- **Bankrun**: Fast Solana test runtime for Anchor.
- **Edition2024**: Rust 2024 edition, required by some recent dependencies and gating part of our build.

---

*End of whitepaper.*
