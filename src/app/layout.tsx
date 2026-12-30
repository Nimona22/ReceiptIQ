import type { Metadata, Viewport } from "next";
import { Geist, Instrument_Sans } from "next/font/google";
import "./globals.css";
import "./merchant.css";
import "./account.css";

const geist = Geist({ subsets: ["latin"], display: "swap", variable: "--font-geist" });
const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-display",
});

export const metadata: Metadata = {
  title: {
    default: "ReceiptIQ — Verify. Organize. Understand.",
    template: "%s · ReceiptIQ",
  },
  description: "Payment records, receipt management and financial clarity for campus merchants.",
  applicationName: "ReceiptIQ",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#103D30",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geist.variable} ${instrumentSans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
