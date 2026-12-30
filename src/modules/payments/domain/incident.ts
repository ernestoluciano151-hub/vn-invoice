/**
 * Avarias do fornecedor de pagamentos (docs/infra/plano-alerta-pagamentos.md, aprovado a 30/12/2026). Puro, sem
 * I/O: diz quando se testa, quando se avisa e o que se escreve. Nunca muda um pagamento (D-06).
 *
 * - `access`: a API não aceita os pedidos ou não responde. Fecha quando o teste volta a responder.
 * - `reference`: as consultas respondem, mas criar a referência falha. O teste não prova que passou: fecha
 *   quando sai uma referência ou, sem aviso, ao fim de 24 horas sem novas falhas.
 */
import { luandaDay, luandaHour } from "./reconcile.ts";

export type IncidentKind = "access" | "reference";
export type ClosedBy = "probe" | "reference" | "quiet";
export type ProviderFailure = { step: string | null; status: number | null };

const MINUTE = 60_000;
/** Teste de rotina. */
export const PROBE_EVERY_MS = 60 * MINUTE;
/** Depois de uma falha, ou com uma avaria aberta, o teste repete-se mais cedo. */
export const RECHECK_EVERY_MS = 10 * MINUTE;
/** Folga do relógio: sem ela, uma volta uns milissegundos mais cedo adiava o teste 5 minutos. */
const TICK_SLACK_MS = 30_000;
/** O aviso diário sai a partir desta hora de Luanda. */
export const REMINDER_HOUR = 8;
export const QUIET_CLOSE_MS = 24 * 60 * MINUTE;

/** Passo e código de um erro do fornecedor, ou `null` se o erro não é dele (base de dados, código nosso). */
export function providerFailure(error: unknown): ProviderFailure | null {
  if (!(error instanceof Error)) return null;
  const { step, status } = error as { step?: unknown; status?: unknown };
  if (typeof step !== "string" || !/^[a-z_]{1,32}$/.test(step)) return null;
  const code = typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
  return { step, status: code };
}

/** O fornecedor respondeu, mas a resposta não serve (ex.: uma cobrança criada sem referência). */
export class ProviderFailureError extends Error {
  override name = "ProviderFailureError";
  readonly step: string;
  readonly status: number | null;
  constructor(step: string, status: number | null, message: string) {
    super(message);
    this.step = step;
    this.status = status;
  }
}

/** Uma falha ao criar a cobrança é só da referência; nos outros passos é o acesso à API que falha. */
export function incidentKind(failure: ProviderFailure): IncidentKind {
  return failure.step === "create_charge" || failure.step === "reference_missing" ? "reference" : "access";
}

export function probeDue(now: Date, lastProbeAt: Date | null, suspicious: boolean): boolean {
  if (!lastProbeAt) return true;
  return now.getTime() - lastProbeAt.getTime() + TICK_SLACK_MS >= (suspicious ? RECHECK_EVERY_MS : PROBE_EVERY_MS);
}

export type OpenIncident = { kind: IncidentKind; startedAt: Date; lastFailureAt: Date; lastAlertAt: Date | null };

/**
 * Que aviso falta: o primeiro, logo; depois um por dia, a partir das 8h de Luanda. A avaria da referência só
 * repete o aviso se entretanto falhou outra vez.
 */
export function dueAlert(incident: OpenIncident, now: Date): "opened" | "reminder" | null {
  if (!incident.lastAlertAt) return "opened";
  if (luandaHour(now) < REMINDER_HOUR || luandaDay(incident.lastAlertAt) >= luandaDay(now)) return null;
  if (incident.kind === "reference" && incident.lastFailureAt <= incident.lastAlertAt) return null;
  return "reminder";
}

export function closesQuietly(incident: OpenIncident, now: Date): boolean {
  return incident.kind === "reference" && now.getTime() - incident.lastFailureAt.getTime() >= QUIET_CLOSE_MS;
}

const STEP_LABELS: Record<string, string> = {
  token: "pedido de acesso",
  find_charge: "consulta de cobranças",
  get_charge: "consulta de cobranças",
  create_charge: "criação da referência",
};

/** Ex.: «consulta de cobranças, HTTP 401». */
export function failureLabel(failure: ProviderFailure): string {
  if (failure.step === "reference_missing") return "a cobrança foi criada sem referência";
  const step = STEP_LABELS[failure.step ?? ""] ?? "pedido à EasyPay";
  return failure.status === null ? `${step}, sem resposta` : `${step}, HTTP ${failure.status}`;
}

const DAY_MONTH = new Intl.DateTimeFormat("pt-PT", { timeZone: "Africa/Luanda", day: "numeric", month: "long" });
const HOUR_MINUTE = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Luanda", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** «as 6h12 de 24 de Dezembro» (desde) ou «às 6h12 de 24 de Dezembro» (a); à 1h, no singular. Hora de Luanda. */
export function luandaMoment(moment: Date, preposition: "desde" | "a"): string {
  const [hour, minute] = HOUR_MINUTE.format(moment).split(":");
  const article = preposition === "a" ? (Number(hour) === 1 ? "à" : "às") : Number(hour) === 1 ? "a" : "as";
  const date = DAY_MONTH.format(moment).replace(/ de (\p{L})/u, (_, letter: string) => ` de ${letter.toUpperCase()}`);
  return `${article} ${Number(hour)}h${minute} de ${date}`;
}

/** O que se passa, numa frase (email e backoffice). */
export function incidentSentence(kind: IncidentKind, failure: ProviderFailure, startedAt: Date): string {
  const since = `desde ${luandaMoment(startedAt, "desde")}`;
  if (kind === "reference") return `A EasyPay não está a gerar as referências pedidas pelos clientes ${since}.`;
  return failure.status === null
    ? `A EasyPay não está a responder aos nossos pedidos ${since}.`
    : `A EasyPay está a recusar os nossos pedidos ${since}.`;
}

export type AlertMessage = { subject: string; paragraphs: string[] };

export function alertMessage(which: "opened" | "reminder", incident: { kind: IncidentKind; startedAt: Date; failure: ProviderFailure }): AlertMessage {
  return {
    subject: which === "opened" ? "Os pagamentos estão a falhar" : "Os pagamentos continuam a falhar",
    paragraphs: [
      incidentSentence(incident.kind, incident.failure, incident.startedAt),
      "Enquanto durar, os clientes não conseguem gerar referências para pagar um plano. Nenhum pagamento é dado como feito por engano.",
      `Erro: ${failureLabel(incident.failure)}.`,
    ],
  };
}

export function recoveredMessage(incident: { startedAt: Date }, closedAt: Date): AlertMessage {
  return {
    subject: "Os pagamentos voltaram a funcionar",
    paragraphs: [
      `A EasyPay voltou a aceitar os nossos pedidos ${luandaMoment(closedAt, "a")}. A falha começou ${luandaMoment(incident.startedAt, "a")}.`,
      "Os clientes que não conseguiram gerar a referência podem tentar outra vez.",
    ],
  };
}
