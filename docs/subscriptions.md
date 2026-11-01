# VN INVOICE — Subscrições e período experimental

> **Actualização 01/11/2026:** Nomes, durações, preços e quotas substituídos por [`consolidacao/04-planos-e-subscricoes.md`](consolidacao/04-planos-e-subscricoes.md). Mantém-se a máquina de estados; o Vercel Cron passa a tarefa agendada no Contabo.

> Fase P0 · proposta · Versão 0.1

## 1. Planos

Estrutura configurável pelo Super Admin (`plans`, `plan_limits`, `plan_features`). **Nenhum preço, limite ou nome de plano fica no código.**

| Plano (código) | Papel comercial |
|---|---|
| `trial` | Período experimental de 30 dias, atribuído automaticamente |
| `starter` | Empresário individual / micro |
| `professional` | PME |
| `business` | Empresa com equipa e múltiplas séries |
| `enterprise` | Preço sob consulta, limites elevados |

Cada plano define: preço mensal, preço anual, número de utilizadores, documentos por mês, clientes, produtos, armazenamento e funcionalidades activas. Os valores são propostos ao Super Admin no arranque, mas ficam **inactivos até ele confirmar** — não se lançam preços inventados.

## 2. Período experimental de 30 dias

### Regras
- Começa no momento em que a **empresa** é criada (não no registo do utilizador), e `trial_started_at` / `trial_ends_at` são gravados nesse instante, dentro da transacção de criação.
- Duração: 30 dias corridos, configurável por `plans.trial_days`.
- A expiração é sempre calculada a partir da coluna gravada. **Nunca** a partir de sessão, cookie, localStorage ou data do cliente.
- Logout, novo login, mudança de navegador ou de dispositivo não reiniciam nada.
- Uma empresa (tenant) tem direito a **um** trial. Reactivar uma conta expirada faz-se por pagamento, não por novo trial.

### Anti-abuso
| Controlo | Efeito |
|---|---|
| Email verificado obrigatório antes de criar empresa | Trava criação automatizada |
| `UNIQUE (tax_id)` entre tenants activos | Mesmo NIF não abre segunda conta com novo trial |
| Rate limiting no registo por IP | Trava criação em massa |
| Sinalização ao Super Admin de registos com NIF/nome/IP semelhantes | Revisão humana em vez de bloqueio cego |

Nota: um utilizador legítimo pode ter várias empresas com NIFs diferentes — o sistema permite-o. O que se bloqueia é a repetição do mesmo NIF.

## 3. Máquina de estados

```text
                 (criação da empresa)
                          │
                          ▼
                     ┌─────────┐  pagamento confirmado   ┌────────┐
                     │trialing │ ──────────────────────▶ │ active │
                     └─────────┘                          └────────┘
                          │                                │     ▲
             30 dias sem pagamento                fim do período  │ pagamento
                          │                                │      │ confirmado
                          ▼                                ▼      │
                     ┌─────────┐                      ┌──────────┐│
                     │ expired │◀── fim da tolerância ─│ past_due ├┘
                     └─────────┘                      └──────────┘
                          │                                │
              acção do Super Admin              cancelamento pelo cliente
                          ▼                                ▼
                     ┌───────────┐                    ┌───────────┐
                     │ suspended │                    │ cancelled │
                     └───────────┘                    └───────────┘
```

Transições permitidas (tudo o resto é rejeitado pelo backend):

| De | Para | Gatilho |
|---|---|---|
| — | `trialing` | criação da empresa |
| `trialing` | `active` | pagamento confirmado |
| `trialing` | `expired` | `trial_ends_at` ultrapassado sem pagamento |
| `active` | `past_due` | `current_period_end` ultrapassado sem renovação |
| `past_due` | `active` | pagamento confirmado |
| `past_due` | `expired` | fim do período de tolerância |
| `expired` | `active` | pagamento confirmado |
| qualquer | `suspended` | acção do Super Admin (com motivo registado) |
| `active`/`trialing` | `cancelled` | pedido do proprietário |

`cancel_at_period_end`: cancelar não corta o acesso imediatamente — o período pago é respeitado até ao fim.

## 4. Comportamento por estado

**Durante o trial**
- Todas as funcionalidades do plano de trial disponíveis.
- Contador de dias restantes visível no cabeçalho.
- Avisos por email e na aplicação a 15, 7, 3 e 1 dia do fim.

**Depois do trial sem subscrição (`expired`)**
- Emissão de documentos, criação de clientes e de produtos bloqueadas (HTTP 402 na API, ecrã explicativo na UI).
- **Continuam disponíveis:** consulta de tudo o que já existe, download de PDFs, exportação de dados, gestão da conta e pagamento de um plano.
- **Nada é apagado.** Nem ao fim de 30 dias, nem ao fim de um ano. A eliminação de dados só acontece a pedido explícito do proprietário.

## 5. Renovação e activação

A activação é feita **exclusivamente pelo backend**, ao confirmar um pagamento:

```text
pagamento confirmado
  → verificar se já existe subscription_period com este payment_id  (idempotência)
  → se existir: não fazer nada, devolver sucesso
  → se não existir, numa única transacção:
        criar subscription_period (starts_at, ends_at, payment_id)
        actualizar subscriptions (status=active, plan_id, current_period_*)
        registar audit_log
  → enviar email de confirmação
```

Cálculo de `starts_at`: se a subscrição ainda estiver dentro do período actual, o novo período começa no fim do actual (não se perdem dias pagos); caso contrário começa na data de confirmação.

## 6. Tarefas agendadas

| Tarefa | Frequência | Acção |
|---|---|---|
| `subscriptions:expire-trials` | diária | `trialing` com `trial_ends_at` passado → `expired` + email |
| `subscriptions:mark-past-due` | diária | `active` com período terminado → `past_due` + email |
| `subscriptions:end-grace` | diária | `past_due` fora da tolerância → `expired` |
| `subscriptions:notify` | diária | avisos a 15/7/3/1 dias |
| `payments:expire-references` | horária | referências vencidas → `expired` |
| `usage:reset-counters` | mensal | reinício de contadores mensais |

Implementação em Vercel Cron a chamar Route Handlers protegidos por segredo. **Todas as tarefas são idempotentes**: correr duas vezes no mesmo dia não produz efeito duplicado.

## 7. Testes obrigatórios

Trial criado com data correcta · trial não reinicia após logout/login · expiração no dia certo (incluindo fuso e mudança de mês) · bloqueio correcto após expiração · leitura e exportação continuam a funcionar após expiração · activação por pagamento · pagamento duplicado não estende o período duas vezes · renovação antecipada não perde dias · cancelamento respeita o período pago · suspensão por Super Admin · limites de plano aplicados na fronteira exacta.
