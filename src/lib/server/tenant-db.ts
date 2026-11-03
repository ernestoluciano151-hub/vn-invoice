import { scopedToTenant } from "@/modules/tenancy/tenant-client";
import { prisma } from "./prisma";

/** Cliente da base de dados para a empresa activa (vem de requireTenantContext, nunca do pedido). */
export function tenantDb(tenantId: string) {
  return scopedToTenant(prisma, tenantId);
}
