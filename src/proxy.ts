import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { buildCsp, newNonce, originOf } from "@/lib/security/csp";
import { loadEasyPayConfig } from "@/modules/payments/easypay/config";
import { widgetCspOrigins } from "@/modules/payments/easypay/widget";
import { safeUmamiConfig, type UmamiConfig } from "@/modules/observability/umami-config";
import { isPlatformHost, loadPlatformConfig, type PlatformConfig } from "@/modules/platform-admin/domain/config";

/**
 * Em cada página: a Content Security Policy com um nonce novo (o Next.js aplica-o aos seus scripts).
 * Na área de cliente, redireccionamento rápido para a entrada quando não há cookie de sessão. Isso não é
 * segurança: cada página e acção valida a sessão no servidor (requireSession / requireTenantContext).
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Backoffice (D-33): só no seu endereço, e nesse endereço só o backoffice. As páginas e as rotas voltam a
  // verificar o endereço no servidor (guards.ts); isto é o encaminhamento.
  const backofficePath = pathname === "/backoffice" || pathname.startsWith("/backoffice/");
  if (isPlatformHost(platformConfig(), request.headers.get("host"))) {
    if (pathname === "/") return NextResponse.redirect(new URL("/backoffice", request.url));
    if (!backofficePath) return notFound();
  } else if (backofficePath) {
    return notFound();
  }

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
    analytics: umami(),
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

function notFound() {
  return new NextResponse("Página não encontrada.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}

let platform: PlatformConfig | null = null;
function platformConfig(): PlatformConfig {
  if (platform) return platform;
  try {
    platform = loadPlatformConfig(process.env);
  } catch (error) {
    // Configuração inválida: o backoffice fica sem endereço (404 em todo o lado) e o erro fica no log.
    console.error(`[backoffice] configuração inválida: ${error instanceof Error ? error.message : "erro"}`);
    platform = { enabled: false };
  }
  return platform;
}

// Lida uma vez: as variáveis só mudam com um arranque novo.
let umamiConfig: UmamiConfig | null | undefined;
function umami(): UmamiConfig | null {
  if (umamiConfig === undefined) umamiConfig = safeUmamiConfig(process.env);
  return umamiConfig;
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
      // Todas as páginas, menos as rotas de API, o túnel do Sentry, os ficheiros estáticos e os pedidos de prefetch.
      source: "/((?!api|sentry-tunnel|_next/static|_next/image|favicon.ico|brand/|sw\\.js$|.*\\.(?:png|svg|ico|webp|jpg|jpeg|txt|xml|webmanifest)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
