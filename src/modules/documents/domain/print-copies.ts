import type { CustomerBillingPreferences } from "../../customers/types.ts";

/** N.º de cópias configurado (Configurações da empresa ou ficha do cliente). */
export type CopiesSetting = "original" | "duplicate" | "triplicate";

/** Marca de cada via impressa, pela ordem em que saem. */
export const COPY_LABELS = ["Original", "Duplicado", "Triplicado"] as const;
export type CopyLabel = (typeof COPY_LABELS)[number];

const COUNT: Record<CopiesSetting, number> = { original: 1, duplicate: 2, triplicate: 3 };

/**
 * Vias da impressão do navegador (botão «Imprimir»), decididas pelo titular (04/12/2026): as preferências
 * próprias do cliente, quando a ficha dele as tem, senão as da empresa. Com um valor desconhecido sai só o
 * original. Não se aplica ao PDF arquivado nem ao anexo do email, que são sempre o original.
 * Vias e marcas confirmadas pela contabilista como o funcionamento normal de um sistema de facturação (F-21).
 */
export function printCopyLabels(companyCopies: CopiesSetting | undefined, billing?: CustomerBillingPreferences | null): CopyLabel[] {
  const own = billing && billing.useAccountDefaults === false ? billing.copies : undefined;
  const setting = own ?? companyCopies;
  const count = setting && setting in COUNT ? COUNT[setting] : 1;
  return COPY_LABELS.slice(0, count);
}
