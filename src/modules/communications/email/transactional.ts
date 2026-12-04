/**
 * Email dos documentos ao cliente da empresa: desenho «Eco-Suave Corporativa», proposta 2, aprovado pelo
 * responsável a 03/12/2026. Três variantes:
 * - `invoice`: um documento emitido (factura, pró-forma, notas…), com o PDF original em anexo;
 * - `receipt`: o recibo de um pagamento, com o PDF em anexo;
 * - `reminder`: lembrete de um documento em aberto. Só o modelo: nada no produto o envia ainda.
 *
 * Feito só com tabelas e estilos em linha (Outlook, Gmail, Apple Mail), com texto de pré-visualização,
 * versão em texto simples e tudo o que vem de fora escapado. Sem botão de descarga nem link para portal
 * (decisão de 03/12/2026): o PDF segue em anexo. O botão (`action`) fica pronto, com a versão VML para o
 * Outlook, para quando houver um link assinado. Nada de dados fiscais além dos do próprio documento.
 *
 * Os valores e as datas chegam já formatados por quem chama («300.000,00 Kz», «20/11/2026»).
 */
import { DOC_COLORS as C, DOC_RADIUS, EMAIL_FONT_STACK, EMAIL_WIDTH } from "../../../lib/design/document-tokens.ts";
import type { EmailContent } from "./templates.ts";
import { escapeHtml } from "./templates.ts";

export type TransactionalEmailKind = "invoice" | "receipt" | "reminder";

export type TransactionalEmailData = {
  kind: TransactionalEmailKind;
  /** Empresa que emite e envia (dados da emissão). */
  issuer: {
    name: string;
    taxId: string;
    /** Contas para pagamento, já com o nome do tipo («IBAN»). */
    bankAccounts: readonly { label: string; value: string }[];
  };
  customerName?: string;
  document: {
    /** «Factura», «Recibo», «Nota de crédito»… */
    label: string;
    number: string;
    /** Data do documento, já formatada. */
    issueDate: string;
    /** Vencimento ou validade, já formatado; sem ele a linha não aparece. */
    dueDate?: string;
    /** «Vencimento» ou «Válido até». */
    dueLabel?: string;
    /** Total do documento (no recibo, o valor recebido), já formatado. */
    total: string;
  };
  /** Só no lembrete. */
  reminder?: {
    /** Valor ainda por pagar, já formatado. */
    openAmount: string;
    /** O vencimento já passou. */
    overdue: boolean;
  };
  /** Mensagem escrita por quem envia (vai como texto). */
  message?: string;
  /** Logótipo do VN INVOICE em PNG, por endereço https absoluto; sem https não aparece. */
  logoUrl?: string;
  /** Botão opcional (link https). Nenhuma variante o usa hoje. */
  action?: { label: string; url: string };
};

const PRODUCT = "VN INVOICE";
const MESSAGE_MAX = 2000;

function oneLine(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
}

/** Só endereços https: nada de javascript:, data: ou http num email. */
export function httpsUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

type Copy = { subject: string; preheader: string; intro: string[]; statusLabel: string; amountLabel: string; amount: string };

function copyFor(data: TransactionalEmailData): Copy {
  const company = oneLine(data.issuer.name) || "a empresa";
  const label = oneLine(data.document.label);
  const number = oneLine(data.document.number);
  const doc = `${label} ${number}`;
  const due = data.document.dueDate ? oneLine(data.document.dueDate) : null;
  switch (data.kind) {
    case "invoice":
      return {
        subject: `${doc} de ${company}`,
        preheader: `${doc} no valor de ${data.document.total}${due ? `, ${(data.document.dueLabel ?? "vencimento").toLowerCase()} ${due}` : ""}. O PDF segue em anexo.`,
        intro: [`Segue em anexo o documento ${doc}, de ${company}, no valor de ${data.document.total}.`],
        statusLabel: "PDF em anexo",
        amountLabel: "Valor total",
        amount: data.document.total,
      };
    case "receipt":
      return {
        subject: `Recibo ${number} de ${company}`,
        preheader: `Recebemos ${data.document.total}. O recibo ${number} segue em anexo.`,
        intro: [`Obrigado pelo pagamento. Segue em anexo o recibo ${number}, de ${company}, no valor de ${data.document.total}.`],
        statusLabel: "Pagamento recebido",
        amountLabel: "Valor recebido",
        amount: data.document.total,
      };
    case "reminder": {
      const open = data.reminder?.openAmount ?? data.document.total;
      const overdue = data.reminder?.overdue ?? false;
      const when = due ? (overdue ? `venceu a ${due}` : `vence a ${due}`) : overdue ? "já venceu" : "está por pagar";
      return {
        subject: overdue ? `Pagamento em atraso: ${doc} de ${company}` : `Lembrete: ${doc} de ${company}`,
        preheader: `Falta pagar ${open} do documento ${doc}.`,
        intro: [
          `Lembramos que o documento ${doc}, de ${company}, ${when} e tem ${open} por pagar.`,
          "Se o pagamento já foi feito, ignore esta mensagem. Obrigado.",
        ],
        statusLabel: overdue ? "Em atraso" : "Por pagar",
        amountLabel: "Valor em aberto",
        amount: open,
      };
    }
  }
}

