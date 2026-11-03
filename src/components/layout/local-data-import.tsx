"use client";

import { useState, useSyncExternalStore } from "react";
import { HardDriveUpload } from "lucide-react";
import { importLocalData, type LocalDataPayload } from "@/app/app/data-actions";
import { GlassButton } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { useToast } from "@/components/ui/toast";
import { localId } from "@/lib/id";
import { newDocument } from "@/modules/documents/domain/lifecycle";
import type { InvoiceDraft } from "@/modules/invoicing/domain/draft";

/** Chaves usadas antes de os dados irem para o servidor. */
const KEYS = {
  company: "vn-invoice:company:v1",
  customers: "vn-invoice:customers:v1",
  items: "vn-invoice:items:v1",
  documents: "vn-invoice:documents:v1",
  deletedDrafts: "vn-invoice:documents-deleted:v1",
  legacyDraft: "vn-invoice:draft:v1",
} as const;
const BACKUP_KEY = "vn-invoice:imported:v1";
const DISMISS_KEY = "vn-invoice:import-dismissed";

function readArray(key: string): unknown[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? "[]") as unknown;
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function readPayload(): LocalDataPayload | null {
  try {
    const documents = readArray(KEYS.documents) as LocalDataPayload["documents"] & unknown[];
    const legacy = JSON.parse(window.localStorage.getItem(KEYS.legacyDraft) ?? "null") as { savedAt?: string; draft?: InvoiceDraft } | null;
    if (legacy?.draft && Array.isArray(legacy.draft.lines) && typeof legacy.savedAt === "string") {
      documents.push(newDocument(localId("doc"), legacy.draft, legacy.savedAt));
    }
    const payload: LocalDataPayload = {
      company: (readArray(KEYS.company)[0] as LocalDataPayload["company"]) ?? null,
      customers: readArray(KEYS.customers) as LocalDataPayload["customers"],
      items: readArray(KEYS.items) as LocalDataPayload["items"],
      documents,
      deletedDrafts: readArray(KEYS.deletedDrafts) as LocalDataPayload["deletedDrafts"],
    };
    const count = (payload.company ? 1 : 0) + payload.customers!.length + payload.items!.length + documents.length;
    return count > 0 ? payload : null;
  } catch {
    return null;
  }
}

/** Há dados antigos neste navegador e a pessoa ainda não disse «agora não» nesta sessão do browser. */
function snapshot(): string {
  try {
    if (window.sessionStorage.getItem(DISMISS_KEY)) return "";
    return Object.values(KEYS).some((k) => window.localStorage.getItem(k)) ? "pending" : "";
  } catch {
    return "";
  }
}

const noop = () => () => {};

export function LocalDataImport({ tenantName, canImport }: { tenantName: string; canImport: boolean }) {
  const pending = useSyncExternalStore(noop, snapshot, () => "");
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  if (!pending || hidden) return null;

  function dismiss() {
    try {
      window.sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* sem armazenamento: esconde só agora */
    }
    setHidden(true);
  }

  async function run() {
    const payload = readPayload();
    if (!payload) return dismiss();
    setBusy(true);
    const result = await importLocalData(payload);
    setBusy(false);
    if (!result.ok) return toast({ tone: "error", title: "Não foi possível importar", description: result.error });

    // Fica uma cópia de segurança neste navegador; as chaves antigas saem para o aviso não voltar.
    try {
      window.localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: new Date().toISOString(), payload }));
      for (const key of Object.values(KEYS)) window.localStorage.removeItem(key);
    } catch {
      /* o servidor já tem os dados; o aviso pode voltar a aparecer e os repetidos ficam de fora */
    }
    const { value: s } = result;
    const parts = [`${s.documents} documentos`, `${s.customers} clientes`, `${s.items} artigos`];
    const company =
      s.company === "nif_taken"
        ? " Os dados da empresa ficaram de fora porque esse NIF já está registado noutra empresa."
        : s.company === "kept"
          ? " Os dados da empresa que já estavam na conta mantiveram-se."
          : "";
    toast({
      tone: s.company === "nif_taken" ? "error" : "success",
      title: "Dados importados",
      description: `Passámos ${parts.join(", ")} para ${tenantName}.${s.skipped > 0 ? ` ${s.skipped} já existiam e ficaram como estavam.` : ""}${company}`,
    });
    window.location.reload();
  }

  return (
    <GlassCard className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
      <HardDriveUpload aria-hidden className="size-5 shrink-0 text-primary" />
      <div className="flex-1 text-sm">
        <p className="font-bold text-ink">Tem dados guardados neste navegador</p>
        <p className="text-xs leading-relaxed text-ink-subtle">
          {canImport
            ? `São de antes de existirem contas. Pode passá-los para ${tenantName}, para os ver em qualquer dispositivo.`
            : "São de antes de existirem contas. Só o proprietário ou um administrador da empresa os pode importar."}
        </p>
      </div>
      <div className="flex gap-2">
        {canImport && (
          <GlassButton variant="accent" size="sm" onClick={run} loading={busy}>
            Importar
          </GlassButton>
        )}
        <GlassButton variant="ghost" size="sm" onClick={dismiss}>
          Agora não
        </GlassButton>
      </div>
    </GlassCard>
  );
}
