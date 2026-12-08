/**
 * Número da AGT na emissão (F4 parte 2, infraestrutura). Corre dentro da transacção da gravação do documento:
 * escolhe a série, atribui o número seguinte sob bloqueio e confirma que o documento se converte para o
 * registarFactura antes de o número ficar gravado. Se alguma coisa falhar, a transacção desfaz-se e o número
 * não se gasta.
 *
 * Série automática (decisão de 07/12/2026): a única série do ambiente, do NIF, do tipo e do ano que não está
 * fechada nem esgotada. Nenhuma ou mais de uma: recusa com a explicação. Séries de contingência ficam de fora.
 */
import type { StoredDocument } from "../../documents/stored.ts";
import type { InternalDocumentType } from "../mapping/document-types.ts";
import { toAgtDocumentType } from "../mapping/document-types.ts";
import { convertStoredDocument } from "../mapping/from-stored-document.ts";
import { agtDocumentColumns, type Allocation } from "../series/allocator.ts";
import { allocateAgtNumber, type TenantTx } from "../series/series-repository.ts";
import { SeriesUsageError } from "../series/series-policy.ts";
import type { AgtIssueEnvironment } from "./issue-mode.ts";

/** Recusa com uma frase para a pessoa: o documento fica em rascunho. */
export class AgtIssueRefused extends Error {
  override name = "AgtIssueRefused";
}

export type AgtIssueNumber = {
  allocation: Allocation;
  /** Série do documento: «FT FT6325S2C». */
  series: string;
  /** Sequência do documento: o número da AGT. */
  sequence: number;
};

const MAX_SEQUENCE = 2_147_483_647n; // coluna `sequence` (int)

export async function allocateIssueNumber(
  tx: TenantTx,
  input: { tenantId: string; taxRegistrationNumber: string; internalType: InternalDocumentType; documentDate: string; environment: AgtIssueEnvironment },
): Promise<AgtIssueNumber> {
  const documentType = toAgtDocumentType(input.internalType);
  if (!documentType) throw new AgtIssueRefused("Este tipo de documento não é comunicado à AGT.");
  const nif = input.taxRegistrationNumber.trim();
  if (!nif) throw new AgtIssueRefused("Indique o NIF da empresa nas configurações antes de emitir.");
  const year = Number(input.documentDate.slice(0, 4));

  const rows = await tx.agtSeries.findMany({
    where: { environment: input.environment, taxRegistrationNumber: nif, documentType, seriesYear: year, contingency: false },
    select: { id: true, seriesCode: true, lastDocumentNo: true, agtStatus: true },
  });
  const open = rows.filter((r) => r.agtStatus !== "F");
  if (open.length === 0) {
    throw new AgtIssueRefused(`Não há série da AGT para ${documentType} de ${year} no NIF ${nif}. Peça a série antes de emitir.`);
  }
  let chosen = open[0];
  if (open.length > 1) {
    const free = [];
    for (const r of open) {
      const last = await tx.document.aggregate({ where: { agtSeriesId: r.id }, _max: { agtNumber: true } });
      if ((last._max.agtNumber ?? 0n) < r.lastDocumentNo) free.push(r);
    }
    if (free.length !== 1) {
      throw new AgtIssueRefused(
        `Há ${free.length === 0 ? "séries da AGT esgotadas" : "várias séries da AGT livres"} para ${documentType} de ${year}. A escolha da série no editor ainda não existe.`,
      );
    }
    chosen = free[0];
  }

  let allocation: Allocation;
  try {
    allocation = await allocateAgtNumber(tx, chosen.id, {
      tenantId: input.tenantId,
      taxRegistrationNumber: nif,
      internalType: input.internalType,
      documentDate: input.documentDate,
      environment: input.environment,
    });
  } catch (error) {
    if (error instanceof SeriesUsageError) throw new AgtIssueRefused(error.message);
    throw error;
  }
  if (allocation.number > MAX_SEQUENCE) throw new AgtIssueRefused("O número da série da AGT passa do limite que o VN INVOICE guarda.");
  return { allocation, series: `${documentType} ${chosen.seriesCode}`, sequence: Number(allocation.number) };
}

/** Correcção (F7): o número da AGT do documento corrigido, só se ele estiver mesmo rejeitado. */
export async function rejectedAgtDocumentNo(tx: TenantTx, documentId: string | undefined): Promise<string | null> {
  if (!documentId) return null;
  const row = await tx.document.findFirst({ where: { id: documentId }, select: { agtState: true, agtDocumentNo: true } });
  return row?.agtState === "rejected" ? row.agtDocumentNo : null;
}

/**
 * Confirma, antes de gravar, que o documento emitido sai para a AGT tal como ficou (conversão do F4 parte 1).
 * Devolve as colunas AGT a gravar com o documento.
 */
export async function agtColumnsIfConvertible(tx: TenantTx, doc: StoredDocument, issue: AgtIssueNumber) {
  const originId = doc.draft.origin?.documentId;
  const origin = originId ? await tx.document.findFirst({ where: { id: originId }, select: { agtDocumentNo: true } }) : null;
  const result = convertStoredDocument({
    document: doc,
    agtDocumentNo: issue.allocation.documentNo,
    issuedAt: doc.issuedAt ?? null,
    originAgtDocumentNo: origin?.agtDocumentNo ?? null,
    rejectedAgtDocumentNo: await rejectedAgtDocumentNo(tx, doc.draft.correction?.documentId),
  });
  if (!result.ok) {
    const reasons = result.problems.slice(0, 3).map((p) => (p.line ? `linha ${p.line}: ${p.message}` : p.message));
    const more = result.problems.length > 3 ? ` (e mais ${result.problems.length - 3})` : "";
    throw new AgtIssueRefused(`Este documento não pode sair para a AGT: ${reasons.join(" ")}${more}`);
  }
  return agtDocumentColumns(issue.allocation);
}
