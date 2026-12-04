# 04 · Planos e subscrições

> 01/11/2026 · Substitui `docs/subscriptions.md` (P0) nos nomes, durações e preços. Mantém a máquina de estados e as regras de idempotência da P0.
> **A estrutura da matriz (§2) foi decidida a 01/11/2026 (D-01, D-02). Só se publica no catálogo depois de respondido o IVA (D-04).** **D-04 respondido a 05/11/2026:** preços sem IVA (regime de exclusão da Versão de Negócios), com o Imposto do Selo considerado; os planos podem ser publicados no backoffice.

## 1. Conceitos (para não se confundirem)

| Conceito | Significado |
|---|---|
| **Nível** | START, ESSENCIAL, PRO, MAX, ENTERPRISE. Define os limites |
| **Duração** | Mensal (só START), Trimestral, Semestral ou Anual (só ESSENCIAL, PRO e MAX): quanto tempo o pagamento cobre |
| **Quota** | Utilizadores (simultâneos) e documentos **por mês de calendário**, seja qual for a duração |
| **Versão de plano** | Retrato imutável de preços, limites e funcionalidades num momento. Mudar um preço cria nova versão |
| **Contrato** | O que a empresa comprou: versão de plano + duração + preço pago + desconto + datas. É congelado no momento da compra |

A duração não muda a quota. Um ESSENCIAL anual tem 50 documentos em cada mês dos 12, não 600 de uma vez.

## 2. Matriz de preços (decidida a 01/11/2026, por publicar)

**Decisões do responsável (D-01 e D-02):**
- **O START é o único plano mensal.** Não tem preço trimestral, semestral nem anual.
- **ESSENCIAL, PRO e MAX não têm preço mensal.** Só existem em Trimestral, Semestral e Anual.
- **ENTERPRISE** é sempre negociado por contrato.
- **Descontos uniformes** em todos os níveis com duração longa: Semestral −5% e Anual −10%, ambos calculados sobre o preço trimestral.

| Duração | Nível | Preço total | Utilizadores | Documentos/mês |
|---|---|---:|---:|---:|
| Mensal | START | 6 500 Kz | 1 | 5 |
| Trimestral | ESSENCIAL | 20 000 Kz | 2 | 50 |
| Trimestral | PRO | 24 000 Kz | 4 | 200 |
| Trimestral | MAX | 30 000 Kz | 8 | 500 |
| Semestral | ESSENCIAL | 38 000 Kz | 2 | 50 |
| Semestral | PRO | **45 600 Kz** (era 45 000) | 4 | 200 |
| Semestral | MAX | 57 000 Kz | 8 | 500 |
| Anual | ESSENCIAL | 72 000 Kz | 2 | 50 |
| Anual | PRO | **86 400 Kz** (era 84 000) | 4 | 200 |
| Anual | MAX | 108 000 Kz | 8 | 500 |
| (negociada) | ENTERPRISE | Por contrato | Por contrato | Por contrato |

Fórmula: `semestral = trimestral × 2 × 0,95` e `anual = trimestral × 4 × 0,90`. Só o PRO mudou, porque era o único com descontos diferentes (6,25% e 12,5%).

**START confirmado (D-01a, 01/11/2026):** 6 500 Kz por mês, 1 utilizador, 5 documentos por mês. A pré-visualização do ecrã de planos era só um exemplo visual.

### Equivalente mensal (só para análise; não se mostra ao cliente como preço mensal)

| Nível | Trimestral | Semestral | Anual |
|---|---:|---:|---:|
| ESSENCIAL | 6 667 Kz | 6 333 Kz | 6 000 Kz |
| PRO | 8 000 Kz | 7 600 Kz | 7 200 Kz |
| MAX | 10 000 Kz | 9 500 Kz | 9 000 Kz |
| START | 6 500 Kz (mensal) | (não existe) | (não existe) |

## 3. Como o cliente vê os planos

Separadores **1 mês · 3 meses · 6 meses · 12 meses**, sem recarregar a página:

| Separador | Planos mostrados |
|---|---|
| 1 mês | START e ENTERPRISE («fale connosco») |
| 3 meses | ESSENCIAL, PRO, MAX e ENTERPRISE |
| 6 meses | ESSENCIAL, PRO, MAX e ENTERPRISE, com a poupança de 5% indicada |
| 12 meses | ESSENCIAL, PRO, MAX e ENTERPRISE, com a poupança de 10% indicada |

**Já visível na app:** `/app/subscription` mostra estes separadores e preços, só para consulta; os botões ficam desligados até aos pagamentos EasyPay (Fase 5). **Desde 03/11/2026 os dados vêm da base de dados** (`plan_versions`, versão 1 em rascunho, migração `subscriptions`), lidos por `src/modules/plans/catalog-store.ts`; a edição fica para o backoffice (Fase 6). Por cima, a página mostra o estado real da subscrição da empresa, os documentos do mês e os lugares.

