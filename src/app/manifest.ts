import type { MetadataRoute } from "next";

/**
 * Ficha de instalação da app (guia oficial do Next.js, «Progressive Web Apps»). No iPhone e no iPad as
 * notificações push só funcionam com a app adicionada ao ecrã principal (iOS 16.4 ou mais recente).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VN INVOICE",
    short_name: "VN INVOICE",
    description: "Facturação para empresas em Angola.",
    lang: "pt-AO",
    start_url: "/app/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#0b1120",
    theme_color: "#2563eb",
    icons: [
      { src: "/icon.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/vn-invoice-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
