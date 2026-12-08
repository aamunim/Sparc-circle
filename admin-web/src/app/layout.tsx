import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Bengali } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const notoBn = Noto_Sans_Bengali({
  subsets: ["bengali"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-bn",
});

export const viewport: Viewport = {
  themeColor: "#0F5132",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  title: "SPARC Study Circle — ওয়েব অ্যাপ, স্টাডি সার্কেল ও গবেষণা প্ল্যাটফর্ম",
  description:
    "বই পড়তে পড়তে লেখা শেখা — SPARC Study Circle একাডেমিক পাঠ, Read-Along অডিও, স্টাডি সার্কেল, কুইজ ও গবেষণা প্রবন্ধ লেখার পূর্ণাঙ্গ ওয়েব অ্যাপ ও অ্যাডমিন পোর্টাল।",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
  appleWebApp: {
    capable: true,
    title: "SPARC Circle",
    statusBarStyle: "default",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* v5.0: apply saved theme ("light" | "dark" | "system") before paint to avoid a flash */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('sparc-theme')||'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark');}catch(e){}})();`,
          }}
        />
      </head>
      <body className={`${inter.variable} ${notoBn.variable} font-sans antialiased bg-paper text-ink`}>{children}</body>
    </html>
  );
}
