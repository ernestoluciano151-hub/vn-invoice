/**
 * [DOC] documentNo (8–60): "código de documento interno - espaço - número de
 * série do documento -/- número sequencial". Exemplo oficial: "FT FT6325S2C/10006".
 */
export function buildDocumentNo(documentType: string, seriesCode: string, number: bigint | number): string {
  if (!/^[A-Z]{2}$/.test(documentType)) throw new Error("Código de tipo de documento inválido.");
  if (!/^[A-Za-z0-9]{3,60}$/.test(seriesCode)) throw new Error("Código de série inválido.");
  const n = BigInt(number);
  if (n < 1n) throw new Error("O número sequencial começa em 1.");
  const documentNo = `${documentType} ${seriesCode}/${n}`;
  if (documentNo.length < 8 || documentNo.length > 60) throw new Error("documentNo fora do tamanho permitido (8–60).");
  return documentNo;
}

/** [DOC — QR Code] URL de consulta; espaços do documentNo como %20. */
export function qrConsultationUrl(issuerNif: string, documentNo: string): string {
  // A doc. só define a substituição de espaços; outros caracteres ficam como estão.
  return `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=${issuerNif}&document=${documentNo.replace(
    / /g,
    "%20",
  )}`;
}
