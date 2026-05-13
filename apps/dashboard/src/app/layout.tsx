import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Agent Escrow Dashboard",
  description: "Live dashboard for Reputation-Gated Agent Escrow on Base Sepolia",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
