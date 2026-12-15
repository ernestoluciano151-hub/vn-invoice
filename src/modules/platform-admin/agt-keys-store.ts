/**
 * Chave AGT de uma empresa no backoffice (F6; decisões do responsável a 10/12/2026: só a equipa carrega, no backoffice;
 * a chave-mestra é um Docker secret; a chave substituída deixa de existir). Só o PLATFORM_ADMIN (`agt.keys.manage`).
 *
 * Só para as empresas do ensaio em homologação (`agtIssueEnvironment`): em produção, e fora do ensaio, não se carrega
 * nada (P-AGT-09 e J-09 por responder). O NIF é o da ficha da empresa, lido no servidor. A auditoria da plataforma
 * (com o motivo) e a da empresa (sem o motivo interno) ficam na mesma transacção; nenhuma leva a chave nem a senha.
 *
 * Recebe a base por parâmetro (testes de integração); a acção do backoffice passa o cliente da aplicação.
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { agtIssueEnvironment } from "../agt/emission/issue-mode.ts";
import { revokeActiveCredential, storeCredential, type CredentialDb } from "../agt/keys/credential-repository.ts";
import { KeyVaultError, masterKeyId, parseMasterKey } from "../agt/keys/envelope.ts";
import { readTaxpayerKeyFile, shortFingerprint } from "../agt/keys/taxpayer-key-file.ts";
import { cleanReason, TEAM_MESSAGES } from "./domain/team.ts";

type Env = Record<string, string | undefined>;
type Db = Pick<PrismaClient, "$transaction" | "agtTaxpayerCredential" | "companyProfile" | "platformUser">;
type AuditData = Parameters<PrismaClient["platformAuditLog"]["create"]>[0]["data"];
type AuditInput = { action: string; reason: string; metadata: Record<string, unknown> };

export const AGT_KEY_MESSAGES = {
  notTrial: "Só se carrega a chave AGT de empresas do ensaio em homologação.",
  noNif: "A empresa ainda não indicou o NIF. A chave fica ligada ao NIF da ficha.",
  noActive: "Esta empresa não tem chave AGT em uso.",
  busy: "Outra pessoa da equipa mudou a chave desta empresa agora mesmo. Recarregue a página.",
} as const;

export type AgtKeyResult = { ok: true; replaced: boolean; fingerprint: string } | { ok: false; error: string };

const LOCK_PREFIX = "agt-taxpayer-key:";

function masterError(env: Env): string | null {
  try {
    parseMasterKey(env.AGT_KEY_ENCRYPTION_KEY).fill(0);
    return null;
  } catch (error) {
    return error instanceof KeyVaultError ? error.message : "A chave-mestra do cofre AGT não está configurada no servidor.";
  }
}

/** Carrega (ou substitui) a chave da empresa. A anterior é retirada na mesma transacção e os cifrados apagados. */
export async function uploadAgtKey(
  db: Db,
  input: { tenantId: string; file: Buffer; passphrase?: string; reason: unknown; actorId: string; env: Env; now?: Date },
  audit: (entry: AuditInput) => AuditData,
): Promise<AgtKeyResult> {
  const reason = cleanReason(input.reason);
  if (!reason) return { ok: false, error: TEAM_MESSAGES.reasonRequired };
  if (agtIssueEnvironment(input.env, input.tenantId) !== "homologation") return { ok: false, error: AGT_KEY_MESSAGES.notTrial };
  const vault = masterError(input.env);
  if (vault) return { ok: false, error: vault };
  const profile = await db.companyProfile.findUnique({ where: { tenantId: input.tenantId }, select: { taxId: true } });
  const nif = profile?.taxId?.trim();
  if (!nif) return { ok: false, error: AGT_KEY_MESSAGES.noNif };

  const read = readTaxpayerKeyFile(input.file, input.passphrase);
  if (!read.ok) return read;
  const material = read.value;
  const master = parseMasterKey(input.env.AGT_KEY_ENCRYPTION_KEY);
  const now = input.now ?? new Date();
  try {
    return await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK_PREFIX + input.tenantId}))`;
      const replaced = await revokeActiveCredential(tx as unknown as CredentialDb, { tenantId: input.tenantId, environment: "homologation", revokedBy: input.actorId, now });
      await storeCredential(tx as unknown as CredentialDb, { tenantId: input.tenantId, taxRegistrationNumber: nif, environment: "homologation", material, uploadedBy: input.actorId, masterKey: master, now });
      const metadata = { environment: "homologation", nif, fingerprint: material.fingerprint, bits: material.modulusBits, master: masterKeyId(master), replaced: replaced > 0 };
      await tx.platformAuditLog.create({ data: audit({ action: replaced ? "agt.taxpayer_key_replaced" : "agt.taxpayer_key_stored", reason, metadata }) });
      // Fica também na auditoria da empresa que a equipa mudou a chave, sem o motivo interno.
      await tx.auditLog.create({
        data: { action: replaced ? "agt.taxpayer_key_replaced" : "agt.taxpayer_key_stored", tenantId: input.tenantId, targetType: "agt_taxpayer_credential", metadata: { environment: "homologation", fingerprint: shortFingerprint(material.fingerprint), by: "platform" } },
      });
      return { ok: true as const, replaced: replaced > 0, fingerprint: material.fingerprint };
    });
  } finally {
    master.fill(0);
    material.pkcs8Der.fill(0);
  }
}

/** Retira a chave em uso sem pôr outra (por exemplo, se foi comprometida). Os cifrados são apagados. */
export async function revokeAgtKey(
  db: Db,
  input: { tenantId: string; reason: unknown; actorId: string; now?: Date },
  audit: (entry: AuditInput) => AuditData,
): Promise<AgtKeyResult> {
  const reason = cleanReason(input.reason);
  if (!reason) return { ok: false, error: TEAM_MESSAGES.reasonRequired };
  const now = input.now ?? new Date();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK_PREFIX + input.tenantId}))`;
    const active = await tx.agtTaxpayerCredential.findFirst({
      where: { tenantId: input.tenantId, environment: "homologation", revokedAt: null },
      select: { publicKeyFingerprint: true, taxRegistrationNumber: true },
    });
    if (!active) return { ok: false as const, error: AGT_KEY_MESSAGES.noActive };
    const count = await revokeActiveCredential(tx as unknown as CredentialDb, { tenantId: input.tenantId, environment: "homologation", revokedBy: input.actorId, now });
    if (count !== 1) return { ok: false as const, error: AGT_KEY_MESSAGES.busy };
    await tx.platformAuditLog.create({
      data: audit({ action: "agt.taxpayer_key_revoked", reason, metadata: { environment: "homologation", nif: active.taxRegistrationNumber, fingerprint: active.publicKeyFingerprint } }),
    });
    await tx.auditLog.create({
      data: { action: "agt.taxpayer_key_revoked", tenantId: input.tenantId, targetType: "agt_taxpayer_credential", metadata: { environment: "homologation", fingerprint: shortFingerprint(active.publicKeyFingerprint), by: "platform" } },
    });
    return { ok: true as const, replaced: false, fingerprint: active.publicKeyFingerprint };
  });
}

