"use client";

import { useCallback } from "react";
import { createLocalCollection } from "@/lib/use-local-collection";
import { isDeletedDraftRecord, isStoredDocument, type DeletedDraftRecord, type StoredDocument } from "@/modules/documents/stored";
import { newDocument } from "@/modules/documents/domain/lifecycle";
import { localId } from "@/lib/id";
import type { InvoiceDraft } from "@/modules/invoicing/domain/draft";

const useDocumentCollection = createLocalCollection<StoredDocument>("vn-invoice:documents:v1", isStoredDocument);
const useDeletedDrafts = createLocalCollection<DeletedDraftRecord>("vn-invoice:documents-deleted:v1", isDeletedDraftRecord);

/** Rascunho único da versão anterior do editor. */
const LEGACY_DRAFT_KEY = "vn-invoice:draft:v1";

function parseLegacyDraft(raw: string | null): { savedAt: string; draft: InvoiceDraft } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { savedAt?: unknown; draft?: InvoiceDraft };
    return typeof v?.savedAt === "string" && v.draft && Array.isArray(v.draft.lines) ? { savedAt: v.savedAt, draft: v.draft } : null;
  } catch {
    return null;
  }
}

/** Documentos e registo de rascunhos apagados (neste navegador até à Fase 3). */
export function useDocuments() {
  const { records, upsert, remove } = useDocumentCollection();
  const deleted = useDeletedDrafts();

  /** Grava vários documentos de uma vez (ex.: pró-forma convertida + factura nova). */
  const saveAll = useCallback((docs: StoredDocument[]) => docs.every((d) => upsert(d)), [upsert]);

  /** Apaga um rascunho e guarda o registo com o motivo. */
  const removeDraft = useCallback(
    (record: DeletedDraftRecord) => deleted.upsert(record) && remove(record.documentId),
    [deleted, remove],
  );

  /** Passa o rascunho da versão anterior (se existir) para a lista de documentos, uma só vez. */
  const migrateLegacyDraft = useCallback(() => {
    try {
      const legacy = parseLegacyDraft(window.localStorage.getItem(LEGACY_DRAFT_KEY));
      if (!legacy) return;
      if (upsert(newDocument(localId("doc"), legacy.draft, legacy.savedAt))) window.localStorage.removeItem(LEGACY_DRAFT_KEY);
    } catch {
      /* armazenamento indisponível */
    }
  }, [upsert]);

  return { documents: records, upsert, saveAll, removeDraft, deletedDrafts: deleted.records, migrateLegacyDraft };
}
