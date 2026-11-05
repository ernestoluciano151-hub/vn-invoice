import { redirect } from "next/navigation";
import { getSession } from "@/modules/identity/session";

/**
 * Endereço principal: quem tem sessão vai para a app; quem não tem (e os motores de busca) vai directamente
 * para a entrada, sem passar pela app, que está fora da indexação (src/lib/seo.ts).
 */
export default async function Home() {
  redirect((await getSession()) ? "/app/invoices/new" : "/entrar");
}
