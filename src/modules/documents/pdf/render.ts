/**
 * Desenho e impressão digital do PDF (infraestrutura, sem base de dados).
 * O SHA-256 é calculado sobre os bytes exactos que ficam guardados e que se entregam.
 */
import { createHash } from "node:crypto";
import { renderToBuffer } from "@react-pdf/renderer";
import {
  documentPdfElement,
  receiptPdfElement,
  PDF_TEMPLATE_VERSION,
  RECEIPT_TEMPLATE_VERSION,
  type DocumentPdfData,
  type ReceiptPdfData,
} from "./template.ts";

export const PDF_MIME_TYPE = "application/pdf";

export type RenderedPdf = { content: Buffer; sha256: string; sizeBytes: number; templateVersion: string };

export function sha256Hex(content: Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

async function render(element: unknown, templateVersion: string): Promise<RenderedPdf> {
  // O tipo de `renderToBuffer` pede um elemento <Document>; a árvore criada tem esse elemento na raiz.
  const content = await renderToBuffer(element as Parameters<typeof renderToBuffer>[0]);
  return { content, sha256: sha256Hex(content), sizeBytes: content.length, templateVersion };
}

export function renderDocumentPdf(data: DocumentPdfData): Promise<RenderedPdf> {
  return render(documentPdfElement(data), PDF_TEMPLATE_VERSION);
}

export function renderReceiptPdf(data: ReceiptPdfData): Promise<RenderedPdf> {
  return render(receiptPdfElement(data), RECEIPT_TEMPLATE_VERSION);
}

/** Nome do ficheiro a partir do tipo e do número, só com caracteres seguros. */
export function documentFileName(label: string, number: string | null, extension: "pdf" | "json"): string {
  const base = `${label} ${number ?? "rascunho"}`
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 _-]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return `${base}.${extension}`;
}

export function pdfFileName(label: string, number: string | null): string {
  return documentFileName(label, number, "pdf");
}
