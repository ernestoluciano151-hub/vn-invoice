import { BnaRateClient } from "@/modules/exchange-rates/bna/client";

// Uma instância por processo: a cache em memória é partilhada entre pedidos.
const client = new BnaRateClient();

/** Taxas de referência de venda do BNA (USD, EUR) para a equivalência nas facturas. */
export async function GET() {
  const rates = await client.getAll();
  return Response.json({ source: "BNA — taxa de referência de venda", rates }, { headers: { "Cache-Control": "no-store" } });
}