Notas que continuam em aberto:
1. **START contra ESSENCIAL.** Num ano, 12 meses de START custam 78 000 Kz, mais do que o ESSENCIAL anual (72 000 Kz). Fica coerente com o START como porta de entrada para quem não quer compromisso; convém mostrar ao cliente do START a poupança de passar ao ESSENCIAL.
2. **IVA (D-04, decidido a 05/11/2026).** Os preços são **sem IVA**: a Versão de Negócios está no regime de exclusão e não factura IVA (declarado pelo responsável). **Imposto do Selo:** considera-se na venda da subscrição e **já está incluído no preço publicado** (declarado pelo responsável a 05/11/2026), por isso a app não acrescenta nada ao valor cobrado pela EasyPay. A taxa, a base e a forma de o declarar ficam com o contabilista (F-07, F-17). A app não afirma «IVA incluído».

## 4. Regras de subscrição

1. **Escolher a duração sem recarregar a página:** quatro separadores no cliente (§3); os dados vêm todos de uma só vez do catálogo publicado. Cada separador mostra só os níveis que têm preço nessa duração.
2. **Preços em Kz**, com o formatador da app (`1.234.567,00 Kz`, ponto nos milhares desde 03/12/2026, D-40).
3. **Catálogo central** (`plans`, `plan_versions`, `plan_prices`, `plan_limits`, `plan_features`), editável só no backoffice. **Sem preços nem limites no código.**
4. **Limites aplicados no servidor:**
   - convidar além de N utilizadores e emitir além da quota falham na API, com uma mensagem clara;
   - a UI só antecipa.
5. **Quota mensal:** contador por empresa e por mês de calendário (fuso Africa/Luanda), que recomeça a cada mês, independentemente da duração.
6. **Duração ≠ quota:** são campos separados no modelo e nunca se derivam um do outro.
7. **Limites iguais entre durações para o mesmo nível:** é uma validação do catálogo; uma versão com limites diferentes por duração é recusada.
   - **Durações permitidas por nível:** o START só aceita `MONTHLY`; ESSENCIAL, PRO e MAX só aceitam `QUARTERLY`, `SEMIANNUAL` e `ANNUAL`; o ENTERPRISE não tem preço público. Uma versão que viole isto é recusada.
8. **Sem efeito retroactivo:** um novo preço cria uma nova versão; os contratos pagos mantêm a sua até ao fim.
9. **Retrato no contrato:** `subscription_contracts` guarda a versão, a duração, o preço base, o desconto e o código promocional, o preço pago, os limites e as funcionalidades (em JSON imutável), as datas e o pagamento.
10. **ENTERPRISE:** versão de plano **privada**, ligada a um único tenant, invisível para os outros. Mesmo modelo, mesmas guardas.

### O que conta para a quota (D-03, decidido 03/11/2026)

| Conta | Não conta e nunca é bloqueado por quota |
|---|---|
| Factura, factura-recibo, factura global, factura de adiantamento, nota de débito, quando **emitidas** | **Nota de crédito e recibo**: corrigir e registar pagamentos nunca pode ficar preso a um limite comercial |
| | Pró-formas (podem ter limite próprio, se se quiser), rascunhos, duplicados, PDFs, reenvios |

### Utilizadores
- Contam todos os membros activos e os convites pendentes, incluindo o proprietário.
- **Aplicado desde 03/11/2026:** o servidor recusa o convite que passaria o limite (`USER_LIMIT_REACHED`, gancho `beforeCreateInvitation`) e volta a verificar ao aceitar (`membershipLimit` do Better Auth), para o caso de dois convites criados ao mesmo tempo. Sem assinaturas, vale para todas as empresas o limite do trial, lido do catálogo (`plans/config/trial.ts`, PRO, D-08 proposta). Reenviar um convite não ocupa outro lugar; cancelar liberta-o.
- **Num downgrade com mais utilizadores do que o permitido:**
  - ninguém é removido;
  - os convites ficam bloqueados até o proprietário desactivar membros.

## 5. Trial

