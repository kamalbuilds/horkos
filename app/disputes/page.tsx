"use client";
import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { TrustClient, DISPUTE_RESOLVER_PROGRAM_ID } from "@agentcommerce/trust-sdk";

interface DisputeRow { pubkey: string; status: string; jobId: string }

export default function DisputesPage() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [rows, setRows] = useState<DisputeRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!wallet.publicKey || !wallet.signTransaction || !wallet.signAllTransactions) return;
    const client = new TrustClient({
      connection,
      wallet: {
        publicKey: wallet.publicKey,
        signTransaction: wallet.signTransaction,
        signAllTransactions: wallet.signAllTransactions,
      },
    });
    (async () => {
      try {
        const accounts = await connection.getProgramAccounts(DISPUTE_RESOLVER_PROGRAM_ID);
        const decoded: DisputeRow[] = [];
        for (const a of accounts) {
          try {
            const d = client.dispute.coder.accounts.decode("Dispute", a.account.data);
            decoded.push({
              pubkey: a.pubkey.toBase58(),
              status: Object.keys(d.status)[0] ?? "Unknown",
              jobId: Buffer.from(d.jobId).toString("hex").slice(0, 16) + "…",
            });
          } catch { /* not a Dispute account */ }
        }
        setRows(decoded);
      } catch (e) {
        setError(String(e));
      }
    })();
  }, [connection, wallet.publicKey, wallet.signTransaction, wallet.signAllTransactions]);

  return (
    <main className="max-w-5xl mx-auto p-8">
      <h1 className="text-3xl font-bold mb-6">Disputes</h1>
      {error && <div className="text-red-400 mb-4">{error}</div>}
      <table className="w-full text-sm">
        <thead className="text-zinc-500 text-left">
          <tr><th className="py-2">Job ID</th><th>Status</th><th>Account</th></tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.pubkey} className="border-t border-zinc-800">
              <td className="py-2 font-mono">{r.jobId}</td>
              <td>{r.status}</td>
              <td className="font-mono text-zinc-500">{r.pubkey.slice(0, 8)}…</td>
            </tr>
          ))}
          {!rows.length && !error && <tr><td colSpan={3} className="py-6 text-zinc-500">No disputes yet. Run scripts/seed-demo.sh.</td></tr>}
        </tbody>
      </table>
    </main>
  );
}
