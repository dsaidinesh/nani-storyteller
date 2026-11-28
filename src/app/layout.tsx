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
  title: "Nani — kahani wali",
  description: "A voice storyteller that gives Indian kids the confidence to speak.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="hi" className={devanagari.variable}>
      <body className="bg-body text-primary">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