/** Botão à prova do Outlook: VML para o Word do Outlook, `<a>` em tabela para os restantes. */
function buttonHtml(label: string, url: string): string {
  const href = escapeHtml(url);
  const text = escapeHtml(label);
  return [
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td align="center">`,
    `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:44px;v-text-anchor:middle;width:260px;" arcsize="10%" stroke="f" fillcolor="${C.accent}"><w:anchorlock/><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:15px;font-weight:bold;">${text}</center></v:roundrect><![endif]-->`,
    `<!--[if !mso]><!-- --><a href="${href}" style="background-color:${C.accent};border-radius:${DOC_RADIUS}px;color:#ffffff;display:inline-block;font-family:${EMAIL_FONT_STACK};font-size:15px;font-weight:700;line-height:44px;text-align:center;text-decoration:none;width:260px;-webkit-text-size-adjust:none;mso-hide:all;">${text}</a><!--<![endif]-->`,
    `</td></tr></table>`,
  ].join("");
}

function messageHtml(message: string): string {
  return escapeHtml(message).replace(/\r?\n/g, "<br>");
}

export function renderTransactionalEmail(data: TransactionalEmailData): EmailContent {
  const copy = copyFor(data);
  const company = oneLine(data.issuer.name) || "a empresa";
  const customer = data.customerName ? oneLine(data.customerName) : "";
  const greeting = customer ? `Exmo.(s) Sr.(s) ${customer},` : "Bom dia,";
  const message = data.message?.trim().slice(0, MESSAGE_MAX) ?? "";
  const logo = httpsUrl(data.logoUrl);
  const action = data.action ? { label: oneLine(data.action.label), url: httpsUrl(data.action.url) } : null;
  if (data.action && !action?.url) throw new Error("O botão do email só aceita links https.");
  const banks = data.issuer.bankAccounts.filter((b) => b.value.trim());
  const footerLine = `Este email foi enviado por ${company} através do ${PRODUCT}. Para qualquer questão sobre o documento, responda a esta mensagem.`;
  const font = `font-family:${EMAIL_FONT_STACK};`;
  const label = `${font}font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${C.subtle};`;
  const e = escapeHtml;

  const dates: [string, string][] = [[data.kind === "receipt" ? "Data do recibo" : "Data de emissão", data.document.issueDate]];
  if (data.document.dueDate && data.kind !== "receipt") dates.push([data.document.dueLabel ?? "Vencimento", data.document.dueDate]);

  const html = [
    `<!DOCTYPE html>`,
    `<html lang="pt" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">`,
    `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="X-UA-Compatible" content="IE=edge">`,
    `<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${e(copy.subject)}</title>`,
    `<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->`,
    `<style>@media only screen and (max-width:620px){.vn-card{width:100%!important}.vn-pad{padding-left:20px!important;padding-right:20px!important}.vn-amount{font-size:24px!important}}</style>`,
    `</head>`,
    `<body style="margin:0;padding:0;background-color:${C.panel};-webkit-text-size-adjust:100%;">`,
    // Texto de pré-visualização (aparece na lista de emails), escondido no corpo.
    `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.panel};opacity:0;">${e(copy.preheader)}${"&#8204;&nbsp;".repeat(40)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${C.panel};"><tr><td align="center" style="padding:24px 12px;">`,
    `<table role="presentation" class="vn-card" width="${EMAIL_WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${EMAIL_WIDTH}px;max-width:100%;background-color:${C.paper};border:1px solid ${C.line};border-radius:8px;">`,
    // Filete azul no topo.
    `<tr><td height="4" style="height:4px;line-height:4px;font-size:0;background-color:${C.accent};border-radius:8px 8px 0 0;">&nbsp;</td></tr>`,
    // Cabeçalho: marca do produto e etiqueta do documento.
    `<tr><td class="vn-pad" style="padding:28px 32px 20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`,
    `<td valign="middle" style="${font}font-size:18px;font-weight:700;color:${C.ink};">`,
    logo
      ? `<img src="${e(logo)}" width="28" height="28" alt="" style="display:inline-block;vertical-align:middle;border:0;outline:none;width:28px;height:28px;border-radius:${DOC_RADIUS}px;">&nbsp;&nbsp;`
      : "",
    `<span style="vertical-align:middle;">${PRODUCT}</span></td>`,
    `<td valign="middle" align="right"><span style="${label}display:inline-block;padding:4px 10px;border-radius:999px;background-color:${C.panelStrong};color:${C.accent};">${e(`${oneLine(data.document.label)} ${oneLine(data.document.number)}`)}</span></td>`,
    `</tr></table></td></tr>`,
    // Saudação e texto.
    `<tr><td class="vn-pad" style="padding:0 32px 20px;${font}color:${C.ink};">`,
    `<p style="margin:0 0 12px;font-size:16px;font-weight:600;">${e(greeting)}</p>`,
    ...copy.intro.map((p) => `<p style="margin:0 0 12px;font-size:14px;line-height:22px;color:${C.muted};">${e(p)}</p>`),
    message
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 0;"><tr><td style="border-left:3px solid ${C.lineStrong};padding:4px 0 4px 12px;font-size:14px;line-height:22px;color:${C.ink};${font}">${messageHtml(message)}</td></tr></table>`
      : "",
    `</td></tr>`,
    // Resumo do documento.
    `<tr><td class="vn-pad" style="padding:0 32px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${C.panel};border:1px solid ${C.line};border-radius:8px;"><tr>`,
    `<td width="4" style="width:4px;background-color:${C.accent};border-radius:8px 0 0 8px;font-size:0;line-height:0;">&nbsp;</td>`,
    `<td style="padding:20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">`,
    `<tr><td valign="top" style="padding-bottom:12px;"><span style="${label}">${e(oneLine(data.document.label))} n.º</span><br><span style="${font}font-size:18px;font-weight:600;color:${C.ink};">${e(oneLine(data.document.number))}</span></td>`,
    `<td valign="top" align="right" style="padding-bottom:12px;"><span style="${font}display:inline-block;font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px;background-color:${C.paper};border:1px solid ${C.line};color:${data.kind === "reminder" && data.reminder?.overdue ? C.danger : C.accent};">${e(copy.statusLabel)}</span></td></tr>`,
    `<tr>${dates.map(([l, v], i) => `<td valign="top" ${i === 1 ? 'align="right"' : ""} style="padding:4px 0 12px;"><span style="${label}">${e(l)}</span><br><span style="${font}font-size:14px;color:${C.ink};">${e(oneLine(v))}</span></td>`).join("")}${dates.length === 1 ? "<td></td>" : ""}</tr>`,
    `<tr><td colspan="2" style="padding-top:4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${C.paper};border:1px solid ${C.line};border-radius:${DOC_RADIUS}px;"><tr>`,
    `<td style="padding:14px 16px;${font}font-size:13px;font-weight:600;color:${C.subtle};">${e(copy.amountLabel)}</td>`,
    `<td align="right" class="vn-amount" style="padding:14px 16px;${font}font-size:26px;font-weight:700;color:${C.ink};white-space:nowrap;">${e(copy.amount)}</td>`,
    `</tr></table></td></tr>`,
    `</table></td></tr></table></td></tr>`,
    action?.url ? `<tr><td class="vn-pad" style="padding:0 32px 28px;" align="center">${buttonHtml(action.label, action.url)}</td></tr>` : "",
    // Dados bancários e emitente.
    `<tr><td class="vn-pad" style="padding:20px 32px;background-color:${C.panelStrong};border-radius:0 0 8px 8px;${font}">`,
    banks.length ? `<p style="margin:0 0 6px;${label}color:${C.inkSoft};">Dados bancários</p>` : "",
    ...banks.map((b) => `<p style="margin:0 0 4px;font-size:13px;line-height:20px;color:${C.muted};">${e(oneLine(b.label))}: <span style="color:${C.ink};">${e(oneLine(b.value))}</span></p>`),
    `<p style="margin:${banks.length ? "10px" : "0"} 0 0;font-size:13px;line-height:20px;color:${C.muted};">${e(company)}${data.issuer.taxId.trim() ? ` · NIF <span style="color:${C.ink};">${e(oneLine(data.issuer.taxId))}</span>` : ""}</p>`,
    `<p style="margin:12px 0 0;font-size:12px;line-height:18px;color:${C.subtle};">${e(footerLine)}</p>`,
    `</td></tr>`,
    `</table>`,
    `</td></tr></table>`,
    `</body></html>`,
  ].join("");

  const text = [
    greeting,
    "",
    ...copy.intro,
    ...(message ? ["", message] : []),
    "",
    `${oneLine(data.document.label)} n.º ${oneLine(data.document.number)}`,
    ...dates.map(([l, v]) => `${l}: ${oneLine(v)}`),
    `${copy.amountLabel}: ${copy.amount}`,
    ...(action?.url ? ["", `${action.label}: ${action.url}`] : []),
    ...(banks.length ? ["", "Dados bancários", ...banks.map((b) => `${oneLine(b.label)}: ${oneLine(b.value)}`)] : []),
    "",
    `${company}${data.issuer.taxId.trim() ? ` · NIF ${oneLine(data.issuer.taxId)}` : ""}`,
    footerLine,
  ].join("\n");

  return { subject: oneLine(copy.subject), html, text };
}
