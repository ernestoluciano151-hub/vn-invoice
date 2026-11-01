import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Redireccionamento rápido para a página de entrada quando não há cookie de sessão.
 * Não é segurança: só verifica se o cookie existe. Cada página e acção valida a sessão no servidor
 * (requireSession / requireTenantContext), como pede a documentação do Better Auth.
 */
export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) return NextResponse.next();
  const url = new URL("/entrar", request.url);
  url.searchParams.set("voltar", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/app/:path*", "/criar-empresa"],
};
