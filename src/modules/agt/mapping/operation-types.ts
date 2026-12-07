/**
 * [DOC] `operationType` de cada linha do registarFactura (AGT-FE v2, «Registar Factura», lido a 07/12/2026 em
 * portaldoparceiro.minfin.gov.ao/doc-agt/doc-agt/2/servicos/servicos_solicitar_registo.html). Textos copiados da
 * documentação oficial.
 *
 * A classificação de cada linha é da empresa (AGT-DOC-09): o artigo sugere TB (produto) ou SG (serviço) e o
 * utilizador pode mudar. O sistema não deduz o tipo a partir da descrição.
 */
export const OPERATION_TYPES = ["SE", "SS", "STP", "SR", "SIF", "SHS", "ST", "SG", "TB", "AS", "QT", "RD"] as const;
export type OperationType = (typeof OPERATION_TYPES)[number];

export const OPERATION_TYPE_LABELS: Record<OperationType, string> = {
  SE: "Prestação de serviços de educação",
  SS: "Prestação de serviços de saúde",
  STP: "Prestação de serviços de transporte de passageiros",
  SR: "Prestação de serviços sujeitos a royalties",
  SIF: "Prestação de serviços de intermediação financeira ou seguradora",
  SHS: "Prestação de serviços de hotelaria e similares",
  ST: "Prestação de serviços de telecomunicações",
  SG: "Prestação de serviço (geral, outros)",
  TB: "Transmissão de bens",
  AS: "Arrendamento e subarrendamento",
  QT: "Quotas",
  RD: "Repasse de despesas",
};

export function isOperationType(value: unknown): value is OperationType {
  return typeof value === "string" && (OPERATION_TYPES as readonly string[]).includes(value);
}

/** Sugestão para um artigo novo: TB para produtos, SG para serviços. O utilizador confirma ou muda. */
export function suggestedOperationType(itemType: "product" | "service"): OperationType {
  return itemType === "product" ? "TB" : "SG";
}
