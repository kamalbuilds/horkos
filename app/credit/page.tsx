"use client";
import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { TrustClient, REPUTATION_CREDIT_PROGRAM_ID } from "@agentcommerce/trust-sdk";

interface LineRow { agent: string; limit: string; drawn: string; status: string }

export default function CreditPage() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [rows, setRows] = useState<LineRow[]>([]);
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
        const accounts = await connection.getProgramAccounts(REPUTATION_CREDIT_PROGRAM_ID);
        const decoded: LineRow[] = [];
        for (const a of accounts) {
          try {
            const d = client.credit.coder.accounts.decode("CreditLine", a.account.data);
            decoded.push({
              agent: d.agent.toBase58(),
              limit: d.limit.toString(),
              drawn: d.drawn.toString(),
              status: Object.keys(d.status)[0] ?? "Unknown",
            });
          } catch { /* not a CreditLine account */ }
        }
        setRows(decoded);
      } catch (e) {
        setError(String(e));
      }
    })();
  }, [connection, wallet.publicKey, wallet.signTransaction, wallet.signAllTransactions]);

  return (
    <main className="max-w-5xl mx-auto p-8">
      <h1 className="text-3xl font-bold mb-6">Credit Lines</h1>
      {error && <div className="text-red-400 mb-4">{error}</div>}
      <table className="w-full text-sm">
        <thead className="text-zinc-500 text-left">
          <tr><th className="py-2">Agent</th><th>Limit (USDC)</th><th>Drawn</th><th>Status</th></tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.agent} className="border-t border-zinc-800">
              <td className="py-2 font-mono">{r.agent.slice(0, 8)}…</td>
              <td>{(Number(r.limit) / 1e6).toFixed(2)}</td>
              <td>{(Number(r.drawn) / 1e6).toFixed(2)}</td>
              <td>{r.status}</td>
            </tr>
          ))}
          {!rows.length && !error && <tr><td colSpan={4} className="py-6 text-zinc-500">No credit lines yet. Run scripts/seed-demo.sh.</td></tr>}
        </tbody>
      </table>
    </main>
  );
}
