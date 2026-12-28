import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cumbre Cycles support agent (demo)",
  description: "A support agent that answers from company documents, cites its sources and hands off to a person.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
