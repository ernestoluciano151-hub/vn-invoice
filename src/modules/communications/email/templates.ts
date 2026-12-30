/**
 * Modelos dos emails transaccionais da conta. Texto humano, sem travessões, com versão em texto simples.
 * Nunca incluem dados fiscais. Os links trazem tokens: não se registam em logs.
 *
 * Desenho «Eco-Suave Corporativa» (D-40), com a mesma moldura dos emails dos documentos (`layout.ts`):
 * aplicado aos emails do sistema a 13/12/2026, a pedido do responsável. Os textos não mudaram.
 */
import { DOC_COLORS as C } from "../../../lib/design/document-tokens.ts";
import { SITE_URL } from "../../../lib/seo.ts";
import { buttonHtml, EMAIL_LOGO_PATH, escapeHtml, FONT, PRODUCT, renderEmailShell } from "./layout.ts";

export { escapeHtml };

export type EmailContent = { subject: string; html: string; text: string };

/** Etiqueta no canto do email: diz logo de que assunto se trata. */
type EmailTag = "Conta" | "Segurança" | "Convite" | "Subscrição" | "Backoffice";

export function verificationEmail(input: { name: string; url: string }): EmailContent {
  return build({
    tag: "Conta",
    subject: `Confirme o seu email no ${PRODUCT}`,
    greeting: input.name,
    paragraphs: [
      `Falta só um passo para começar a usar o ${PRODUCT}. Confirme que este email é seu.`,
      "Se não criou uma conta, pode ignorar esta mensagem.",
    ],
    action: { label: "Confirmar email", url: input.url },
  });
}

export function resetPasswordEmail(input: { name: string; url: string }): EmailContent {
  return build({
    tag: "Segurança",
    subject: `Definir uma nova senha no ${PRODUCT}`,
    greeting: input.name,
    paragraphs: [
      "Recebemos um pedido para mudar a senha da sua conta. O link é válido durante pouco tempo e só pode ser usado uma vez.",
      "Se não foi você, ignore esta mensagem. A sua senha continua a mesma.",
    ],
    action: { label: "Definir nova senha", url: input.url },
  });
}

export function passwordChangedEmail(input: { name: string }): EmailContent {
  return build({
    tag: "Segurança",
    subject: `A sua senha do ${PRODUCT} foi alterada`,
    greeting: input.name,
    paragraphs: [
      "A senha da sua conta acabou de ser alterada e as outras sessões foram terminadas.",
      "Se não foi você, peça já uma nova senha na página de entrada e fale com o nosso suporte.",
    ],
  });
}

export function invitationEmail(input: { inviterName: string; companyName: string; url: string }): EmailContent {
  return build({
    tag: "Convite",
    subject: `Convite para a empresa ${input.companyName} no ${PRODUCT}`,
    paragraphs: [
      `${input.inviterName} enviou-lhe um convite para trabalhar na empresa ${input.companyName} no ${PRODUCT}.`,
      "O convite é válido durante 7 dias. Se não esperava este convite, pode ignorar esta mensagem.",
    ],
    action: { label: "Aceitar convite", url: input.url },
  });
}

/**
 * Alguém tentou abrir uma conta nova com o email ou o NIF de uma conta que já existe (D-26). Vai só para o
 * dono da conta, nunca para quem tentou. Sem o NIF nem o endereço de quem tentou; a data é a de Luanda.
 */
export function existingAccountAttemptEmail(input: {
  name: string;
  reason: "email" | "tax_id";
  when: string;
  twoFactorEnabled: boolean;
  accountUrl: string;
}): EmailContent {
  const what = input.reason === "email" ? "o seu email" : "o NIF da sua conta";
  return build({
    tag: "Segurança",
    subject: input.reason === "email" ? `Tentativa de abrir uma conta com o seu email no ${PRODUCT}` : `Tentativa de abrir uma conta com o NIF da sua conta no ${PRODUCT}`,
    greeting: input.name,
    paragraphs: [
      `Alguém tentou abrir uma conta nova no ${PRODUCT} com ${what}, a ${input.when} (hora de Luanda). Não foi criada nenhuma conta nova.`,
      "Se foi você, está tudo bem. Basta entrar na conta que já tem.",
      "Se não foi você, altere a sua senha em «A minha conta» por precaução.",
      ...(input.twoFactorEnabled
        ? []
        : ["A verificação em dois passos ainda não está activa na sua conta. Active-a também em «A minha conta»: assim, mesmo que alguém descubra a senha, não consegue entrar sem o código do seu telemóvel."]),
    ],
    action: { label: "Entrar na minha conta", url: input.accountUrl },
  });
}

/**
 * Avisos da subscrição à empresa (fim do trial). Os textos vêm do catálogo aprovado pelo responsável
 * (src/modules/subscriptions/domain/notice-messages.ts); o nome da empresa entra escapado.
 */
