import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SPARC Study Circle — Academic Reading & Research Studio",
    short_name: "SPARC Circle",
    description:
      "Learn to write while you read — collaborative academic reading circles, read-along audio, exercises, live sessions & research publishing.",
    start_url: "/",
    display: "standalone",
    background_color: "#FAF8F5",
    theme_color: "#0F5132",
    orientation: "portrait-primary",
    lang: "en",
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
