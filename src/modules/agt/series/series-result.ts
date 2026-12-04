/**
 * Leitura da resposta oficial de solicitarSerie. Fonte: AGT-FE v2, «Solicitar Série» (docs/agt/technical-analysis.md
 * §6.5): resposta 200 `seriesFEResult` { seriesCode, authorizedQuantity, firstDocumentNo, lastDocumentNo }.
 * Puro. Recusa tudo o que não tiver a forma documentada: nada é completado nem deduzido.
 */
export type SeriesFEResult = {
  seriesCode: string;
  authorizedQuantity: bigint;
  firstDocumentNo: bigint;
  lastDocumentNo: bigint;
};

export class SeriesResultError extends Error {
  override name = "SeriesResultError";
}

/** Inteiro positivo sem zeros à esquerda (número JSON seguro ou texto só com algarismos). */
function positiveInteger(value: unknown, field: string): bigint {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 1) return BigInt(value);
  if (typeof value === "string" && /^[1-9]\d*$/.test(value)) return BigInt(value);
  throw new SeriesResultError(`seriesFEResult.${field} em falta ou com formato inesperado.`);
}

export function parseSeriesFEResult(body: unknown): SeriesFEResult {
  const result = body && typeof body === "object" ? (body as Record<string, unknown>).seriesFEResult : undefined;
  if (!result || typeof result !== "object") throw new SeriesResultError("A resposta não traz seriesFEResult.");
  const r = result as Record<string, unknown>;
  if (typeof r.seriesCode !== "string" || !/^[A-Za-z0-9]{3,60}$/.test(r.seriesCode)) {
    throw new SeriesResultError("seriesFEResult.seriesCode em falta ou com formato inesperado.");
  }
  const parsed = {
    seriesCode: r.seriesCode,
    authorizedQuantity: positiveInteger(r.authorizedQuantity, "authorizedQuantity"),
    firstDocumentNo: positiveInteger(r.firstDocumentNo, "firstDocumentNo"),
    lastDocumentNo: positiveInteger(r.lastDocumentNo, "lastDocumentNo"),
  };
  if (parsed.lastDocumentNo < parsed.firstDocumentNo) throw new SeriesResultError("seriesFEResult: lastDocumentNo anterior a firstDocumentNo.");
  return parsed;
}
