/**
 * Moldura comum dos emails no desenho «Eco-Suave Corporativa» (email proposta 2, aprovado pelo responsável a
 * 03/12/2026, D-40): fundo claro, cartão branco com filete azul no topo, marca do produto, uma etiqueta à direita
 * e um rodapé em painel claro. Usada pelos emails dos documentos (`transactional.ts`) e pelos emails do sistema
 * (`templates.ts`), para todos ficarem iguais.
 *
 * Só tabelas e estilos em linha (Outlook, Gmail, Apple Mail). Quem chama escapa o que vem de fora antes de o pôr
 * em `rows` ou `footer`; aqui escapa-se só o assunto, o texto de pré-visualização, a etiqueta e o logótipo.
 */
import { DOC_COLORS as C, DOC_RADIUS, EMAIL_FONT_STACK, EMAIL_WIDTH } from "../../../lib/design/document-tokens.ts";

export const PRODUCT = "VN INVOICE";

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Logótipo do produto servido pelo site (PNG, por https). */
export const EMAIL_LOGO_PATH = "/brand/vn-invoice-icon.png";

export const FONT = `font-family:${EMAIL_FONT_STACK};`;

/** Rótulo pequeno em maiúsculas. */
export const LABEL_STYLE = `${FONT}font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${C.subtle};`;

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

/** Botão à prova do Outlook: VML para o Word do Outlook, `<a>` em tabela para os restantes. */
export function buttonHtml(label: string, url: string): string {
  const href = escapeHtml(url);
  const text = escapeHtml(label);
  return [
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td align="center">`,
    `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:44px;v-text-anchor:middle;width:260px;" arcsize="10%" stroke="f" fillcolor="${C.accent}"><w:anchorlock/><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:15px;font-weight:bold;">${text}</center></v:roundrect><![endif]-->`,
    `<!--[if !mso]><!-- --><a href="${href}" style="background-color:${C.accent};border-radius:${DOC_RADIUS}px;color:#ffffff;display:inline-block;font-family:${EMAIL_FONT_STACK};font-size:15px;font-weight:700;line-height:44px;text-align:center;text-decoration:none;width:260px;-webkit-text-size-adjust:none;mso-hide:all;">${text}</a><!--<![endif]-->`,
    `</td></tr></table>`,
  ].join("");
}

export type EmailShellInput = {
  subject: string;
  /** Texto que aparece na lista de emails, ao lado do assunto. */
  preheader: string;
  /** Logótipo por https; sem https não aparece. */
  logoUrl?: string;
  /** Etiqueta à direita da marca («Factura FT 2026/1», «Segurança»). */
  tag: string;
  /** Linhas `<tr>` do corpo do cartão, já escapadas. */
  rows: string[];
  /** Conteúdo do rodapé (dentro de um `<td>`), já escapado. */
  footer: string;
};

export function renderEmailShell(input: EmailShellInput): string {
  const e = escapeHtml;
  const logo = httpsUrl(input.logoUrl);
  return [
    `<!DOCTYPE html>`,
    `<html lang="pt" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">`,
    `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="X-UA-Compatible" content="IE=edge">`,
    `<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${e(input.subject)}</title>`,
    `<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->`,
    `<style>@media only screen and (max-width:620px){.vn-card{width:100%!important}.vn-pad{padding-left:20px!important;padding-right:20px!important}.vn-amount{font-size:24px!important}}</style>`,
    `</head>`,
    `<body style="margin:0;padding:0;background-color:${C.panel};-webkit-text-size-adjust:100%;">`,
    // Texto de pré-visualização (aparece na lista de emails), escondido no corpo.
    `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.panel};opacity:0;">${e(input.preheader)}${"&#8204;&nbsp;".repeat(40)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${C.panel};"><tr><td align="center" style="padding:24px 12px;">`,
    `<table role="presentation" class="vn-card" width="${EMAIL_WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${EMAIL_WIDTH}px;max-width:100%;background-color:${C.paper};border:1px solid ${C.line};border-radius:8px;">`,
    // Filete azul no topo.
    `<tr><td height="4" style="height:4px;line-height:4px;font-size:0;background-color:${C.accent};border-radius:8px 8px 0 0;">&nbsp;</td></tr>`,
    // Cabeçalho: marca do produto e etiqueta.
    `<tr><td class="vn-pad" style="padding:28px 32px 20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`,
    `<td valign="middle" style="${FONT}font-size:18px;font-weight:700;color:${C.ink};">`,
    logo
      ? `<img src="${e(logo)}" width="28" height="28" alt="" style="display:inline-block;vertical-align:middle;border:0;outline:none;width:28px;height:28px;border-radius:${DOC_RADIUS}px;">&nbsp;&nbsp;`
      : "",
    `<span style="vertical-align:middle;">${PRODUCT}</span></td>`,
    `<td valign="middle" align="right"><span style="${LABEL_STYLE}display:inline-block;padding:4px 10px;border-radius:999px;background-color:${C.panelStrong};color:${C.accent};">${e(input.tag)}</span></td>`,
    `</tr></table></td></tr>`,
    ...input.rows,
    // Rodapé em painel claro.
    `<tr><td class="vn-pad" style="padding:20px 32px;background-color:${C.panelStrong};border-radius:0 0 8px 8px;${FONT}">`,
    input.footer,
    `</td></tr>`,
    `</table>`,
    `</td></tr></table>`,
    `</body></html>`,
  ].join("");
}
