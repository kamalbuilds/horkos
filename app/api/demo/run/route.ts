import { NextResponse } from "next/server";
import { spawn } from "node:child_process";
import * as path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface DemoLog { ts: string; line: string }

function runSeed(): Promise<{ ok: boolean; log: DemoLog[]; error?: string }> {
  return new Promise((resolve) => {
    const log: DemoLog[] = [];
    const repoRoot = path.resolve(process.cwd(), "..");
    const proc = spawn(
      "bun",
      ["run", "scripts/seed-demo.ts"],
      {
        cwd: repoRoot,
        env: {
          ...process.env,
          SOLANA_RPC_URL: process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899",
        },
      }
    );

    proc.stdout.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (line.trim()) log.push({ ts: new Date().toISOString(), line });
      }
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (line.trim()) log.push({ ts: new Date().toISOString(), line: `stderr: ${line}` });
      }
    });
    proc.on("error", (err) => {
      log.push({ ts: new Date().toISOString(), line: `spawn error: ${err.message}` });
      resolve({ ok: false, log, error: err.message });
    });
    proc.on("exit", (code) => {
      resolve({ ok: code === 0, log, error: code !== 0 ? `seed exited with ${code}` : undefined });
    });
  });
}

async function narrate(log: DemoLog[]): Promise<string | null> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return null;
  const transcript = log.map(l => l.line).join("\n");
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${key}`,
      "HTTP-Referer": "https://agentcommerce.trust",
      "X-Title": "AgentCommerce Trust Stack",
    },
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4",
      messages: [
        {
          role: "system",
          content:
            "You are narrating an on-chain demo. The user just ran the AgentCommerce Trust Stack force-failure flow. Read the on-chain log and produce 4-6 short bullets explaining what happened in plain English. No marketing fluff. Real transaction signatures should be quoted shortened (first/last 4 chars).",
        },
        { role: "user", content: transcript },
      ],
      max_tokens: 600,
    }),
  });
  if (!res.ok) {
    return `narration failed: HTTP ${res.status}`;
  }
  const json = await res.json();
  return json.choices?.[0]?.message?.content ?? null;
}

export async function POST() {
  if (!process.env.SOLANA_RPC_URL && !process.env.NEXT_PUBLIC_SOLANA_RPC_URL) {
    return NextResponse.json(
      { error: "NOT_INTEGRATED:solana — set SOLANA_RPC_URL in .env" },
      { status: 503 }
    );
  }

  const result = await runSeed();
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error ?? "seed failed", log: result.log },
      { status: 500 }
    );
  }

  let narration: string | null = null;
  try {
    narration = await narrate(result.log);
  } catch (err: unknown) {
    narration = `narration error: ${String(err)}`;
  }

  return NextResponse.json({
    ok: true,
    log: result.log,
    narration,
    narrationProvider:
      process.env.OPENROUTER_API_KEY
        ? `openrouter:${process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4"}`
        : "disabled (set OPENROUTER_API_KEY)",
  });
}
