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
import { DOC_COLORS as C, DOC_RADIUS } from "../../../lib/design/document-tokens.ts";
import { buttonHtml, escapeHtml, FONT, httpsUrl, LABEL_STYLE, PRODUCT, renderEmailShell } from "./layout.ts";
import type { EmailContent } from "./templates.ts";

export { httpsUrl };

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

const MESSAGE_MAX = 2000;

function oneLine(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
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

function messageHtml(message: string): string {
  return escapeHtml(message).replace(/\r?\n/g, "<br>");
}

export function renderTransactionalEmail(data: TransactionalEmailData): EmailContent {
  const copy = copyFor(data);
  const company = oneLine(data.issuer.name) || "a empresa";
  const customer = data.customerName ? oneLine(data.customerName) : "";
  const greeting = customer ? `Exmo.(s) Sr.(s) ${customer},` : "Bom dia,";
  const message = data.message?.trim().slice(0, MESSAGE_MAX) ?? "";
  const action = data.action ? { label: oneLine(data.action.label), url: httpsUrl(data.action.url) } : null;
  if (data.action && !action?.url) throw new Error("O botão do email só aceita links https.");
  const banks = data.issuer.bankAccounts.filter((b) => b.value.trim());
  const footerLine = `Este email foi enviado por ${company} através do ${PRODUCT}. Para qualquer questão sobre o documento, responda a esta mensagem.`;
  const font = FONT;
  const label = LABEL_STYLE;
  const e = escapeHtml;

  const dates: [string, string][] = [[data.kind === "receipt" ? "Data do recibo" : "Data de emissão", data.document.issueDate]];
  if (data.document.dueDate && data.kind !== "receipt") dates.push([data.document.dueLabel ?? "Vencimento", data.document.dueDate]);

  const html = renderEmailShell({
    subject: copy.subject,
    preheader: copy.preheader,
    logoUrl: data.logoUrl,
    tag: `${oneLine(data.document.label)} ${oneLine(data.document.number)}`,
    rows: [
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
    ],
    // Dados bancários e emitente.
    footer: [
      banks.length ? `<p style="margin:0 0 6px;${label}color:${C.inkSoft};">Dados bancários</p>` : "",
      ...banks.map((b) => `<p style="margin:0 0 4px;font-size:13px;line-height:20px;color:${C.muted};">${e(oneLine(b.label))}: <span style="color:${C.ink};">${e(oneLine(b.value))}</span></p>`),
      `<p style="margin:${banks.length ? "10px" : "0"} 0 0;font-size:13px;line-height:20px;color:${C.muted};">${e(company)}${data.issuer.taxId.trim() ? ` · NIF <span style="color:${C.ink};">${e(oneLine(data.issuer.taxId))}</span>` : ""}</p>`,
      `<p style="margin:12px 0 0;font-size:12px;line-height:18px;color:${C.subtle};">${e(footerLine)}</p>`,
    ].join(""),
  });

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
