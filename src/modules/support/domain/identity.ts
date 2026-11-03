import { createHmac } from "node:crypto";

/**
 * Identidade e atributos enviados ao Chatwoot (docs/consolidacao/05 §3).
 * O identifier_hash é o HMAC-SHA256 do identificador com a chave da caixa do site (guia oficial
 * «Identity validation» do Chatwoot); calculado só no servidor, impede que alguém se faça passar por
 * outro cliente.
 */
export function identifierHash(identifier: string, hmacSecret: string): string {
  return createHmac("sha256", hmacSecret).update(identifier).digest("hex");
}

export type SupportContext = {
  userId: string;
  userName: string;
  tenantId: string;
  tenantName: string;
  roleLabel: string;
};

/**
 * Atributos do contacto. Só estes, por lista fechada: nada de documentos, NIF, valores, emails de
 * clientes, chaves ou tokens. O plano e o estado da subscrição entram quando existirem subscrições.
 */
export type SupportAttributes = {
  empresa_id: string;
  empresa: string;
  papel: string;
};

export function supportAttributes(context: SupportContext): SupportAttributes {
  return { empresa_id: context.tenantId, empresa: context.tenantName, papel: context.roleLabel };
}

/** O que a página recebe para identificar a pessoa no widget. */
export type SupportIdentity = {
  identifier: string;
  identifierHash: string;
  name: string;
  attributes: SupportAttributes;
};

export function supportIdentity(context: SupportContext, hmacSecret: string): SupportIdentity {
  // O identificador é o id interno da conta: estável, sem email nem dados pessoais.
  const identifier = context.userId;
  return {
    identifier,
    identifierHash: identifierHash(identifier, hmacSecret),
    name: context.userName,
    attributes: supportAttributes(context),
  };
}
