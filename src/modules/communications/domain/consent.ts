/**
 * Consentimentos de comunicação (docs/consolidacao/05 §5 e §6). Puro, sem I/O.
 * Textos escritos a partir da Lei n.º 22/11 (art. 5.º, al. a): consentimento livre, específico, explícito e
 * informado; art. 19.º: consentimento expresso para publicidade por email e recusa gratuita a qualquer
 * momento; art. 25.º: informação na recolha). Continuam provisórios até à revisão do jurista (J-06) e à
 * política de privacidade (J-08). Cada evento guarda a versão do texto que a pessoa viu, para a prova
 * sobreviver a mudanças. Nada disto envia mensagens a ninguém.
 */
export const CONSENT_PURPOSES = ["commercial", "newsletter"] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];
/**
 * Origem de cada evento: o registo, a página de preferências, ou o webhook da Brevo (saída pelo link ou queixa de
 * spam num email comercial, docs/brevo.md B1). A origem da Brevo só grava «não».
 */
export type ConsentSource = "sign_up" | "preferences" | "brevo_webhook";
export type ConsentChoices = Record<ConsentPurpose, boolean>;

/** Muda sempre que um texto abaixo mudar. */
export const CONSENT_TEXT_VERSION = "2026-11-03-lei-22-11-rev1";

/**
 * Versões do texto cujo «sim» ainda vale, por finalidade. Um texto novo exige que a pessoa volte a
 * marcar, a não ser que o jurista confirme que a mudança não altera o que foi autorizado; só então a
 * versão anterior entra aqui. Por omissão, só a versão actual.
 */
export const ACCEPTED_CONSENT_VERSIONS: Record<ConsentPurpose, readonly string[]> = {
  commercial: [CONSENT_TEXT_VERSION],
  newsletter: [CONSENT_TEXT_VERSION],
};

/** Uma caixa por finalidade, nunca juntas: cada uma é uma autorização à parte. */
export const CONSENT_TEXTS: Record<ConsentPurpose, string> = {
  commercial: "Aceito receber do VN INVOICE, por email, ofertas, promoções e informação sobre planos.",
  newsletter: "Aceito receber do VN INVOICE, por email, a newsletter com novidades do produto, dicas e alterações legais explicadas.",
};

/** Informação dada junto das caixas, no registo e em «A minha conta» (art. 19.º, n.º 4, e art. 25.º). */
export const CONSENT_NOTICE =
  "É opcional e não muda nada na sua conta. Usamos o seu email só para o que marcar. Pode retirar a autorização quando quiser, sem custos e sem dar razões, em «A minha conta» ou no link que vai em cada um destes emails. Os emails da conta, como a confirmação e a nova senha, chegam sempre.";

/** Só um `true` explícito conta como consentimento; tudo o resto é «não» (caixas por marcar). */
export function parseConsentChoices(value: unknown): ConsentChoices {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return { commercial: v.commercial === true, newsletter: v.newsletter === true };
}

export type ConsentEventInput = { purpose: ConsentPurpose; value: boolean; source: ConsentSource; textVersion: string };

/**
 * Eventos a gravar. No registo ficam as duas escolhas (também o «não»); nas preferências, só o que mudou.
 */
export function consentEvents(source: ConsentSource, next: ConsentChoices, previous?: ConsentChoices): ConsentEventInput[] {
  return CONSENT_PURPOSES.filter((p) => source === "sign_up" || !previous || previous[p] !== next[p]).map((purpose) => ({
    purpose,
    value: next[purpose],
    source,
    textVersion: CONSENT_TEXT_VERSION,
  }));
}

/** O último evento gravado para uma finalidade (o «sim» ou «não» mais recente e o texto que a pessoa viu). */
export type LatestConsent = { value: boolean; textVersion: string };

export type EffectiveConsents = { choices: ConsentChoices; needsRenewal: ConsentPurpose[] };

/**
 * O que vale hoje: um «sim» só conta se o último evento for esse «sim», dado a um texto ainda aceite.
 * Um «sim» a um texto antigo passa a «não» e a pessoa é convidada a renovar; nada se envia entretanto.
 */
export function effectiveConsents(
  stored: ConsentChoices,
  latest: Partial<Record<ConsentPurpose, LatestConsent>>,
  accepted: Record<ConsentPurpose, readonly string[]> = ACCEPTED_CONSENT_VERSIONS,
): EffectiveConsents {
  const choices = { commercial: false, newsletter: false };
  const needsRenewal: ConsentPurpose[] = [];
  for (const purpose of CONSENT_PURPOSES) {
    if (!stored[purpose]) continue;
    const event = latest[purpose];
    if (event?.value === true && accepted[purpose].includes(event.textVersion)) choices[purpose] = true;
    else needsRenewal.push(purpose);
  }
  return { choices, needsRenewal };
}
