import "./globals.css";
import type { Metadata } from "next";
import { WalletProvider } from "@/components/wallet-provider";

export const metadata: Metadata = {
  title: "AgentCommerce Trust Stack",
  description: "The trust layer Stripe-for-agents forgot.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-zinc-950 text-zinc-100 antialiased">
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}
