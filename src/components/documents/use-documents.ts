"use client";

import { useCallback } from "react";
import { deleteDraft, loadDocuments, saveDocuments, type DocumentsSnapshot } from "@/app/app/data-actions";
import { createServerStore } from "@/lib/use-server-store";
import type { DeletedDraftRecord, StoredDocument } from "@/modules/documents/stored";

const store = createServerStore<DocumentsSnapshot>(loadDocuments, { documents: [], deletedDrafts: [] });

function merge(all: StoredDocument[], changed: StoredDocument[]): StoredDocument[] {
  const ids = new Set(changed.map((d) => d.id));
  return [...all.filter((d) => !ids.has(d.id)), ...changed];
}

/** Documentos e registo de rascunhos apagados da empresa activa, guardados no servidor. */
export function useDocuments() {
  const { data, status, error } = store.useStore();

  /** Grava vários documentos de uma vez (ex.: pró-forma convertida + factura nova): ou todos, ou nenhum. */
  const saveAll = useCallback(async (docs: StoredDocument[]) => {
    const result = await saveDocuments(docs);
    // O servidor devolve os documentos como ficaram gravados (na emissão, com o número que atribuiu).
    if (result.ok) store.update((s) => ({ ...s, documents: merge(s.documents, result.value) }));
    // Recusado (ex.: número tomado por outra emissão): volta a ler o estado real.
    else void store.refresh();
    return result;
  }, []);

  const upsert = useCallback((doc: StoredDocument) => saveAll([doc]), [saveAll]);

  /** Apaga um rascunho, guarda o registo com o motivo e actualiza os documentos ligados. */
  const removeDraft = useCallback(async (record: DeletedDraftRecord, related: StoredDocument[]) => {
    const result = await deleteDraft(record, related);
    if (result.ok) {
      store.update((s) => ({
        documents: merge(s.documents.filter((d) => d.id !== record.documentId), result.value.related),
        deletedDrafts: [...s.deletedDrafts, result.value.record],
      }));
    } else void store.refresh();
    return result;
  }, []);

  return {
    documents: data.documents,
    deletedDrafts: data.deletedDrafts,
    upsert,
    saveAll,
    removeDraft,
    /** Volta a ler do servidor (ex.: depois de um envio, que acrescenta ao histórico). */
    reload: store.refresh,
    loaded: status === "ready",
    loadError: status === "error" ? error : undefined,
  };
}
