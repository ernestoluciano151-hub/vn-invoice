import { NO_SESSION, NOT_ALLOWED, tenantAction } from "@/lib/server/tenant-action";
import { AgtPortalNifClient } from "@/modules/taxpayer-lookup/agt-portal/client";
import { httpsTransport } from "@/modules/taxpayer-lookup/agt-portal/https-transport";
import { canLookupTaxpayer, PerKeyRateLimit } from "@/modules/taxpayer-lookup/domain/access";
import type { TaxpayerLookup, TaxpayerLookupErrorCode } from "@/modules/taxpayer-lookup/types";

// Uma instância por processo: cache e limites de consultas partilhados entre pedidos.
const client = new AgtPortalNifClient(httpsTransport);
const perTenant = new PerKeyRateLimit();

const STATUS: Record<TaxpayerLookupErrorCode, number> = { invalid: 400, not_allowed: 403, not_found: 404, busy: 429, unavailable: 503 };

function reply(result: TaxpayerLookup, status = result.ok ? 200 : STATUS[result.code]) {
  return Response.json(result, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Consulta de NIF no Portal do Contribuinte. POST para o NIF não ficar no endereço nem nos registos de acesso.
 * Só para quem tem sessão, empresa activa e não pausada (D-20) e um papel que preenche fichas de clientes ou
 * da empresa; cada empresa tem o seu limite de consultas, além do limite geral do portal.
 */
export async function POST(request: Request) {
  const guard = await tenantAction("customer", "view");
  if (!guard.ok) {
    const result: TaxpayerLookup = { ok: false, code: "not_allowed", reason: guard.error };
    return reply(result, guard.error === NO_SESSION ? 401 : 403);
  }
  if (!canLookupTaxpayer(guard.value.can)) return reply({ ok: false, code: "not_allowed", reason: NOT_ALLOWED });
  if (!perTenant.take(guard.value.tenantId)) {
    return reply({ ok: false, code: "busy", reason: "Muitas consultas seguidas. Tente de novo dentro de um minuto." });
  }

  const body: unknown = await request.json().catch(() => null);
  const taxId = typeof body === "object" && body !== null && typeof (body as { taxId?: unknown }).taxId === "string" ? (body as { taxId: string }).taxId : "";
  return reply(await client.lookup(taxId));
}
