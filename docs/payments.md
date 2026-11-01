# VN INVOICE — Pagamentos

> **Actualização 01/11/2026 (D-06 decidida):** não há pagamentos nem confirmações manuais. O fornecedor é a **EasyPay** (Banco BCS, plataforma AppyPay), com referências Multicaixa; a activação só acontece depois de reconsultar a cobrança na API. Desenho em [`consolidacao/05-servicos-externos.md`](consolidacao/05-servicos-externos.md) §9. O `MulticaixaProvider`/`EmisProvider` e a conciliação manual descritos abaixo ficam como histórico.

> Fase P0 · proposta · Versão 0.1
> **Nenhuma API, endpoint, credencial ou regra de integração da EMIS/Multicaixa foi assumida neste documento.**

## 1. Âmbito

Este módulo trata do pagamento **da subscrição da plataforma** pelo cliente VN INVOICE. Não confundir com o registo de recebimentos de facturas dos clientes das empresas — isso é `receivables`, descrito em `invoicing.md`.

Método previsto: **referência de pagamento paga em Multicaixa / ATM**, com arquitectura preparada para receber a integração oficial (iframe EMIS ou equivalente) sem reescrita.

## 2. Arquitectura

```text
  UI de subscrição
        │
        ▼
  PaymentService  (casos de uso, idempotência, estados, auditoria)
        │
        ▼
  PaymentProvider  (interface)
        ├── InternalReferenceProvider   ← Fase P3, funcional
        ├── MulticaixaProvider          ← esqueleto, aguarda documentação
        └── EmisProvider                ← esqueleto, aguarda documentação
        │
        ▼
  Webhook / callback ─▶ PaymentEventProcessor ─▶ SubscriptionService
```

```ts
interface PaymentProvider {
  readonly code: string;
  createPayment(input: CreatePaymentInput): Promise<ProviderPayment>;
  getPaymentStatus(externalId: string): Promise<ProviderPaymentStatus>;
  verifyCallback(raw: RawCallback): Promise<VerifiedCallback>; // assinatura/origem
  supportsRefund(): boolean;
}
```

O `PaymentService` só conhece a interface. Trocar de provider é registar outra implementação no registry — nenhum caso de uso muda.

### O que o `InternalReferenceProvider` faz em P3
Gera uma referência única no sistema, associada a um pagamento, com prazo de validade e valor exacto. A confirmação, enquanto não houver integração automática, entra por **conciliação**: o Super Admin confirma o pagamento na área administrativa a partir do extracto bancário, e essa confirmação passa exactamente pelo mesmo caminho de código que uma confirmação automática passará mais tarde. Isto é deliberado — quando a integração oficial chegar, o fluxo de activação já está testado em produção.

Não se simula uma entidade Multicaixa nem se inventa formato oficial de referência: o formato interno é claramente identificado como interno até haver credenciais reais.

## 3. Fluxo

```text
1. Utilizador escolhe plano e ciclo (mensal/anual)
2. Backend calcula o valor a partir de plans (nunca do cliente)
3. Backend cria payment (status=pending, idempotency_key)
4. Provider gera referência → payment_references
5. UI mostra entidade, referência, valor e prazo
6. Utilizador paga
7. Confirmação chega (callback validado ou conciliação do Super Admin)
8. PaymentEventProcessor: valida, deduplica, marca payment=paid
9. SubscriptionService activa/renova (idempotente)
10. Email de confirmação + registo em audit_logs
```

Se o pagamento expirar sem confirmação: `payment=expired`, referência inutilizada, subscrição inalterada, utilizador pode gerar novo pedido.

## 4. Estados

`pending → processing → paid` · `pending → expired` · `pending → cancelled` · `processing → failed` · `paid → refunded`

Regras:
- Só o backend altera estados. O cliente nunca envia um estado.
- `paid` é terminal excepto para `refunded`.
- Toda a transição é registada em `payment_events` com o payload bruto recebido.
- Um pagamento `expired` ou `cancelled` **nunca** volta a `pending` — cria-se um novo pagamento.

## 5. Idempotência — os quatro pontos onde tudo pode correr mal

| Risco | Protecção |
|---|---|
| Utilizador carrega duas vezes em "Pagar" | `idempotency_key` única por (tenant, plano, ciclo, janela de tempo); o segundo pedido devolve o pagamento existente com a mesma referência |
| Mesmo callback entregue várias vezes | `UNIQUE (provider, provider_event_id)` em `payment_events`; reentrega devolve 200 sem reprocessar |
| Confirmação duplicada activa o período duas vezes | `UNIQUE (payment_id)` em `subscription_periods` — barreira na base de dados, não só no código |
| Callback e conciliação manual chegam ao mesmo tempo | Transição de estado com `UPDATE … WHERE status = 'pending'` e verificação de linhas afectadas; quem perde a corrida não faz nada |

A activação de subscrição é uma função idempotente: chamada N vezes com o mesmo `payment_id`, produz exactamente o mesmo resultado que uma chamada.

## 6. Reconciliação

- Painel do Super Admin: pagamentos pendentes, confirmados, expirados, falhados e **discrepâncias** (valor recebido ≠ valor esperado, referência desconhecida, pagamento fora de prazo).
- Toda a confirmação manual exige motivo e fica registada com o utilizador que a fez.
- Exportação CSV de transacções por período para cruzar com o extracto bancário.
- Relatório diário de pagamentos pendentes há mais de X dias.

## 7. Segurança

- Valor e plano **sempre** recalculados no servidor a partir de `plans`. Um valor vindo do cliente é ignorado.
- Endpoint de callback público, mas: assinatura/origem validada conforme a documentação oficial do provider (a implementar quando existir), payload bruto guardado antes de qualquer processamento, resposta rápida e processamento assíncrono.
- Rate limiting na criação de pagamentos e no endpoint de callback.
- Segredos do provider só em variáveis de ambiente.

## 8. Testes obrigatórios

Criação de pagamento · dupla submissão devolve o mesmo pagamento · referência expirada · callback válido activa a subscrição · callback repetido não activa duas vezes · callback inválido é rejeitado e registado · valor divergente não activa e gera discrepância · confirmação manual segue o mesmo caminho · pagamento após expiração da subscrição reactiva correctamente · renovação antecipada acumula dias.