- **Duração e arranque:** 30 dias, a partir da criação da empresa. A data é gravada no servidor e não reinicia.
- **Um trial por NIF** entre empresas: se o NIF já teve trial noutra empresa, o trial da nova termina (D-08, decidido 03/11/2026).
- **Limites durante o trial:** os do PRO (D-08, decidido 03/11/2026).
- **Empresas que já existiam** na base de desenvolvimento antes da Fase 4: o trial começa no dia da migração.
- **Avisos:** a 15, 7, 3 e 1 dia do fim, por email (Resend) e na app.
- **No fim, sem pagamento («expirado»), a conta fica pausada até regularizar (D-20, decidido 03/11/2026 e alargado no mesmo dia):**
  - pára tudo o que é da empresa: documentos (rascunhos, emitir, incluindo notas de crédito e recibos, anular), pagamentos, envios por email, clientes, artigos, importação, consultar, descarregar e exportar, configurações e utilizadores;
  - continua só: a subscrição (ver, escolher o plano e pagar) e a conta pessoal de cada pessoa (senha, dois passos, consentimentos, sair), que fica disponível mas não é recomendada como forma de trabalho (vulnerabilidade e protecção de dados); a ajuda e o chat também pausam e o suporte é por email quando estiver disponível;
  - a única via para regularizar é pagar;
  - no servidor: uma guarda única (`tenantAction`) recusa todas as acções e rotas da empresa menos as da subscrição; as páginas da empresa, a ajuda, o PDF e a exportação levam à página da conta pausada (`/app/pausada`) em vez de mostrarem um erro; os ganchos do Better Auth recusam convites, aceitações, mudanças de papel, saídas forçadas e alterações da empresa, mesmo pela API;
  - nada é apagado. Risco jurídico em J-12.
- **Avisos de renovação** (período pago): a 15, 7, 3 e 1 dia do fim (7, 3 e 1 no START), quando entra em atraso e quando a conta pausa, por email (textos aprovados pelo responsável a 05/11/2026 e confirmados, com o aviso de atraso já sem tolerância, a 05/12/2026, D-37) e na faixa da app. A mensagem é sempre a mesma: renovar a tempo para a conta não pausar.

## 6. Estados e transições

Mantém-se a máquina de estados da P0:

- `trialing`
- `active`
- `past_due` (sem tolerância desde 04/12/2026, D-13: fica no modelo, mas a conta passa logo a `expired` no fim do período pago)
- `expired`
- `suspended`
- `cancelled`

Todas as transições acontecem no servidor e ficam auditadas.

| Situação | Regra proposta |
|---|---|
| Renovação | Não há débito automático. A referência EasyPay de renovação é gerada 15 dias antes do fim (7 dias no START, proposta). Pagar antes do fim não faz perder dias |
| Upgrade | **Decidido (D-12):** imediato quando o nível é igual ou acima e a duração igual ou maior (sem ser o mesmo plano). Os dias que faltam do contrato em vigor convertem-se em desconto: valor pago × dias inteiros que faltam ÷ dias do contrato, aos Kz para baixo. O contrato antigo fica para trás; o novo começa no pagamento com a duração completa |
| Downgrade | **Decidido (D-12):** nível abaixo ou menos meses ficam para a renovação: o novo plano começa quando o actual acaba. Pode pedir-se a qualquer altura e cancelar enquanto não estiver pago. Ninguém sai da equipa (os convites ficam bloqueados enquanto houver pessoas a mais) e, se o mês já passou do novo limite, só se volta a emitir no mês seguinte |
| Preço | **O do dia do pedido**, congelado no pedido (decisão do responsável, 03/11/2026) |
| Pedido por pagar | Um de cada vez por empresa. Todos esperam 24 h (o prazo da referência, D-24, 04/12/2026); a renovação nunca passa do fim do período pago, quando a conta pausa (D-13). A compra começa no pagamento, também durante o trial, que termina nesse momento (escolha do cliente, está nos Termos) |
| Cancelamento | Acesso até ao fim do período pago; não há reembolso automático |
| Código promocional | **Decidido (D-21):** criado só pelo super administrador; 10, 15, 25 ou 30%; nunca ENTERPRISE; pode ser só para a primeira subscrição; validado no servidor (prazo, utilizações totais e por empresa, planos e durações); fica reservado enquanto o pedido espera e conta como usado quando é pago; nunca se junta ao desconto do upgrade. O desconto fica no pedido e depois no contrato |
| Factura da subscrição | **Decidido (D-22), na apresentação:** tudo o que se factura no mês aparece na factura desse mês, com cada desconto. O enquadramento fiscal espera pelo contabilista (F-17) |

## 7. Pagamento

**Decisão D-06 (01/11/2026): não há pagamentos manuais.** Todas as subscrições se pagam pela EasyPay (Banco BCS, plataforma AppyPay), com **confirmação automática** pelo widget (iframe), pela API e pelos webhooks. O cliente paga a referência no **Multicaixa Express ou num ATM**, ou aprova no Express (GPO) se esse método for activado. **Nos textos para o cliente não se nomeia o fornecedor:** diz-se «pagamento por referência no Multicaixa Express ou ATM». Desenho técnico e configurações no doc. 05 §9.

