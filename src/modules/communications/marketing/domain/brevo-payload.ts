/**
 * Corpos dos pedidos à API v3 da Brevo. Puro, sem I/O. Campos confirmados na documentação oficial (consultada a
 * 04/12/2026, registo no doc. 05 §4):
 * - «Create a contact» (POST /v3/contacts): `email`, `attributes`, `listIds`, `updateEnabled`
 *   (https://developers.brevo.com/reference/create-contact);
 * - «Create an event» (POST /v3/events): `event_name`, `identifiers.email_id`
 *   (https://developers.brevo.com/reference/create-event).
 *
 * Os atributos têm de existir antes na conta da Brevo («The attributes must already exist in your account»): os
 * nomes abaixo criam-se na etapa B2, como atributos de texto. Hipótese a confirmar nesse dia: FIRSTNAME já existe
 * por omissão numa conta nova; os outros três não.
 */
import { minimalContact, type MarketingContact, type MarketingEventName } from "./sync.ts";

export const BREVO_ATTRIBUTES = {
  firstName: "FIRSTNAME",
  companyName: "COMPANY_NAME",
  plan: "PLAN",
  subscriptionStatus: "SUBSCRIPTION_STATUS",
} as const;

export type BrevoContactBody = {
  email: string;
  attributes: Record<(typeof BREVO_ATTRIBUTES)[keyof typeof BREVO_ATTRIBUTES], string>;
  listIds: number[];
  updateEnabled: true;
};

/** Cria ou actualiza o contacto e põe-no na lista comercial. Só os cinco dados permitidos. */
export function brevoContactBody(contact: MarketingContact, listId: number): BrevoContactBody {
  const c = minimalContact(contact);
  return {
    email: c.email,
    attributes: {
      [BREVO_ATTRIBUTES.firstName]: c.firstName,
      [BREVO_ATTRIBUTES.companyName]: c.companyName,
      [BREVO_ATTRIBUTES.plan]: c.plan,
      [BREVO_ATTRIBUTES.subscriptionStatus]: c.subscriptionStatus,
    } as BrevoContactBody["attributes"],
    listIds: [listId],
    updateEnabled: true,
  };
}

export type BrevoEventBody = { event_name: MarketingEventName; identifiers: { email_id: string } };

/** Evento sem propriedades: o nome chega para as automações; nada de valores nem de documentos. */
export function brevoEventBody(email: string, name: MarketingEventName): BrevoEventBody {
  return { event_name: name, identifiers: { email_id: email.trim().toLowerCase() } };
}

/** Caminho do contacto pelo email («identifier» com o email codificado e `identifierType=email_id`). */
export function brevoContactPath(email: string): string {
  return `/contacts/${encodeURIComponent(email.trim().toLowerCase())}?identifierType=email_id`;
}
