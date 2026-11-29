import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SPARC Study Circle — একাডেমিক পাঠ ও গবেষণা প্ল্যাটফর্ম",
    short_name: "SPARC Circle",
    description:
      "বই পড়তে পড়তে লেখা শেখা — দলগত একাডেমিক পাঠ, Read-Along অডিও, কুইজ ও গবেষণা প্রবন্ধ লেখার ওয়েব ও মোবাইল প্ল্যাটফর্ম।",
    start_url: "/",
    display: "standalone",
    background_color: "#F8F7F4",
    theme_color: "#0F5132",
    orientation: "portrait-primary",
    lang: "bn",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
