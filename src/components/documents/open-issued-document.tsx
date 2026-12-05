"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoadingState } from "@/components/ui/states";

/**
 * Um documento emitido já não se edita: o editor leva à página do documento. Acontece logo depois de emitir (a
 * cópia no browser passa a «emitido» antes de a navegação terminar, e sem isto aparecia um aviso de erro durante
 * esse tempo) e quando se abre o endereço de edição de um documento que entretanto foi emitido. O endereço é
 * substituído, para o «voltar» não regressar a um editor que já não tem nada para mostrar.
 */
export function OpenIssuedDocument({ documentId, label }: { documentId: string; label: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/app/invoices/${documentId}`);
  }, [router, documentId]);
  return <LoadingState label={label} />;
}
