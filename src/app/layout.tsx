import type { Metadata } from "next";
import { Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";

const devanagari = Noto_Sans_Devanagari({
  variable: "--font-devanagari",
  subsets: ["devanagari"],
  weight: ["400", "600", "700"],
});

export const metadata: Metadata = {
  title: "Nani — bedtime stories",
  description: "An interactive bedtime narrator that tells Indian kids stories in English, Hindi or Hinglish.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={devanagari.variable}>
      <body className="bg-body text-primary">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
