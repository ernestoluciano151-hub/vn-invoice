/**
 * Contactos comerciais numa ferramenta de marketing (docs/brevo.md B1, passo 3). Três implementações: a Brevo
 * real (brevo-client.ts), a falsa dos testes e a desligada. A desligada nunca chama a rede: recusa tudo.
 */
import type { MarketingContact, MarketingEventName } from "./domain/sync.ts";

export interface MarketingContacts {
  /** Cria ou actualiza um contacto e põe-no na lista comercial. */
  upsertContact(contact: MarketingContact): Promise<void>;
  /** Tira um contacto (pelo email com que lá ficou). Um contacto que já não existe conta como tirado. */
  removeContact(email: string): Promise<void>;
  /** Regista um evento do contacto (sem propriedades). */
  recordEvent(email: string, name: MarketingEventName): Promise<void>;
}

export class MarketingSyncError extends Error {
  override name = "MarketingSyncError";
  /** Recusa que não muda com novas tentativas (ex.: pedido inválido, chave recusada). */
  readonly permanent: boolean;
  constructor(message: string, permanent = false) {
    super(message);
    this.permanent = permanent;
  }
}

export class MarketingDisabledError extends MarketingSyncError {
  override name = "MarketingDisabledError";
  constructor() {
    super("Brevo desligada: nada sai.", true);
  }
}

/** Desligada (BREVO_ENABLED=false): nenhum pedido, nenhuma rede. */
export function createDisabledMarketingContacts(): MarketingContacts {
  const refuse = async () => {
    throw new MarketingDisabledError();
  };
  return { upsertContact: refuse, removeContact: refuse, recordEvent: refuse };
}

export type FakeMarketingCall =
  | { op: "upsert"; contact: MarketingContact }
  | { op: "remove"; email: string }
  | { op: "event"; email: string; name: MarketingEventName };

/** Para os testes: guarda as chamadas e pode falhar as próximas. */
export function createFakeMarketingContacts() {
  const calls: FakeMarketingCall[] = [];
  const failures: Error[] = [];
  const next = (call: FakeMarketingCall) => {
    const failure = failures.shift();
    if (failure) throw failure;
    calls.push(call);
  };
  const contacts: MarketingContacts = {
    async upsertContact(contact) {
      next({ op: "upsert", contact: { ...contact } });
    },
    async removeContact(email) {
      next({ op: "remove", email });
    },
    async recordEvent(email, name) {
      next({ op: "event", email, name });
    },
  };
  return { contacts, calls, failures };
}