- **Valor:** sempre calculado no servidor a partir do catálogo e do contrato. O cliente nunca indica o valor.
- **Activação só pelo pagamento recebido pela EasyPay.** A EasyPay não confirma nada além de receber o pagamento; a única comunicação com o servidor é a API, os webhooks e a chave do widget (esclarecido pelo responsável a 03/11/2026):
  - chega o webhook da EasyPay;
  - o servidor volta a consultar a cobrança na API (`GET /charges/{id}`), porque a documentação não descreve assinatura no webhook;
  - activa só se o estado for `Success` e o valor e a nossa chave (`merchantTransactionId`) coincidirem.
- **Não existe** no backoffice nem na app um botão para marcar um pagamento como confirmado. Valores divergentes ou pagamentos sem contrato viram **discrepância** para análise, nunca activação.
- **Idempotência:**
  - `merchantTransactionId` único por tentativa de pagamento (até 15 caracteres alfanuméricos, regra da AppyPay);
  - `UNIQUE (payment_id)` no contrato;
  - cada evento recebido da EasyPay fica registado com chave única;
  - a transição de estado é condicional (`WHERE status = 'pending'`).
- **Prazos (D-24, 04/12/2026):** a referência vale 24 h, a validade configurada no portal EasyPay, e depois expira, com o pedido. A aprovação no Multicaixa Express tem cerca de 1 minuto e meio. Cada meio disponível no gateway segue a mesma dinâmica. Uma referência expirada não activa nada; o cliente gera outra.
- **Renovação:** a referência é gerada antes do fim do período (15 dias nos planos trimestrais ou mais longos; proposta de 7 dias no START, que é mensal).
- **Até haver credenciais de teste e o webhook configurado, nada se simula.** O ecrã de pagamento mostra «pagamento ainda indisponível», não uma referência inventada.
- A Versão de Negócios emite ao subscritor o documento fiscal da subscrição, conforme o enquadramento (F-17).

## 8. Modelo de dados

**Aplicado a 03/11/2026** (migração `20261103161233_subscriptions`): `plans`, `plan_versions`, `plan_prices`, `subscriptions`, `subscription_contracts`, `usage_counters`, mais `trial_claims` (um trial por NIF) e `subscription_notices` (cada aviso uma vez). Os limites e as funcionalidades ficam em JSON na versão, como abaixo. Ficam para a Fase 5: `payments`, `payment_events` e `promo_codes` (o contrato guarda o código promocional como texto até lá).

**Aplicado a 03/11/2026** (migração `20261103200000_subscription_orders`): `promo_codes` (percentagem 10/15/25/30, planos sem ENTERPRISE, prazo, utilizações; só se desactiva, nunca muda nem se apaga) e `subscription_orders` (pedido com o preço do dia, o desconto dos dias ou o do código, nunca os dois, o valor a pagar coerente e um só por pagar por empresa; depois de feito só o estado muda, uma vez). O contrato continua a nascer só do pagamento (Fase 5), a partir do pedido pago. Ficam para a Fase 5: `payments` e `payment_events`.

Rascunho original:

```
plans                (code: START|ESSENCIAL|PRO|MAX|ENTERPRISE, name, public)
plan_versions        (plan_id, version, status: draft|published|retired, tenant_id NULL|uuid para ENTERPRISE privado,
                      limits jsonb {users, documentsPerMonth}, features jsonb, published_at, published_by)
plan_prices          (plan_version_id, duration: MONTHLY|QUARTERLY|SEMIANNUAL|ANNUAL, amount numeric(18,2), currency 'AOA')
                      -- validação: START só MONTHLY; ESSENCIAL/PRO/MAX só QUARTERLY|SEMIANNUAL|ANNUAL
promo_codes          (code, kind, value, valid_from, valid_to, max_uses, used, eligible jsonb, approved_by)
subscriptions        (tenant_id UNIQUE, status, trial_ends_at, current_contract_id, …)
subscription_contracts (tenant_id, plan_version_id, duration, base_amount, discount_amount, promo_code_id,
                      paid_amount, limits_snapshot jsonb, features_snapshot jsonb, starts_at, ends_at,
                      payment_id UNIQUE, created_at)               -- só INSERT
usage_counters       (tenant_id, month 'AAAA-MM', documents_issued, UNIQUE(tenant_id, month))
payments             (tenant_id, contract_draft jsonb, amount, currency 'AOA', provider 'EASYPAY',
                      merchant_transaction_id UNIQUE, provider_charge_id UNIQUE NULL, reference_number, entity,
                      due_date, status: pending|paid|expired|failed|discrepancy, application_fee_amount, paid_at)
payment_events       (payment_id, source: webhook|poll, provider_event_key UNIQUE, raw jsonb, verified bool, received_at)  -- só INSERT
```
