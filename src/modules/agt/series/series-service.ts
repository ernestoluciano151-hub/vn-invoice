/**
 * Casos de uso das séries da AGT (Fase 9, preparado e desligado; decisão D-31 com nota de 04/12/2026).
 *
 * Hoje nenhum destes casos de uso fala com a AGT, em nenhum ambiente:
 * - `disabled` (por omissão): recusa com «AGT desligada»;
 * - `mock`: recusa, porque uma série só existe com a resposta real da AGT (nunca se inventa uma série);
 * - `homologation` e `production`: recusa, citando a pendência que falta fechar. Nada é adivinhado:
 *   P-AGT-03 objecto da jwsSignature de solicitarSerie (I-07);
 *   P-AGT-05 caminho de solicitarSerie no servidor de homologação;
 *   P-AGT-09 guarda e uso da chave do contribuinte num SaaS (com J-09), sem a qual não se assina nada;
 *   P-AGT-12 envelope de listarSeries (o submissionUUID não está documentado neste serviço, I-22);
 *   P-AGT-18 estenderSerie sem especificação.
 * Não há transporte HTTP neste ficheiro: quando uma pendência fechar, a chamada entra aqui, com o pedido e a
 * resposta guardados em `agt_series_request` (series-repository.ts) antes de qualquer série ser gravada.
 */
import { AGT_DOCUMENT_TYPES } from "../mapping/document-types.ts";
import type { AgtConfig } from "../config/environments.ts";
import { canRequestSeriesForYear, SeriesUsageError } from "./series-policy.ts";

/** A integração está desligada (AGT_ENVIRONMENT=disabled). */
export class AgtDisabledError extends Error {
  override name = "AgtDisabledError";
  constructor() {
    super("A integração com a AGT está desligada. Nenhum pedido foi enviado.");
  }
}

/** Falta uma confirmação oficial: a operação fica recusada e diz qual. */
export class AgtPendingConfirmationError extends Error {
  override name = "AgtPendingConfirmationError";
  readonly pendingIds: readonly string[];
  constructor(message: string, pendingIds: readonly string[]) {
    super(`${message} Pendente: ${pendingIds.join(", ")}.`);
    this.pendingIds = pendingIds;
  }
}

/** O modo de testes nunca produz séries nem estados AGT. */
export class AgtMockRefusedError extends Error {
  override name = "AgtMockRefusedError";
  constructor() {
    super("No modo de testes (mock) não se pedem nem se listam séries: uma série só existe com a resposta real da AGT.");
  }
}

function assertNotOffline(config: AgtConfig): void {
  if (config.environment === "disabled") throw new AgtDisabledError();
  if (config.environment === "mock") throw new AgtMockRefusedError();
}

export type RequestSeriesInput = {
  tenantId: string;
  requestedBy: string;
  taxRegistrationNumber: string;
  seriesYear: number;
  documentType: string;
  establishmentNumber: string;
  contingency: boolean;
};

/** Validação do pedido com as regras documentadas (ano da série e tipo de documento). */
export function requestSeriesErrors(input: RequestSeriesInput, today: string): string[] {
  const errors: string[] = [];
  if (!canRequestSeriesForYear(today, input.seriesYear)) {
    // [DOC] Até 15 de Dezembro só o ano do sistema; depois também o seguinte (DE683-SERIE-01, I-26).
    errors.push(`Não é possível pedir uma série para ${input.seriesYear} nesta data.`);
  }
  if (!(AGT_DOCUMENT_TYPES as readonly string[]).includes(input.documentType)) {
    errors.push(`Tipo de documento desconhecido na lista da AGT: ${input.documentType}.`);
  }
  if (!input.establishmentNumber.trim()) errors.push("Indique o estabelecimento registado no Portal do Contribuinte.");
  if (!input.taxRegistrationNumber.trim()) errors.push("Falta o NIF da empresa.");
  return errors;
}

/**
 * solicitarSerie. Recusa sempre, hoje: desligada, mock, ou payload e caminho por confirmar.
 * A ordem das verificações garante que com a AGT desligada nada mais é avaliado.
 */
export async function requestSeries(deps: { config: AgtConfig; today: string }, input: RequestSeriesInput): Promise<never> {
  assertNotOffline(deps.config);
  const errors = requestSeriesErrors(input, deps.today);
  if (errors.length) throw new SeriesUsageError(errors[0]);
  const pending = deps.config.environment === "homologation" ? ["P-AGT-03", "P-AGT-05", "P-AGT-09"] : ["P-AGT-03", "P-AGT-09"];
  throw new AgtPendingConfirmationError(
    "O pedido de série à AGT ainda não pode ser enviado: falta a confirmação oficial do pedido assinado.",
    pending,
  );
}

/** listarSeries (reconciliação dos estados A/U/F). Recusa sempre, hoje. */
export async function listSeries(deps: { config: AgtConfig }, input: { tenantId: string; establishmentNumber: string }): Promise<never> {
  assertNotOffline(deps.config);
  if (!input.establishmentNumber.trim()) throw new SeriesUsageError("Indique o estabelecimento registado no Portal do Contribuinte.");
  throw new AgtPendingConfirmationError(
    "A consulta das séries na AGT ainda não pode ser feita: falta a guarda da chave da empresa e a confirmação do pedido.",
    ["P-AGT-09", "P-AGT-12"],
  );
}

/** estenderSerie: listado na documentação v2 sem especificação. Recusa sempre. */
export async function extendSeries(deps: { config: AgtConfig }, input: { tenantId: string; seriesId: string }): Promise<never> {
  void input;
  assertNotOffline(deps.config);
  throw new AgtPendingConfirmationError("O alargamento de uma série não está especificado pela AGT.", ["P-AGT-18"]);
}
