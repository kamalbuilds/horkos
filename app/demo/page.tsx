"use client";
import { useState } from "react";

interface DemoLog { ts: string; line: string }
interface DemoResult {
  ok?: boolean;
  log?: DemoLog[];
  narration?: string | null;
  narrationProvider?: string;
  error?: string;
}

export default function DemoPage() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DemoResult | null>(null);

  async function runDemo() {
    setRunning(true); setResult(null);
    try {
      const r = await fetch("/api/demo/run", { method: "POST" });
      const data: DemoResult = await r.json();
      setResult(data);
    } catch (e) {
      setResult({ error: String(e) });
    } finally {
      setRunning(false);
    }
  }

  return (
    <main className="max-w-3xl mx-auto p-8">
      <h1 className="text-3xl font-bold mb-2">Force-Failure Demo</h1>
      <p className="text-zinc-400 mb-6">
        Two agents are registered in the MIP-014 stub, alice gets a reputation bump,
        a USDC credit line opens against her reputation, then a dispute fires against
        bob with a 1 USDC filing fee escrowed in the dispute vault. Every step is a
        real on-chain transaction.
      </p>
      <button
        onClick={runDemo}
        disabled={running}
        className="px-6 py-3 bg-violet-500 rounded-md font-medium disabled:opacity-50"
      >
        {running ? "Running on-chain…" : "Run live demo"}
      </button>

      {result?.narration && (
        <div className="mt-8 border border-violet-700 bg-violet-950/30 rounded p-4 text-sm">
          <div className="text-xs text-violet-400 mb-2">narration via {result.narrationProvider}</div>
          <div className="whitespace-pre-wrap">{result.narration}</div>
        </div>
      )}

      {result?.error && (
        <pre className="mt-8 bg-red-950/40 border border-red-700 p-4 rounded text-xs font-mono whitespace-pre-wrap">
          {result.error}
        </pre>
      )}

      <pre className="mt-8 bg-zinc-900 p-4 rounded text-xs font-mono whitespace-pre-wrap max-h-96 overflow-auto">
        {result?.log?.map(l => `[${l.ts.slice(11, 19)}] ${l.line}`).join("\n")
          || "Press the button. The demo runs against $SOLANA_RPC_URL."}
      </pre>
    </main>
  );
}
