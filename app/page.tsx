import Link from "next/link";

export default function Home() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 py-24 max-w-4xl mx-auto">
      <h1 className="text-6xl font-bold tracking-tight text-center">
        The trust layer Stripe-for-agents forgot.
      </h1>
      <p className="mt-6 text-xl text-zinc-400 text-center max-w-2xl">
        Two Anchor programs and a drop-in TS SDK. Disputes + reputation-collateralized credit
        for any Solana agent framework. Reads from the official MIP-014 Agent Registry.
      </p>
      <div className="mt-10 flex gap-4">
        <Link href="/demo" className="px-6 py-3 bg-violet-500 rounded-md font-medium hover:bg-violet-400">
          Launch demo
        </Link>
        <Link href="/disputes" className="px-6 py-3 border border-zinc-700 rounded-md hover:bg-zinc-900">
          Open disputes
        </Link>
        <Link href="/credit" className="px-6 py-3 border border-zinc-700 rounded-md hover:bg-zinc-900">
          Credit dashboard
        </Link>
      </div>
      <div className="mt-20 grid grid-cols-3 gap-6 w-full">
        <Stat label="Quantu_AI Registry" value="MIP-014" />
        <Stat label="Programs" value="Dispute · Credit" />
        <Stat label="Submissions" value="Frontier 2026" />
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-zinc-800 rounded-lg p-6">
      <div className="text-zinc-500 text-sm">{label}</div>
      <div className="text-2xl font-semibold mt-1">{value}</div>
    </div>
  );
}
