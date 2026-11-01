/**
 * Regras de séries. Fonte: AGT-FE-v1, "Solicitar Criação de Série" e "Listar Séries".
 * O VN INVOICE nunca cria uma série electrónica por si: guarda a resposta
 * oficial (`seriesFEResult`) e só numera dentro do intervalo autorizado.
 */
export type AgtSeriesStatus = "A" | "U" | "F"; // [DOC] aberta / em utilização / fechada

export type AuthorizedSeries = {
  tenantId: string;
  taxRegistrationNumber: string;
  seriesCode: string;
  documentType: string;
  seriesYear: number;
  establishmentNumber: string;
  contingency: boolean;
  firstDocumentNo: bigint;
  lastDocumentNo: bigint;
};

/**
 * [DOC] "De 1 de Janeiro até 15 de Dezembro é possível criar séries somente
 * para o ano de sistema, após essa data é possível criar séries para o ano de
 * sistema e para o ano imediatamente posterior."
 * `today` em AAAA-MM-DD (data do sistema).
 */
export function allowedSeriesYears(today: string): number[] {
  const [y, m, d] = today.split("-").map(Number);
  const afterDec15 = m === 12 && d > 15;
  return afterDec15 ? [y, y + 1] : [y];
}

export function canRequestSeriesForYear(today: string, seriesYear: number): boolean {
  return allowedSeriesYears(today).includes(seriesYear);
}

export class SeriesUsageError extends Error {
  override name = "SeriesUsageError";
}

/**
 * Verifica se um número pode ser usado na série. A atribuição atómica do
 * próximo número é feita na base de dados (lock + UNIQUE) — esta função é a
 * guarda de domínio partilhada.
 */
export function assertNumberUsable(
  series: AuthorizedSeries,
  ctx: { tenantId: string; taxRegistrationNumber: string; documentType: string; documentDate: string },
  number: bigint,
): void {
  if (series.tenantId !== ctx.tenantId || series.taxRegistrationNumber !== ctx.taxRegistrationNumber) {
    throw new SeriesUsageError("A série não pertence a esta empresa.");
  }
  if (series.documentType !== ctx.documentType) {
    throw new SeriesUsageError(`A série destina-se a ${series.documentType}, não a ${ctx.documentType} (E37).`);
  }
  if (Number(ctx.documentDate.slice(0, 4)) !== series.seriesYear) {
    throw new SeriesUsageError("O ano do documento não coincide com o ano da série (E38).");
  }
  if (number < series.firstDocumentNo || number > series.lastDocumentNo) {
    throw new SeriesUsageError("Número fora do intervalo autorizado pela AGT.");
  }
}
