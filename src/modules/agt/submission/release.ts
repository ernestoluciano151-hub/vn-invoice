/**
 * «Voltar a enviar» um pedido abandonado antes de chegar à AGT (F8; decisão do responsável a 15/12/2026, opção 1).
 * Puro, sem I/O.
 *
 * Um pedido abandonado no envio (sem requestID) prende os seus documentos: a base não os deixa entrar noutro pedido
 * enquanto o abandonado não os largar. A equipa da plataforma pode libertá-los, com motivo, quando há prova de que a
 * AGT não os tem: para cada documento ainda à espera, uma consulta posterior ao abandono, das últimas 24 horas, em
 * que a AGT respondeu E93 (documento desconhecido). Saem então num pedido novo, com um submissionUUID novo.
 *
 * Se afinal a AGT já tiver algum, responde E09 («factura já consta») e o documento segue para a reconciliação, que o
 * confirma com `consultarFactura`. A base repete estas regras (`agt_submission_release_insert_guard`).
 */
export const RELEASE_CHECK_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type ReleaseCandidate = {
  status: string;
  requestId: string | null;
  /** Hora a que o pedido foi abandonado (última actualização do pedido). */
  abandonedAt: Date;
  documents: {
    documentId: string;
    documentNo: string;
    agtState: string | null;
    released: boolean;
    /** A consulta mais recente do documento, se houver. */
    latestCheck: { id: string; decision: string; createdAt: Date } | null;
  }[];
};

export type ReleaseEligibility =
  | { ok: true; documents: { documentId: string; documentNo: string; checkId: string }[] }
  | { ok: false; reason: string };

export const RELEASE_MESSAGES = {
  notAbandoned: "Este pedido não está abandonado.",
  reachedAgt: "Este pedido chegou à AGT (tem número de pedido). A consulta diária resolve-o, não se volta a enviar.",
  nothingWaiting: "Nenhum documento deste pedido está à espera de envio.",
  needsCheck:
    "Falta a prova de que a AGT não tem os documentos: uma consulta depois do abandono, das últimas 24 horas, a dizer que a AGT não os conhece. A consulta diária trata disso, ou consulte o documento na ficha.",
} as const;

export function releaseEligibility(candidate: ReleaseCandidate, now: Date): ReleaseEligibility {
  if (candidate.status !== "gave_up") return { ok: false, reason: RELEASE_MESSAGES.notAbandoned };
  if (candidate.requestId) return { ok: false, reason: RELEASE_MESSAGES.reachedAgt };
  const waiting = candidate.documents.filter((d) => !d.released && d.agtState === "issued_pending_submission");
  if (waiting.length === 0) return { ok: false, reason: RELEASE_MESSAGES.nothingWaiting };
  const oldest = now.getTime() - RELEASE_CHECK_MAX_AGE_MS;
  const out: { documentId: string; documentNo: string; checkId: string }[] = [];
  for (const d of waiting) {
    const c = d.latestCheck;
    if (!c || c.decision !== "unknown" || c.createdAt.getTime() <= candidate.abandonedAt.getTime() || c.createdAt.getTime() <= oldest) {
      return { ok: false, reason: RELEASE_MESSAGES.needsCheck };
    }
    out.push({ documentId: d.documentId, documentNo: d.documentNo, checkId: c.id });
  }
  return { ok: true, documents: out };
}
