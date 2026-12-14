/**
 * Leituras da «Informação fiscal» (F9, infraestrutura). Recebe sempre o cliente preso à empresa activa
 * (`scopedToTenant`): um documento de outra empresa não existe para quem pergunta. Só se pedem as colunas
 * que se mostram; o corpo assinado e as respostas em bruto nem saem da base.
 */
import type { scopedToTenant } from "../../tenancy/tenant-client.ts";
import { isStoredDocument } from "../../documents/stored.ts";
import { agtQrMarks } from "../mapping/qr-code.ts";
import { buildFiscalInfo, isAgtIssuedState, type AgtIssuedState, type AgtPaperQr, type FiscalInfoView } from "./fiscal-info.ts";

type TenantClient = ReturnType<typeof scopedToTenant>;

/**
 * `mayCorrect`: quem pergunta pode corrigir um rejeitado (D1) e a emissão com número da AGT está aberta.
 * `mayConsult`: quem pergunta pode consultar o documento na AGT (F8), nas mesmas condições.
 */
export async function readFiscalInfo(db: TenantClient, documentId: string, mayCorrect = false, mayConsult = false): Promise<FiscalInfoView | null> {
  const document = await db.document.findFirst({
    where: { id: documentId },
    select: {
      agtState: true,
      agtDocumentNo: true,
      data: true,
      agtSeries: { select: { environment: true } },
      agtCorrectedBy: { select: { id: true, number: true } },
      agtCorrects: { select: { id: true, agtDocumentNo: true } },
    },
  });
  if (!document?.agtState) return null;
  const links = await db.agtSubmissionDocument.findMany({
    where: { documentId },
    select: {
      documentStatus: true,
      errors: true,
      submission: {
        select: {
          createdAt: true,
          status: true,
          requestId: true,
          events: { select: { service: true, outcome: true, httpStatus: true, createdAt: true } },
        },
      },
    },
  });
  const checks = await db.agtDocumentCheck.findMany({
    where: { documentId },
    select: { createdAt: true, decision: true, validationStatus: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return buildFiscalInfo({
    document: { agtState: document.agtState, agtDocumentNo: document.agtDocumentNo, environment: document.agtSeries?.environment ?? null },
    submissions: links.map((l) => ({ ...l.submission, documentStatus: l.documentStatus, errors: l.errors })),
    correctedBy: document.agtCorrectedBy,
    corrects: document.agtCorrects,
    mayCorrect,
    mayConsult,
    checks,
    qr: await paperQr(document.data, document.agtDocumentNo),
  });
}

/** O mesmo QR do PDF arquivado: NIF congelado no documento e número da AGT. Sem NIF, não há QR. */
async function paperQr(data: unknown, agtDocumentNo: string | null): Promise<AgtPaperQr | null> {
  const nif = isStoredDocument(data) ? data.company?.taxId?.trim() : "";
  if (!agtDocumentNo || !nif) return null;
  const marks = await agtQrMarks(nif, agtDocumentNo);
  return { dataUrl: marks.agtQrDataUrl, logoDataUrl: marks.agtQrLogoDataUrl };
}

/** Estado na AGT de cada documento numerado com série da AGT, para a lista de documentos. */
export async function readAgtStates(db: TenantClient): Promise<Record<string, AgtIssuedState>> {
  const rows = await db.document.findMany({ where: { agtState: { not: null } }, select: { id: true, agtState: true } });
  const out: Record<string, AgtIssuedState> = {};
  for (const r of rows) if (isAgtIssuedState(r.agtState)) out[r.id] = r.agtState;
  return out;
}
