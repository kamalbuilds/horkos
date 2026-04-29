# Horkos - AgentCommerce Trust Stack

> The trust layer Stripe-for-agents forgot.

Dispute resolution + reputation-collateralized credit for autonomous agent commerce on Solana.

## What It Does

| Program | Purpose |
|---|---|
| **dispute-resolver** | Kleros-style staked juror network — open disputes, submit evidence, vote, finalize, slash losers |
| **reputation-credit** | Underwrite USDC credit lines against on-chain reputation; oracle-driven default + slashing |

Both programs compose: a default on credit can trigger a dispute; a lost dispute can slash reputation collateral.

## Architecture

```
Agent A ←── x402 payment ──→ Agent B
  │                                │
  └── dispute-resolver ◄──────────┘
         │
  reputation-credit ◄── MIP-014 Registry (CPI)
```

## Quickstart

```bash
bun install
anchor build
anchor test
cd web && bun dev
```

## Programs

### dispute-resolver
- `open_dispute` — complainant opens a dispute against a respondent
- `submit_evidence` — either party pins evidence on-chain
- `juror_stake` — jurors deposit SOL to join the jury pool
- `juror_vote` — each staked juror casts a vote
- `finalize_dispute` — majority vote tallied, winner declared
- `slash_loser` — losing party's bond slashed; dissenting jurors penalized

### reputation-credit
- `open_credit_line` — agent opens a USDC credit line gated by MIP-014 reputation
- `draw_funds` — draw against approved credit
- `repay` — repay drawn amount + interest
- `mark_default_via_oracle` — oracle signals default
- `slash_against_reputation` — collateral slashed proportional to reputation deficit

## SDK

```ts
import { TrustClient } from "@agentcommerce-trust/sdk";

const client = new TrustClient(connection, wallet);
await client.openDispute({ respondent, amountLamports });
await client.openCreditLine({ agent, requestedAmount });
```

## Frontend

Next.js 16 App Router + shadcn/ui + Solana wallet adapter. Routes:
- `/` — landing
- `/disputes` — live dispute explorer
- `/credit` — credit dashboard
- `/demo` — two-agent live demo

## Stack

Anchor 0.30.1 · Solana 2.1.x · @solana/web3.js 1.95+ · Next.js 16 · shadcn/ui · Tailwind v4 · bun · AI SDK v6 + OpenRouter

## License

MIT
