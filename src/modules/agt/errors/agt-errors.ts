import { classifyErrorCode, type AgtErrorCategory } from "./catalog.ts";

/**
 * Erro AGT normalizado. Os serviços usam nomes de campos diferentes
 * (`idError`/`descriptionError` em errorList; `errorCode`/`errorDescription`
 * em errorEntry). Normalizamos SEM perder o original (`raw`).
 */
export type AgtErrorItem = {
  code: string;
  /** Descrição exactamente como devolvida pela AGT. */
  description: string;
  documentNo?: string;
  category: AgtErrorCategory;
  retryable: boolean;
  raw: unknown;
};

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() !== "" ? v : undefined;
}

export function normalizeErrorItem(raw: unknown, httpStatus?: number): AgtErrorItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const code = str(r.idError) ?? str(r.errorCode);
  const description = str(r.descriptionError) ?? str(r.errorDescription);
  if (!code && !description) return null; // a doc. mostra errorList: [""] em exemplos de sucesso
  const entry = classifyErrorCode(code);
  // [DOC] obterEstado: 422 E96 = "solicitação ainda em processamento" → transitório.
  const stillProcessing = code === "E96" && httpStatus === 422;
  return {
    code: code ?? "?",
    description: description ?? entry.summary,
    documentNo: str(r.documentNo),
    category: stillProcessing ? "processing" : entry.category,
    retryable: stillProcessing || entry.retryable,
    raw,
  };
}

/** Aceita errorList (array), errorEntry (objecto) ou requestErrorList. */
export function extractErrors(body: unknown, httpStatus?: number): AgtErrorItem[] {
  if (!body || typeof body !== "object") return [];
  const b = body as Record<string, unknown>;
  const sources: unknown[] = [];
  for (const key of ["errorList", "requestErrorList"]) {
    if (Array.isArray(b[key])) sources.push(...(b[key] as unknown[]));
  }
  if (b.errorEntry) sources.push(b.errorEntry);
  if (str(b.idError) || str(b.errorCode)) sources.push(b);
  return sources.map((s) => normalizeErrorItem(s, httpStatus)).filter((e): e is AgtErrorItem => e !== null);
}

/** Mensagem segura para o utilizador: código e descrição oficiais, sem detalhes internos. */
export function userFacingMessage(e: AgtErrorItem): string {
  return `${e.code} — ${e.description}`;
}
