# Consolidação da arquitectura: índice, análise e decisões pendentes

> 01/11/2026 · Etapa de **teoria antes da prática**: só documentação. Nenhum código, dependência, migração ou serviço externo foi instalado ou ligado nesta etapa.
> Estado de partida: commit `1f26cb2` (`main`).

## 1. Entregáveis

| # | Entregável | Ficheiro |
|---|---|---|
| 1 | CLAUDE.md actualizado | [`/CLAUDE.md`](../../CLAUDE.md) |
| 2 | Instruções obrigatórias | [`/INSTRUCOES_OBRIGATORIAS.md`](../../INSTRUCOES_OBRIGATORIAS.md) |
| 3 | Arquitectura geral | [01-arquitectura-geral.md](01-arquitectura-geral.md) |
| 4 | Matriz de responsabilidades das tecnologias | [02-matriz-tecnologias.md](02-matriz-tecnologias.md) |
| 5 | Arquitectura do backoffice | [03-backoffice.md](03-backoffice.md) |
| 6 | Planos e subscrições | [04-planos-e-subscricoes.md](04-planos-e-subscricoes.md) |
| 7 | Integração dos serviços externos | [05-servicos-externos.md](05-servicos-externos.md) |
| 8 | Pendências fiscais e jurídicas | [06-pendencias-fiscais-juridicas.md](06-pendencias-fiscais-juridicas.md) |
| 9 | Plano de implementação faseado | [07-plano-implementacao.md](07-plano-implementacao.md) |
| 10 | Matriz de riscos e testes | [08-riscos-e-testes.md](08-riscos-e-testes.md) |

Os documentos da Fase P0 (`docs/architecture.md`, `authentication.md`, `authorization.md`, `subscriptions.md`, `database.md`, `deployment.md`, `roadmap.md`) **mantêm-se como histórico**. Cada um tem agora uma nota no topo a indicar o que foi substituído. Onde houver conflito, prevalecem os documentos desta pasta.

## 2. Auditoria do repositório (resumo)

### O que existe e se mantém
- **Aplicação:** Next.js 16.4, React 19.3, TypeScript estrito, Tailwind 4 e decimal.js. Não há outras dependências de produção.
- **Domínio de facturação** (`src/modules/invoicing`, `documents`, `customers`, `products`, `company`, `exchange-rates`, `taxpayer-lookup`, `import`): rascunhos, pró-forma, notas de crédito e débito, recibos, factura global e de adiantamento, saldos e indicadores. Tem 161 testes.
- **Fiscal Engine M1** (`src/modules/fiscal-engine`): catálogo versionado com estado por regra. Só as regras internas estão activas.
- **Integração AGT** (`src/modules/agt`): só no servidor, testada localmente com mocks. Não foi homologada nem contactada.
- **Servidor Contabo** preparado (6 vCPU, 12 GB RAM, 200 GB), com o domínio `vninvoice.co.ao` e uma página provisória.

