import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

/**
 * Imagem que aparece ao partilhar o link do site (WhatsApp, Facebook, LinkedIn). Gerada uma vez, a partir do
 * ícone oficial; o logótipo horizontal não se usa (tem o selo «CERTIFIED AT», src/components/layout/brand.tsx).
 */
export const alt = "VN INVOICE, facturação para empresas em Angola";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const icon = `data:image/png;base64,${await readFile(join(process.cwd(), "public/brand/vn-invoice-icon-512.png"), "base64")}`;

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "0 96px",
          backgroundColor: "#0b1120",
          backgroundImage:
            "radial-gradient(circle at 0% 0%, rgba(37, 99, 235, 0.45), transparent 55%), radial-gradient(circle at 100% 100%, rgba(139, 92, 246, 0.35), transparent 55%)",
          color: "#ffffff",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <img src={icon} width={120} height={120} alt="" />
          <div style={{ display: "flex", fontSize: 76, fontWeight: 800, letterSpacing: -2 }}>
            VN<span style={{ color: "#60a5fa", marginLeft: 20 }}>INVOICE</span>
          </div>
        </div>
        <div style={{ display: "flex", marginTop: 48, fontSize: 52, fontWeight: 700, lineHeight: 1.2 }}>
          Facturação simples para empresas em Angola
        </div>
        <div style={{ display: "flex", marginTop: 24, fontSize: 34, color: "#cbd5e1" }}>
          Experimente grátis durante 30 dias
        </div>
      </div>
    ),
    size,
  );
}
