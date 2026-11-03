import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { buildCsp, newNonce, originOf } from "@/lib/security/csp";
import { loadEasyPayConfig } from "@/modules/payments/easypay/config";
import { widgetCspOrigins } from "@/modules/payments/easypay/widget";

/**
 * Em cada página: a Content Security Policy com um nonce novo (o Next.js aplica-o aos seus scripts).
 * Na área de cliente, redireccionamento rápido para a entrada quando não há cookie de sessão. Isso não é
 * segurança: cada página e acção valida a sessão no servidor (requireSession / requireTenantContext).
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const needsSession = pathname === "/app" || pathname.startsWith("/app/") || pathname === "/criar-empresa";
  if (needsSession && !getSessionCookie(request)) {
    const url = new URL("/entrar", request.url);
    url.searchParams.set("voltar", pathname);
    return NextResponse.redirect(url);
  }

  const nonce = newNonce();
  const csp = buildCsp({
    nonce,
    dev: process.env.NODE_ENV === "development",
    chatwootOrigin: process.env.CHATWOOT_ENABLED === "true" ? originOf(process.env.CHATWOOT_BASE_URL) : null,
    easypayOrigins: easypayOrigins(),
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

function easypayOrigins(): string[] {
  try {
    const config = loadEasyPayConfig(process.env);
    return config.environment === "disabled" ? [] : widgetCspOrigins(config);
  } catch {
    // Configuração inválida: a página de pagamento já mostra o erro; a CSP fica sem a EasyPay.
    return [];
  }
}

export const config = {
  matcher: [
    {
      // Todas as páginas, menos as rotas de API, os ficheiros estáticos e os pedidos de prefetch.
      source: "/((?!api|_next/static|_next/image|favicon.ico|brand/|sw\\.js$|.*\\.(?:png|svg|ico|webp|jpg|jpeg|txt|xml|webmanifest)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