### Conflitos e lacunas encontrados
| # | Conflito | Onde | Resolução proposta |
|---|---|---|---|
| C1 | A P0 previa **Supabase Auth + Vercel**; a infraestrutura mudou para Contabo a 29/10/2026 | `architecture.md`, `authentication.md`, `deployment.md`, `roadmap.md` | Better Auth na app, Postgres próprio. Notas de substituição nos documentos antigos |
| C2 | Os nomes de planos da P0 (`starter`, `professional`, `business`) não coincidem com os novos (START, ESSENCIAL, PRO, MAX, ENTERPRISE) | `subscriptions.md`, `database.md` | Adoptar os novos códigos (doc. 04) |
| C3 | **Os dados vivem só no localStorage do browser**: não há base de dados, utilizadores nem isolamento real | toda a app | A Fase 1 do plano é a base de dados, antes de qualquer serviço externo |
| C4 | A P0 previa 7 dias para os convites; o Better Auth usa 48 h por omissão | `authentication.md` | Configurável; proposta: 7 dias (decisão D-09) |
| C5 | O tipo `FiscalRule` não tem campos próprios para tipo de operação, artigo e disposição, condições de aplicação e histórico de versões, que o §6 da instrução exige | `fiscal-engine/domain/types.ts` | Alargar o modelo na Fase 9, sem alterar o cálculo (doc. 06 §4) |
| C6 | O Sentry self-hosted precisa de 16 GB de RAM, mais do que o servidor tem | requisitos oficiais | Sentry na versão cloud, com limpeza de dados (doc. 05) |
| C7 | O Chatwoot precisa de 4 GB de RAM no mínimo, mais Redis e Postgres próprios. No mesmo servidor compete com a facturação | requisitos oficiais | Segundo servidor ou Chatwoot Cloud (decisão D-05) |
| C8 | Brevo e Listmonk sobrepõem-se (listas, campanhas). O Listmonk precisa de um servidor SMTP para enviar | doc. oficial Listmonk | Fronteira de responsabilidades e origem única de consentimento (doc. 05 §5) |
| C9 | No Resend, a região de envio pode ser a UE, mas os dados de conta e os registos ficam nos EUA | doc. Resend (regiões) | Questão de protecção de dados para o jurista (doc. 06, J-07) |
| C10 | A matriz de preços proposta tinha incoerências (descontos irregulares no PRO; dúvida sobre que níveis são mensais) | instrução §5 | **Resolvido a 01/11/2026** (D-01, D-02): só o START é mensal; descontos uniformes. START confirmado (D-01a) |
| C11 | O `docs/roadmap.md` (P1 a P6) e as «Fases 3/5/6/8» dos ecrãs provisórios não coincidem | `roadmap.md`, `ModulePlaceholder` | O plano do doc. 07 passa a ser a referência; os rótulos dos ecrãs são actualizados quando cada fase arrancar |

## 3. Decisões que precisam da sua aprovação

Até serem aprovadas, ficam como **propostas**. Nada disto é implementado sem resposta.

