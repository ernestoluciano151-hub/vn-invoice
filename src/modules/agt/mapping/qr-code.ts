/**
 * QR Code dos documentos impressos (página oficial «Especificações do QR Code a utilizar nos documentos
 * impressos», documentação AGT v2, relida a 14/12/2026; AGT-QR-01). Infraestrutura: usa a biblioteca `qrcode`.
 *
 * [DOC] QR Code Model 2, correcção M (15%), modo Byte, UTF-8, PNG 350×350 px; conteúdo
 * `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=<NIF>&document=<documentNo>`,
 * com os espaços do documentNo em %20; logótipo da AGT abaixo de 20% da imagem.
 *
 * [DIVERGÊNCIA I-32] A página pede a versão 4 (33×33), que leva no máximo 62 bytes com a correcção M; o endereço
 * tem mais de 100. Decisão do responsável (14/12/2026): usar a versão mínima onde o endereço cabe, com tudo o resto
 * como está escrito, e perguntar à AGT. Decisão do mesmo dia: o QR vai no documento desde a emissão (só nos
 * documentos com número da AGT, hoje só em homologação).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import QRCode from "qrcode";
import { qrConsultationUrl } from "./document-number.ts";

export const AGT_QR_SPEC = {
  errorCorrectionLevel: "M",
  mode: "byte",
  sizePx: 350,
  /** Versão pedida pela AGT; só cabe até 62 bytes (I-32). */
  documentedVersion: 4,
  /** Lado do logótipo em relação ao lado do QR: 18% fica abaixo de 20% lido pelo lado ou pela área. */
  logoSideFraction: 0.18,
} as const;

/**
 * Logótipo da AGT tal como a documentação v2 o publica (`/doc-agt/doc-agt/2/_attachments/logo.png`), copiado a
 * 15/12/2026 do separador do Chrome do responsável, onde a verificação contra robôs já tinha sido feita (PNG 300×300,
 * RGB com fundo branco, 10 730 bytes; SHA-256 cd025c57…ec8e). Com ele por cima, o QR continua a ler-se a 350, 150
 * e 104 px.
 */
export const AGT_QR_LOGO_PATH = ["public", "agt", "agt-logo.png"] as const;

export type AgtQr = { url: string; version: number; png: Buffer };

export class AgtQrError extends Error {
  override name = "AgtQrError";
}

export async function agtQrPng(issuerNif: string, documentNo: string): Promise<AgtQr> {
  const nif = issuerNif.trim();
  if (!/^[0-9A-Za-z]{5,20}$/.test(nif)) throw new AgtQrError("NIF do emitente inválido para o QR da AGT.");
  if (!documentNo.trim()) throw new AgtQrError("Documento sem número da AGT para o QR.");
  const url = qrConsultationUrl(nif, documentNo.trim());
  // Um só segmento em modo Byte, com os bytes UTF-8 do endereço: por omissão, a biblioteca partiria os algarismos
  // do NIF noutro modo.
  const segments = [{ data: Buffer.from(url, "utf8"), mode: AGT_QR_SPEC.mode }];
  const options = { errorCorrectionLevel: AGT_QR_SPEC.errorCorrectionLevel } as const;
  const version = QRCode.create(segments, options).version;
  const png = await QRCode.toBuffer(segments, { ...options, type: "png", width: AGT_QR_SPEC.sizePx, margin: 4 });
  return { url, version, png };
}

export async function agtQrDataUrl(issuerNif: string, documentNo: string): Promise<string> {
  return `data:image/png;base64,${(await agtQrPng(issuerNif, documentNo)).png.toString("base64")}`;
}

let logo: string | null | undefined;

/** O logótipo da AGT em data URL, ou nulo se o ficheiro não estiver no servidor (o QR sai sem ele). */
export function agtQrLogoDataUrl(): string | null {
  if (logo === undefined) {
    try {
      const bytes = readFileSync(join(process.cwd(), ...AGT_QR_LOGO_PATH));
      logo = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? `data:image/png;base64,${bytes.toString("base64")}` : null;
    } catch {
      logo = null;
    }
  }
  return logo;
}

/** O que o PDF e o papel do navegador precisam: o QR e o logótipo (se existir). */
export async function agtQrMarks(issuerNif: string, documentNo: string): Promise<{ agtQrDataUrl: string; agtQrLogoDataUrl: string | null }> {
  return { agtQrDataUrl: await agtQrDataUrl(issuerNif, documentNo), agtQrLogoDataUrl: agtQrLogoDataUrl() };
}
