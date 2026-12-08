/**
 * `AgtDocumentSource` verdadeira (F4 parte 1): lê os documentos emitidos da empresa, dentro da transacção da tarefa
 * de submissão, e converte-os com `convertStoredDocument`. Não altera nada na base.
 *
 * Se algum documento do grupo não puder ser convertido, lança `AgtConversionError` e o pedido não se cria; os
 * documentos continuam à espera. A emissão em homologação (F4 parte 2) vai correr a mesma conversão antes de dar
 * o número, para que nenhum documento chegue aqui sem a poder passar.
 */
import { isStoredDocument } from "../../documents/stored.ts";
import type { FiscalRule } from "../../fiscal-engine/domain/types.ts";
import { CATALOG_V1 } from "../../fiscal-engine/catalog/catalog-v1.ts";
import { convertStoredDocument, type AgtConversionProblemCode } from "../mapping/from-stored-document.ts";
import type { IssuedDocumentForAgt } from "../mapping/register-invoice.ts";
import type { AgtDocumentSource } from "./submission-worker.ts";

export type AgtConversionFailure = { documentId: string; documentNo: string | null; codes: AgtConversionProblemCode[] | ["not_found"] };

/** A mensagem leva ids, números e códigos dos problemas: nada do cliente nem valores. */
export class AgtConversionError extends Error {
  override name = "AgtConversionError";
  readonly failures: readonly AgtConversionFailure[];
  constructor(failures: readonly AgtConversionFailure[]) {
    super(`documentos por converter: ${failures.map((f) => `${f.documentNo ?? f.documentId} (${[...new Set(f.codes)].join(", ")})`).join("; ")}`);
    this.failures = failures;
  }
}

export function createStoredDocumentSource(catalog: readonly FiscalRule[] = CATALOG_V1): AgtDocumentSource {
  return async (tx, tenantId, documentIds) => {
    const ids = [...documentIds];
    const rows = await tx.document.findMany({
      where: { tenantId, id: { in: ids } },
      select: { id: true, data: true, agtDocumentNo: true, issuedAt: true },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));

    const originIds = [
      ...new Set(rows.flatMap((r) => (isStoredDocument(r.data) && r.data.draft.origin?.documentId ? [r.data.draft.origin.documentId] : []))),
    ];
    const origins =
      originIds.length === 0
        ? []
        : await tx.document.findMany({ where: { tenantId, id: { in: originIds } }, select: { id: true, agtDocumentNo: true } });
    const originNo = new Map(origins.map((o) => [o.id, o.agtDocumentNo]));

    // Correcções (F7): o número da AGT do documento rejeitado, lido da base e só se ele estiver «rejected».
    const correctedIds = [
      ...new Set(rows.flatMap((r) => (isStoredDocument(r.data) && r.data.draft.correction?.documentId ? [r.data.draft.correction.documentId] : []))),
    ];
    const corrected =
      correctedIds.length === 0
        ? []
        : await tx.document.findMany({ where: { tenantId, id: { in: correctedIds }, agtState: "rejected" }, select: { id: true, agtDocumentNo: true } });
    const rejectedNo = new Map(corrected.map((c) => [c.id, c.agtDocumentNo]));

    const converted: IssuedDocumentForAgt[] = [];
    const failures: AgtConversionFailure[] = [];
    for (const id of ids) {
      const row = byId.get(id);
      if (!row || !isStoredDocument(row.data)) {
        failures.push({ documentId: id, documentNo: row?.agtDocumentNo ?? null, codes: ["not_found"] });
        continue;
      }
      const origin = row.data.draft.origin?.documentId;
      const result = convertStoredDocument(
        {
          document: row.data,
          agtDocumentNo: row.agtDocumentNo,
          issuedAt: row.issuedAt,
          originAgtDocumentNo: origin ? originNo.get(origin) ?? null : null,
          rejectedAgtDocumentNo: row.data.draft.correction ? rejectedNo.get(row.data.draft.correction.documentId) ?? null : null,
        },
        catalog,
      );
      if (result.ok) converted.push(result.document);
      else failures.push({ documentId: id, documentNo: row.agtDocumentNo, codes: result.problems.map((p) => p.code) });
    }
    if (failures.length > 0) throw new AgtConversionError(failures);
    return converted;
  };
}