| ID | Decisão | Proposta | Doc. |
|---|---|---|---|
| **D-01** ✅ | Matriz de preços | **Decidido 01/11/2026.** Descontos uniformes: Semestral −5% e Anual −10% sobre o trimestral. O PRO passa a 45 600 Kz (semestral) e 86 400 Kz (anual) | 04 |
| **D-01a** ✅ | Preço e quota do START | **Decidido 01/11/2026.** 6 500 Kz/mês, 1 utilizador, 5 documentos/mês. O ecrã de planos era só exemplo | 04 |
| **D-02** ✅ | Planos e durações | **Decidido 01/11/2026.** O START é o único mensal. ESSENCIAL, PRO e MAX só em Trimestral, Semestral e Anual. ENTERPRISE por contrato. O separador «1 mês» mostra só START e ENTERPRISE | 04 |
| **D-03** | O que conta para a quota mensal | Contam as facturas, facturas-recibo, globais, de adiantamento e notas de débito emitidas. **Não contam, nem são bloqueados:** notas de crédito, recibos, pró-formas e rascunhos | 04 |
| **D-04** | Os preços incluem IVA? | Depende do regime da Versão de Negócios (pergunta ao contabilista F-17) | 04, 06 |
| **D-05** ✅ (Chatwoot) | Onde correm o Chatwoot, o Listmonk e o Umami | **Chatwoot decidido 03/11/2026 pelo responsável:** auto-alojado, edição comunitária. Em desenvolvimento em Docker local (`compose.chatwoot.yaml`); em produção no servidor auxiliar Contabo, separado da facturação. Listmonk e Umami continuam por decidir | 01, 05 |
| **D-06** ✅ | Como se confirmam os pagamentos | **Decidido 01/11/2026.** Não há pagamento nem confirmação manual. Todos os pagamentos passam pela EasyPay, com confirmação automática pelo widget (iframe), API e webhooks; a activação só acontece depois de reconsultar a API. Configurações previstas e perguntas E-01 a E-10 no doc. 05 §9 | 03, 04, 05 |
| **D-07** | Personificação de clientes pela equipa | Desligada. O suporte vê metadados; abrir o conteúdo de uma empresa exige o consentimento dela e fica auditado | 03 |
| **D-08** | Limites do trial | Limites do PRO durante 30 dias, um trial por NIF | 04 |
| **D-09** | Validade dos convites | 7 dias | 01 |
| **D-10** | Brevo e Listmonk: entrada | Fase 7: primeiro o Brevo (comercial). O Listmonk entra só quando houver newsletter regular | 05 |
| **D-11** | Região do Sentry | Região UE, se o plano a oferecer | 05 |
| **D-12** | Upgrade e downgrade a meio do período | Upgrade imediato com crédito proporcional dos dias não usados; downgrade só na renovação | 04 |
| **D-13** | Tolerância depois do fim do período | 7 dias de «pagamento em atraso» antes de expirar | 04 |
| **D-14** | Contabilista e jurista | Designar ambos (bloqueiam o doc. 06 inteiro) | 06 |
| **D-15** ✅ | Código QR na activação do 2FA | **Decidido 03/11/2026.** `qrcode` 1.5.4, gerado no servidor só para o endereço `otpauth://` da própria conta (emissor «VN INVOICE»). O link e a chave escrita à mão continuam | 01, 02 |
| **D-16** ✅ | Turnstile em produção | **Decidido 03/11/2026.** Widget «VN INVOICE produção» (modo gerido) criado na Cloudflare. As chaves vão só para os segredos do servidor de produção, nunca para o repositório nem para o `.env.local`. A chave secreta apareceu numa captura de ecrã da sessão: **rodar antes de ligar** (`TURNSTILE_ENABLED=true`). Em desenvolvimento continua desligado. **Chave secreta rodada a 03/11/2026** («Successfully rotated widget secret»); a nova não foi lida nem mostrada e vai da Cloudflare directamente para os segredos de produção | 05 |
| **D-19** ✅ | Notificações push (Web Push) | **Aprovado 03/11/2026 pelo responsável** (plano A–E). Web Push normalizado (RFC 8030/8291/8292) com a biblioteca `web-push` 3.6.7 (guia oficial do Next.js 16, «Progressive Web Apps»), chaves VAPID, `manifest` e service worker só para push. Três categorias com caixa própria e prova em `consent_events`: lembretes da conta (facturas por terminar), dicas e piadinhas, ofertas. Horas de Luanda (lembretes 8h às 21h, marketing 10h às 19h), marketing no máximo 1 por dia e 3 por semana, ofertas 1 por semana, um lembrete por rascunho. Emoji nas mensagens de marketing (pedido do responsável). Mensagens do catálogo só saem depois de aprovadas. Doc. 05 §11 |
| **D-18** ✅ | Content Security Policy | **Aplicada 03/11/2026** (plano aprovado pelo responsável): CSP com nonce por pedido no `proxy.ts`, segundo o guia oficial do Next.js 16; todas as páginas passam a ser geradas no pedido (`connection()` no layout raiz). Estilos em linha permitidos (atributos `style` e o SDK do Chatwoot); scripts não. Turnstile, Chatwoot e EasyPay só entram quando ligados | 02, 05 |
| **D-17** ✅ | PDF dos documentos e onde se guarda o original | **Decidido 03/11/2026 pelo responsável.** React-PDF (`@react-pdf/renderer` 4.9.0), gerado no servidor. O original guarda-se no Postgres (tabela `document_pdf`, BYTEA) com SHA-256, tamanho, tipo, versão do modelo e data de emissão; sem substituição nem apagamento. Armazenamento de objectos fica para quando o volume o justificar | 02, 05 |
