import { platformAuth } from "@/modules/platform-admin/auth";
import { isPlatformHost, loadPlatformConfig } from "@/modules/platform-admin/domain/config";

// Autenticação da equipa da plataforma (D-33). Só responde no endereço do backoffice; fora dele não existe.
async function handle(request: Request): Promise<Response> {
  if (!isPlatformHost(loadPlatformConfig(process.env), request.headers.get("host"))) return new Response(null, { status: 404 });
  return platformAuth().handler(request);
}

export const GET = handle;
export const POST = handle;
