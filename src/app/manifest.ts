import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "YUYO",
    short_name: "YUYO",
    description: "Envía dinero a Venezuela desde Europa y EE. UU.",
    start_url: "/cuenta",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F5F8FA",
    theme_color: "#102D46",
    lang: "es",
    categories: ["finance"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
