import { prisma } from "@/lib/server/prisma";

/**
 * Saúde do servidor para o healthcheck do Docker e a monitorização externa (Fase 8). Diz só se a aplicação
 * responde e chega à base; nada de versões, nomes, tempos nem erros.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
