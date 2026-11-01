import { AgtPortalNifClient } from "@/modules/taxpayer-lookup/agt-portal/client";
import { httpsTransport } from "@/modules/taxpayer-lookup/agt-portal/https-transport";
import type { TaxpayerLookupErrorCode } from "@/modules/taxpayer-lookup/types";

// Uma instância por processo: cache e limite de consultas partilhados entre pedidos.
const client = new AgtPortalNifClient(httpsTransport);

const STATUS: Record<TaxpayerLookupErrorCode, number> = { invalid: 400, not_found: 404, busy: 429, unavailable: 503 };

/** Consulta de NIF no Portal do Contribuinte. POST para o NIF não ficar no endereço nem nos registos de acesso. */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const taxId = typeof body === "object" && body !== null && typeof (body as { taxId?: unknown }).taxId === "string" ? (body as { taxId: string }).taxId : "";
  const result = await client.lookup(taxId);
  return Response.json(result, { status: result.ok ? 200 : STATUS[result.code], headers: { "Cache-Control": "no-store" } });
}
