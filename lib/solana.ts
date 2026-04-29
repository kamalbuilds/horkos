import { Connection } from "@solana/web3.js";

const RPC = process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";

export function getConnection(): Connection {
  return new Connection(RPC, "confirmed");
}
