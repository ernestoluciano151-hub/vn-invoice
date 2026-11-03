/**
 * Modelos dos emails transaccionais da conta. Texto humano, sem travessões, com versão em texto simples.
 * Nunca incluem dados fiscais. Os links trazem tokens: não se registam em logs.
 */
export type EmailContent = { subject: string; html: string; text: string };

const PRODUCT = "VN INVOICE";

export function verificationEmail(input: { name: string; url: string }): EmailContent {
  return build({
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
    subject: `Convite para a empresa ${input.companyName} no ${PRODUCT}`,
    paragraphs: [
      `${input.inviterName} enviou-lhe um convite para trabalhar na empresa ${input.companyName} no ${PRODUCT}.`,
      "O convite é válido durante 7 dias. Se não esperava este convite, pode ignorar esta mensagem.",
    ],
    action: { label: "Aceitar convite", url: input.url },
  });
}

/**
 * Envio de um documento ao cliente da empresa, com o PDF original em anexo. A mensagem opcional é escrita
 * por quem envia e vai como texto (escapada); o assunto não aceita quebras de linha.
 */
export function documentEmail(input: { companyName: string; documentLabel: string; number: string; total: string; message?: string }): EmailContent {
  const oneLine = (v: string) => v.replace(/[\r\n]+/g, " ").trim();
  const company = oneLine(input.companyName) || "a empresa";
  const label = oneLine(input.documentLabel);
  const message = input.message?.trim();
  return build({
    subject: `${label} ${oneLine(input.number)} de ${company}`,
    paragraphs: [
      `Segue em anexo o documento ${label} ${oneLine(input.number)}, de ${company}, no valor de ${input.total}.`,
      ...(message ? [message] : []),
      `Este email foi enviado por ${company} através do ${PRODUCT}. Para qualquer questão sobre o documento, responda a esta mensagem.`,
    ],
  });
}

function build(input: {
  subject: string;
  greeting?: string;
  paragraphs: string[];
  action?: { label: string; url: string };
}): EmailContent {
  const hello = input.greeting ? `Olá ${input.greeting},` : "Olá,";
  const html = [
    `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a">`,
    `<p style="font-size:18px;font-weight:700;margin:0 0 16px">${PRODUCT}</p>`,
    `<p>${escapeHtml(hello)}</p>`,
    ...input.paragraphs.map((p) => `<p style="line-height:1.5">${escapeHtml(p)}</p>`),
    input.action
      ? `<p style="margin:24px 0"><a href="${escapeAttr(input.action.url)}" style="background:#2563eb;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700">${escapeHtml(input.action.label)}</a></p>` +
        `<p style="font-size:12px;color:#64748b">Se o botão não abrir, copie este endereço: ${escapeHtml(input.action.url)}</p>`
      : "",
    `<p style="font-size:12px;color:#64748b;margin-top:32px">Versão de Negócios · ${PRODUCT}</p>`,
    `</div>`,
  ].join("");
  const text = [hello, "", ...input.paragraphs, ...(input.action ? ["", `${input.action.label}: ${input.action.url}`] : [])].join("\n");
  return { subject: input.subject, html, text };
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function escapeAttr(url: string): string {
  // Só links http(s): nada de javascript: ou data: num email.
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Link de email inválido.");
  return escapeHtml(parsed.toString());
}
