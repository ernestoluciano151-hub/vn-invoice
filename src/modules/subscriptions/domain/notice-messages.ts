/**
 * Textos dos avisos por email (doc. 04 §5 e §6). Só saem depois de aprovados pelo responsável: um texto novo
 * nasce com `approved: false` e, até lá, o aviso fica por enviar (a faixa da app aparece na mesma).
 * Os 11 textos abaixo foram aprovados tal como estão pelo responsável a 05/12/2026. Mudar um texto aprovado
 * pede nova aprovação: volta a `approved: false` até lá.
 * `{empresa}` é substituído pelo nome da empresa. A ideia de todos: regularizar a tempo para a conta não pausar.
 */
import type { RenewalNoticeKind, TrialNoticeKind } from "./notices.ts";

export type NoticeMessage = { subject: string; paragraphs: readonly string[]; approved: boolean };
export type NoticeKind = TrialNoticeKind | RenewalNoticeKind;

const PAUSE =
  "Se a conta pausar, os seus dados ficam guardados, mas tudo o resto pára até regularizar: emitir, consultar, descarregar e exportar documentos, clientes, artigos, configurações e utilizadores.";

export const NOTICE_MESSAGES: Record<NoticeKind, NoticeMessage> = {
  trial_ends_in_15: {
    subject: "Faltam 15 dias do período de experiência de {empresa}",
    paragraphs: [
      "O período de experiência de {empresa} no VN INVOICE termina daqui a 15 dias.",
      "Escolha já o plano que serve a sua empresa para a conta não pausar. Pode pagar por referência no Multicaixa Express ou num ATM.",
    ],
    approved: true,
  },
  trial_ends_in_7: {
    subject: "Falta uma semana do período de experiência de {empresa}",
    paragraphs: ["O período de experiência de {empresa} no VN INVOICE termina daqui a 7 dias.", "Escolha o seu plano para a conta não pausar.", PAUSE],
    approved: true,
  },
  trial_ends_in_3: {
    subject: "Faltam 3 dias do período de experiência de {empresa}",
    paragraphs: ["O período de experiência de {empresa} no VN INVOICE termina daqui a 3 dias.", "Escolha o seu plano para a conta não pausar.", PAUSE],
    approved: true,
  },
  trial_ends_in_1: {
    subject: "O período de experiência de {empresa} termina amanhã",
    paragraphs: ["O período de experiência de {empresa} no VN INVOICE termina amanhã.", "Escolha hoje o seu plano para a conta não pausar."],
    approved: true,
  },
  trial_ended: {
    subject: "A conta de {empresa} está pausada",
    paragraphs: [
      "O período de experiência de {empresa} no VN INVOICE terminou e a conta ficou pausada.",
      "Os seus dados ficam guardados, mas a conta inteira fica parada, incluindo consultar, descarregar e exportar. Para retomar, escolha um plano.",
    ],
    approved: true,
  },
  renewal_ends_in_15: {
    subject: "A subscrição de {empresa} termina daqui a 15 dias",
    paragraphs: [
      "O período pago da subscrição de {empresa} no VN INVOICE termina daqui a 15 dias.",
      "Renove a tempo para a conta não pausar. Pode pagar por referência no Multicaixa Express ou num ATM, e pagar antes do fim não lhe faz perder dias.",
    ],
    approved: true,
  },
  renewal_ends_in_7: {
    subject: "A subscrição de {empresa} termina daqui a uma semana",
    paragraphs: ["O período pago da subscrição de {empresa} no VN INVOICE termina daqui a 7 dias.", "Renove a tempo para a conta não pausar.", PAUSE],
    approved: true,
  },
  renewal_ends_in_3: {
    subject: "A subscrição de {empresa} termina daqui a 3 dias",
    paragraphs: ["O período pago da subscrição de {empresa} no VN INVOICE termina daqui a 3 dias.", "Renove a tempo para a conta não pausar.", PAUSE],
    approved: true,
  },
  renewal_ends_in_1: {
    subject: "A subscrição de {empresa} termina amanhã",
    paragraphs: ["O período pago da subscrição de {empresa} no VN INVOICE termina amanhã.", "Renove hoje para a conta não pausar."],
    approved: true,
  },
  renewal_past_due: {
    subject: "A subscrição de {empresa} está por renovar",
    paragraphs: [
      "O período pago da subscrição de {empresa} no VN INVOICE terminou e a conta fica pausada até ser renovada.",
      "Renove a subscrição para continuar a trabalhar.",
    ],
    approved: true,
  },
  renewal_paused: {
    subject: "A conta de {empresa} está pausada",
    paragraphs: [
      "A subscrição de {empresa} no VN INVOICE não foi renovada e a conta ficou pausada.",
      "Os seus dados ficam guardados, mas a conta inteira fica parada, incluindo consultar, descarregar e exportar. Para retomar, renove a subscrição.",
    ],
    approved: true,
  },
};
