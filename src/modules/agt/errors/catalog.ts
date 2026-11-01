/**
 * Catálogo de códigos de erro publicados em AGT-FE-v1. As descrições são as
 * oficiais (resumidas apenas onde têm marcadores <parâmetro>). Quando a AGT
 * devolve uma descrição, mostra-se SEMPRE a descrição devolvida — este
 * catálogo só serve para classificar.
 *
 * [AMB] I-16: alguns códigos têm significados diferentes consoante o serviço.
 */
export type AgtErrorCategory =
  | "structure" // pedido mal formado — corrigir dados/código
  | "signature" // assinaturas/certificação
  | "taxpayer" // NIF, adesão, estabelecimento
  | "document" // regras do documento — corrigir documento
  | "series"
  | "duplicate"
  | "rate_limit"
  | "processing" // ainda em curso / prematuro
  | "unknown";

export type CatalogEntry = { code: string; category: AgtErrorCategory; summary: string; retryable: boolean };

const E = (code: string, category: AgtErrorCategory, summary: string, retryable = false): CatalogEntry => ({
  code,
  category,
  summary,
  retryable,
});

export const AGT_ERROR_CATALOG: Record<string, CatalogEntry> = Object.fromEntries(
  [
    E("E01", "structure", "Falta de parâmetro"),
    E("E02", "structure", "Formato inválido de parâmetro"),
    E("E03", "structure", "Valor não esperado de parâmetro"),
    E("E04", "structure", "numberOfEntries não coincide com o número de documentos"),
    E("E05", "taxpayer", "NIF do emissor sem actividade registada na AGT"),
    E("E06", "taxpayer", "Contribuinte não aderiu à facturação electrónica / data do pedido fora do período (varia por serviço)"),
    E("E07", "signature", "Software de facturação não certificado"),
    E("E08", "signature", "jwsSoftwareSignature não está de acordo com a informação transmitida"),
    E("E09", "duplicate", "Factura já consta no repositório do sistema"),
    E("E10", "document", "Incorrecta especificação do contribuinte adquirente"),
    E("E11", "document", "NIF angolano desconhecido no sistema da AGT"),
    E("E12", "document", "Número de linha repetido ou fora de sequência"),
    E("E13", "document", "Documento de referência esperado (referenceInfo) não especificado"),
    E("E14", "document", "Documento de referência desconhecido"),
    E("E15", "document", "Parâmetros que não podem ser especificados em simultâneo"),
    E("E16", "document", "Nota de crédito: créditos devem ser inferiores aos débitos"),
    E("E17", "document", "Documento que não é NC: créditos devem ser superiores aos débitos"),
    E("E18", "document", "Combinação de campos não permitida"),
    E("E19", "document", "taxBase não pode coexistir com debitAmount/creditAmount"),
    E("E20", "document", "Combinação de campos não permitida"),
    E("E21", "document", "Valor não coincide com quantity * unitPriceBase"),
    E("E22", "document", "taxPayable não corresponde à soma dos impostos das linhas"),
    E("E23", "document", "Total sem impostos não corresponde à soma das linhas"),
    E("E24", "document", "Total com impostos não corresponde à soma das linhas"),
    E("E25", "document", "grossTotal não corresponde ao valor na divisa ao câmbio indicado"),
    E("E26", "document", "Utilização incorrecta de lines para o tipo de documento"),
    E("E27", "document", "Utilização incorrecta de paymentReceipt para o tipo de documento"),
    E("E28", "taxpayer", "Emissor não aderiu à facturação electrónica"),
    E("E29", "document", "documentDate anterior à adesão à facturação electrónica"),
    E("E30", "taxpayer", "Contribuinte sem actividade registada"),
    E("E31", "series", "Código de série já em utilização (noutro serviço: assinatura do produtor divergente)"),
    E("E32", "series", "Código de série mal construído (ano com 2 ou 4 dígitos)"),
    E("E33", "series", "Ano da série deve coincidir com o ano do sistema"),
    E("E34", "series", "Série inexistente para o contribuinte"),
    E("E35", "series", "Série de documentos não electrónicos"),
    E("E36", "series", "Software diferente do que gerou a série"),
    E("E37", "series", "Tipo de documento diferente do tipo da série"),
    E("E38", "series", "Ano do documento diferente do ano da série"),
    E("E39", "signature", "Dados da jwsSoftwareSignature divergem do processo de certificação"),
    E("E40", "signature", "jwsSignature não está de acordo com a chamada"),
    E("E41", "document", "Valores a regularizar excedem o remanescente do documento"),
    E("E42", "document", "Valores a anular/devolver excedem o ainda não anulado"),
    E("E43", "document", "quantity deve ser zero em correcções com taxBase"),
    E("E44", "document", "Estado do documento não permite confirmação"),
    E("E45", "document", "Estado do documento não permite rejeição"),
    E("E46", "document", "Número de documento previamente rejeitado: usar novo número"),
    E("E47", "document", "deductibleVATPercentage e nonDeductibleAmount em simultâneo"),
    E("E48", "taxpayer", "Estabelecimento desconhecido"),
    E("E49", "series", "Estabelecimento diferente do da série original"),
    E("E93", "document", "Documento desconhecido"),
    E("E94", "taxpayer", "NIF diferente"),
    E("E95", "taxpayer", "NIF emissor diferente"),
    // E96: "erro de estrutura" (HTTP 400) na maioria dos serviços; "ainda em processamento" (HTTP 422) em obterEstado.
    // Por omissão é estrutura (não repetir); `normalizeErrorItem` reclassifica quando o HTTP é 422.
    E("E96", "structure", "Solicitação mal efectuada – erro de estrutura / ainda em processamento (varia por serviço)"),
    E("E97", "processing", "Solicitação prematura", true),
    E("E98", "rate_limit", "Demasiadas solicitações repetidas", true),
    E("E99", "unknown", "Outro erro não detalhado"),
  ].map((e) => [e.code, e]),
);

export function classifyErrorCode(code: string | undefined): CatalogEntry {
  return (code && AGT_ERROR_CATALOG[code]) || E(code || "?", "unknown", "Erro não catalogado");
}