export function subscriptionNoticeEmail(input: { companyName: string; subject: string; paragraphs: readonly string[]; url: string }): EmailContent {
  const company = input.companyName.replace(/[\r\n]+/g, " ").trim() || "a sua empresa";
  return build({
    tag: "Subscrição",
    subject: input.subject.replaceAll("{empresa}", company),
    paragraphs: input.paragraphs.map((p) => p.replaceAll("{empresa}", company)),
    action: { label: "Ver a subscrição", url: input.url },
  });
}

/**
 * Equipa da plataforma (backoffice, D-33). O convite e a recuperação usam o mesmo link de definir a senha;
 * o texto muda conforme a conta já tem senha ou não.
 */
export function platformPasswordLinkEmail(input: { name: string; url: string; firstTime: boolean }): EmailContent {
  return build({
    tag: "Backoffice",
    subject: input.firstTime ? `Acesso à equipa do ${PRODUCT}` : `Nova senha do backoffice do ${PRODUCT}`,
    greeting: input.name,
    paragraphs: input.firstTime
      ? [
          `Foi criada uma conta para si no backoffice do ${PRODUCT}. Para começar, defina a sua senha.`,
          "Depois de entrar, vai activar a verificação em dois passos com uma aplicação autenticadora no telemóvel. Sem ela não tem acesso.",
          "O link vale 24 horas e só pode ser usado uma vez. Se não esperava este email, ignore-o.",
        ]
      : [
          "Recebemos um pedido para definir uma nova senha da sua conta do backoffice. O link vale 24 horas e só pode ser usado uma vez.",
          "Se não foi você, ignore esta mensagem e avise o administrador da plataforma.",
        ],
    action: { label: "Definir a senha", url: input.url },
  });
}

export function platformPasswordChangedEmail(input: { name: string }): EmailContent {
  return build({
    tag: "Backoffice",
    subject: `A sua senha do backoffice do ${PRODUCT} foi alterada`,
    greeting: input.name,
    paragraphs: [
      "A senha da sua conta do backoffice acabou de ser alterada e as sessões abertas foram terminadas.",
      "Se não foi você, avise já o administrador da plataforma.",
    ],
  });
}

/** Aviso à equipa sobre um serviço externo (docs/infra/plano-alerta-pagamentos.md). Só para contas do backoffice. */
export function platformAlertEmail(input: { subject: string; paragraphs: readonly string[]; url: string }): EmailContent {
  return build({ tag: "Backoffice", subject: input.subject, paragraphs: [...input.paragraphs], action: { label: "Ver no backoffice", url: input.url } });
}

function build(input: {
  tag: EmailTag;
  subject: string;
  greeting?: string;
  paragraphs: string[];
  action?: { label: string; url: string };
}): EmailContent {
  const e = escapeHtml;
  const hello = input.greeting ? `Olá ${input.greeting},` : "Olá,";
  const paragraph = `margin:0 0 12px;font-size:14px;line-height:22px;color:${C.muted};`;
  const url = input.action ? linkUrl(input.action.url) : null;
  const html = renderEmailShell({
    subject: input.subject,
    preheader: input.paragraphs[0] ?? input.subject,
    logoUrl: `${SITE_URL}${EMAIL_LOGO_PATH}`,
    tag: input.tag,
    rows: [
      `<tr><td class="vn-pad" style="padding:0 32px ${url ? "8px" : "28px"};${FONT}color:${C.ink};">`,
      `<p style="margin:0 0 12px;font-size:16px;font-weight:600;">${e(hello)}</p>`,
      ...input.paragraphs.map((p) => `<p style="${paragraph}">${e(p)}</p>`),
      `</td></tr>`,
      input.action && url
        ? `<tr><td class="vn-pad" style="padding:12px 32px 28px;" align="center">${buttonHtml(input.action.label, url)}` +
          `<p style="margin:16px 0 0;${FONT}font-size:12px;line-height:18px;color:${C.subtle};text-align:left;">Se o botão não abrir, copie este endereço para o navegador:<br><span style="word-break:break-all;">${e(url)}</span></p></td></tr>`
        : "",
    ],
    footer: [
      `<p style="margin:0;font-size:13px;line-height:20px;color:${C.muted};">Versão de Negócios · ${PRODUCT}</p>`,
      `<p style="margin:8px 0 0;font-size:12px;line-height:18px;color:${C.subtle};">Mensagem automática do ${PRODUCT}.</p>`,
    ].join(""),
  });
  const text = [hello, "", ...input.paragraphs, ...(input.action ? ["", `${input.action.label}: ${input.action.url}`] : [])].join("\n");
  return { subject: input.subject, html, text };
}

/** Só links http(s): nada de javascript: ou data: num email. Devolve o endereço normalizado, por escapar. */
function linkUrl(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Link de email inválido.");
  return parsed.toString();
}
