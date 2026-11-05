import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/modules/identity/auth";
import { isPlatformHost, loadPlatformConfig } from "@/modules/platform-admin/domain/config";

// Todas as rotas do Better Auth (registo, entrada, verificação, recuperação, empresas).
const handler = toNextJsHandler(auth);

// No endereço do backoffice, a autenticação dos clientes não existe (D-33: contas separadas).
function guard(method: (request: Request) => Promise<Response>) {
  return (request: Request) =>
    isPlatformHost(loadPlatformConfig(process.env), request.headers.get("host")) ? Promise.resolve(new Response(null, { status: 404 })) : method(request);
}

export const GET = guard(handler.GET);
export const POST = guard(handler.POST);
