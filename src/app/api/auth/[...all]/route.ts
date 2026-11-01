import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/modules/identity/auth";

// Todas as rotas do Better Auth (registo, entrada, verificação, recuperação, empresas).
export const { GET, POST } = toNextJsHandler(auth);
