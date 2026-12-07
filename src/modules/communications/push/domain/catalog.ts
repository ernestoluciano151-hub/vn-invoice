/**
 * Mensagens de marketing por push (dicas, piadinhas e ofertas). Puro, sem I/O.
 * Regras do conteúdo: só falam do que a app já faz; nunca de impostos, taxas, prazos ou obrigações legais;
 * as ofertas não levam preços nem descontos enquanto a matriz de planos não for publicada (D-04, IVA).
 * Cada mensagem de marketing leva um emoji (pedido do responsável, 03/11/2026); os lembretes da conta não.
 * Uma mensagem só sai depois de aprovada pelo responsável (`approved`); as 17 abaixo foram aprovadas a
 * 03/11/2026 e o texto de «tip-help» mudou, aprovado a 07/12/2026 (o chat de suporte ainda não está ligado
 * em produção; quando estiver, a frase do suporte volta com nova aprovação). Uma mensagem nova entra com
 * `approved: false`. A gestão passa para o backoffice na Fase 6.
 */
import type { PushCategory } from "./categories.ts";

export type PushMessage = {
  /** Fixo para sempre: o registo de envios usa-o para não repetir. */
  key: string;
  category: Exclude<PushCategory, "reminders">;
  title: string;
  body: string;
  /** Caminho dentro da app. */
  url: string;
  approved: boolean;
};

export const PUSH_CATALOG: readonly PushMessage[] = [
  // Dicas de uso
  { key: "tip-proforma", category: "tips", title: "Da pró-forma à factura ✨", body: "Quando o cliente aceitar a pró-forma, carregue em «Converter em factura». Fica um rascunho pronto, com os dados todos.", url: "/app/invoices", approved: true },
  { key: "tip-email", category: "tips", title: "Envie sem sair da app 📧", body: "Abra o documento e escolha «Enviar por email». O cliente recebe o PDF original e fica tudo no histórico.", url: "/app/invoices", approved: true },
  { key: "tip-receipts", category: "tips", title: "Recebeu? Passe o recibo 🧾", body: "Em Pagamentos registe o que o cliente pagou. O recibo fica ligado às facturas e as contas batem certo.", url: "/app/payments", approved: true },
  { key: "tip-reports", category: "tips", title: "As contas do mês num minuto 📊", body: "Em Relatórios escolha o período e exporte para CSV. O seu contabilista agradece.", url: "/app/reports", approved: true },
  { key: "tip-products", category: "tips", title: "Artigos sempre à mão 📦", body: "Guarde os artigos e serviços que vende. Na próxima factura basta escrever o nome.", url: "/app/products", approved: true },
  { key: "tip-customers", category: "tips", title: "Clientes arrumados 🗂️", body: "Com os clientes guardados, cada factura sai com os dados certos e sem escrever tudo de novo.", url: "/app/customers", approved: true },
  { key: "tip-2fa", category: "tips", title: "Uma fechadura a mais 🔐", body: "Ligue a verificação em dois passos em «A minha conta». Mesmo com a sua senha, ninguém entra sem o seu telemóvel.", url: "/app/conta", approved: true },
  { key: "tip-help", category: "tips", title: "Dúvidas? Carregue no «?» 💬", body: "Em cada página há um botão «?» com as respostas às perguntas mais comuns.", url: "/app/help", approved: true },
  { key: "tip-pdf", category: "tips", title: "O original fica guardado 📄", body: "Cada documento emitido guarda o seu PDF original. Pode descarregá-lo sempre que precisar, igualzinho.", url: "/app/invoices", approved: true },
  // Piadinhas
  { key: "joke-kumbu", category: "tips", title: "Kumbu que entra… 💰", body: "…merece recibo que sai. Quem regista, dorme melhor. 😴", url: "/app/payments", approved: true },
  { key: "joke-legs", category: "tips", title: "Facturas fujonas 🏃‍♂️", body: "As facturas não têm pernas, mas fogem da memória. Deixe-as no VN INVOICE e elas ficam quietinhas. 😉", url: "/app/invoices", approved: true },
  { key: "joke-monday", category: "tips", title: "Segunda-feira chegou ☕", body: "O café já está pronto? As facturas também podem estar, num minuto.", url: "/app/invoices/new", approved: true },
  { key: "joke-month-end", category: "tips", title: "Fim do mês à porta? 😅", body: "Respire fundo. Os relatórios fazem as contas, você trata do resto. 💪", url: "/app/reports", approved: true },
  { key: "joke-stubborn", category: "tips", title: "Teimosia de rascunho 🙃", body: "Um rascunho não se emite sozinho. Já tentámos convencê-lo, mas ele é teimoso.", url: "/app/invoices", approved: true },
  { key: "joke-peace", category: "tips", title: "Paz de espírito 😌", body: "Dizem que dinheiro não traz felicidade. Mas um recibo bem passado traz sossego.", url: "/app/payments", approved: true },
  // Ofertas e planos (sem preços nem descontos até à publicação da matriz)
  { key: "offer-plans", category: "offers", title: "Um plano para cada fase 🚀", body: "Do Start ao Enterprise, há um plano à medida da sua empresa. Veja qual lhe serve melhor.", url: "/app/subscription", approved: true },
  { key: "offer-volume", category: "offers", title: "Mais documentos por mês 📈", body: "Se a sua empresa está a facturar mais, há planos com mais documentos por mês. Compare-os.", url: "/app/subscription", approved: true },
];

/**
 * A mensagem seguinte da categoria para esta pessoa: primeiro as que nunca recebeu (pela ordem do catálogo),
 * depois a que recebeu há mais tempo. Só as aprovadas.
 */
export function nextMessage(
  category: PushMessage["category"],
  lastSentAt: ReadonlyMap<string, Date>,
  catalog: readonly PushMessage[] = PUSH_CATALOG,
): PushMessage | null {
  const candidates = catalog.filter((m) => m.category === category && m.approved);
  if (candidates.length === 0) return null;
  const never = candidates.find((m) => !lastSentAt.has(m.key));
  if (never) return never;
  return [...candidates].sort((a, b) => lastSentAt.get(a.key)!.getTime() - lastSentAt.get(b.key)!.getTime())[0];
}

/** Lembrete das facturas por terminar: só a contagem, nunca clientes, valores ou números. */
export function draftReminderMessage(count: number): { title: string; body: string; url: string } {
  return {
    title: "Facturas por terminar",
    body: count === 1 ? "Tem um rascunho à espera. Termine-o quando puder." : `Tem ${count} rascunhos à espera. Quer terminá-los agora?`,
    url: "/app/invoices",
  };
}