export type AgtKeyPanel = {
  /** Motivo por que não se pode carregar aqui, ou nulo se se pode. */
  blocked: string | null;
  nif: string | null;
  active: { fingerprint: string; bits: number; nif: string; uploadedAt: string; uploadedBy: string; otherNif: boolean } | null;
  history: { fingerprint: string; uploadedAt: string; revokedAt: string; revokedBy: string }[];
};

/** O que a ficha da empresa mostra: estado, impressões digitais curtas e datas. Nunca os cifrados. */
export async function agtKeyPanel(db: Db, tenantId: string, env: Env): Promise<AgtKeyPanel> {
  const [profile, rows] = await Promise.all([
    db.companyProfile.findUnique({ where: { tenantId }, select: { taxId: true } }),
    db.agtTaxpayerCredential.findMany({
      where: { tenantId },
      orderBy: { uploadedAt: "desc" },
      take: 10,
      select: { publicKeyFingerprint: true, modulusBits: true, taxRegistrationNumber: true, uploadedAt: true, uploadedBy: true, revokedAt: true, revokedBy: true },
    }),
  ]);
  const ids = [...new Set(rows.flatMap((r) => [r.uploadedBy, r.revokedBy]).filter((id): id is string => Boolean(id)))];
  const people = new Map((await db.platformUser.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  const who = (id: string | null) => (id ? (people.get(id) ?? "Conta removida") : "");
  const nif = profile?.taxId?.trim() || null;
  const activeRow = rows.find((r) => !r.revokedAt);
  const blocked = agtIssueEnvironment(env, tenantId) !== "homologation" ? AGT_KEY_MESSAGES.notTrial : !nif ? AGT_KEY_MESSAGES.noNif : masterError(env);
  return {
    blocked,
    nif,
    active: activeRow
      ? {
          fingerprint: shortFingerprint(activeRow.publicKeyFingerprint),
          bits: activeRow.modulusBits,
          nif: activeRow.taxRegistrationNumber,
          uploadedAt: activeRow.uploadedAt.toISOString(),
          uploadedBy: who(activeRow.uploadedBy),
          otherNif: activeRow.taxRegistrationNumber !== nif,
        }
      : null,
    history: rows
      .filter((r) => r.revokedAt)
      .map((r) => ({ fingerprint: shortFingerprint(r.publicKeyFingerprint), uploadedAt: r.uploadedAt.toISOString(), revokedAt: r.revokedAt!.toISOString(), revokedBy: who(r.revokedBy) })),
  };
}
