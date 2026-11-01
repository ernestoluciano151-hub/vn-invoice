# VN INVOICE: levantamento geral

> **Actualização 01/11/2026:** As propostas das secções 4 a 7 foram aprovadas e consolidadas em [`consolidacao/`](consolidacao/00-indice-e-decisoes.md).

> 01/11/2026 · Estado real do repositório no commit `1f26cb2`.
> As secções 4 a 7 são **propostas** para o responsável decidir. Nenhum serviço externo foi contratado nem ligado.
> O VN INVOICE **não está certificado nem homologado pela AGT**.

---

## 1. O que já está feito

### Infraestrutura
- Servidor Contabo VPS (Ubuntu 24.04, região UE). Configuração:
  - acesso só por chave SSH;
  - firewall com as portas 22, 80 e 443;
  - fail2ban, actualizações automáticas, Docker e backup automático do painel Contabo.
- Domínio `vninvoice.co.ao` registado na Interweb, com uma página provisória servida pelo Caddy.
  - O HTTPS só pode ser emitido depois de a delegação `.ao` ficar pública.
- Detalhe em `docs/infra/servidor-contabo.md`.

### Base técnica e fiscal
- Next.js 16, React 19, TypeScript estrito e design system Liquid Glass.
- Módulo de integração AGT (`src/modules/agt/`). Inclui:
  - assinaturas JWS, séries, submissão, polling e erros;
  - funciona e está testado só localmente, sem credenciais e sem contacto com a AGT.
- Fiscal Engine M1 (`src/modules/fiscal-engine/`):
  - catálogo de 205 regras investigadas em fontes oficiais;
  - **nenhuma regra legal está activa** até haver revisão profissional (P-LEG-07).
- Registo de conformidade em `docs/compliance/REGISTO_DE_CONFORMIDADE.md`, com requisitos, fontes e pendências.

### Funcionalidades (todas com dados guardados só no browser, em localStorage)

| Área | O que faz |
|---|---|
| Produtos e serviços | Cadastro com taxa de IVA e motivo de isenção; importação de artigos do FactPlus |
| Clientes | Cadastro e preenchimento pelo NIF (consulta ao Portal do Contribuinte) |
| Câmbio | Taxas do BNA |
| Empresa | Configurações e dados que entram nos documentos |
| Documentos | Editor com rascunhos, lista, detalhe, histórico e duplicação |
| Pró-forma | Emissão (série PP, sem valor fiscal), validade, resposta do cliente, conversão e anulação com motivo |
| Notas de crédito e débito | Nascem da factura de origem, com menção «anulação» ou «rectificação», motivo obrigatório e limites por linha |
| Recibos | Um recibo paga vários documentos do mesmo cliente, também em parte; anulação com motivo |
| Factura global e de adiantamento | Período e data por linha; ligação do adiantamento à factura final, sem desconto (P-LEG-09) |
| Pagamentos | Por receber, vencido, recebido no mês e lista de recibos |
| Dashboard | Hoje/mês/ano com comparação anual, gráfico mensal, antiguidade da dívida, quem mais deve, resumo por trimestre e atalhos |

**A emissão de documentos fiscais está bloqueada** (`FISCAL_ISSUE_BLOCKED`): só a pró-forma é emitida. As facturas, notas e recibos ficam em rascunho até haver homologação e séries comunicadas.

### Qualidade
- 161 testes automáticos a passar, mais lint e typecheck.
- Verificação no browser em computador e em telemóvel (375px).

---

## 2. O que falta fazer

Ordem proposta. Cada fase só fecha com os seus testes a passar.

| # | Bloco | Conteúdo | Depende de |
|---|---|---|---|
| 1 | **Base de dados** (Fase 3) | PostgreSQL + Prisma; passar tudo do localStorage para o servidor; numeração com bloqueio de série; documentos emitidos imutáveis; auditoria | (nenhuma) |
| 2 | **Autenticação e empresas** (Fase 4) | Registo, verificação de email, login, recuperação de senha, convites, papéis, isolamento entre empresas (secção 4) | 1 |
| 3 | **PDF e envio por email** | PDF fiel ao papel, envio ao cliente, cópia guardada | 1, email transaccional |
| 4 | **Relatórios** (Fase 5) | Por período, cliente e estado; exportações | 1 |
| 5 | **Subscrições e trial** (Fase 6) | Planos, trial de 30 dias, estados, avisos e bloqueio (secção 5) | 2 |
| 6 | **Pagamento da subscrição** | Referência interna com confirmação manual; Multicaixa/EMIS quando houver contrato e documentação | 5 |
| 7 | **Backoffice (Super Admin)** | Gestão de empresas, subscritores, pagamentos, suspensões e auditoria (secção 6) | 2, 5 |
| 8 | **Deploy de produção** (Fase 8) | Dockerfile, `compose.production.yaml`, HTTPS, backups fora do servidor, monitorização | 1 |
| 9 | **Certificação AGT** | Validação do software, credenciais de homologação, testes, séries, SAF-T (AO) | Respostas da secção 3 |
| 10 | **Activação das regras fiscais** | Revisão profissional do registo de regras; activar uma a uma | Contabilista e jurista |
| 11 | **Legal e lançamento** | Termos, política de privacidade, protecção de dados, página de estado, contacto de suporte | Jurista |

Pendências operacionais já conhecidas:
- **Delegação do domínio `.ao`:** confirmar que ficou pública e que o HTTPS foi emitido.
- **Resend:** concluir a verificação DNS (SPF, DKIM e DMARC) do domínio.
- **Documentação AGT v2:** ler e comparar com a v1 (P-AGT-13), antes de mexer na integração.
- **`docs/deployment.md` e `docs/authentication.md`:** ainda falam de Supabase e Vercel. Actualizar quando a secção 4 for decidida.

---

## 3. Perguntas para o contabilista, o jurista e a AGT

Fontes: `REGISTO_DE_CONFORMIDADE.md` (P-LEG, P-AGT), `docs/fiscal-engine/review-questions.md` (A, B, C, D) e as dúvidas levantadas nas sessões de trabalho. **Até haver respostas, nenhuma destas regras é activada.**

### 3.1 Contabilista

**Perfil fiscal da Versão de Negócios**
1. A empresa está no regime simplificado ou no regime geral do IVA?
   - O responsável indicou regime simplificado, mas o FactPlus mostra «Regime Geral».
   - É preciso o comprovativo do Portal do Contribuinte. (A1)
2. Deve usar-se a menção do regime simplificado (M00) ou a isenção «art. 12.º n.º 1 d)» (M13), que o FactPlus aplicou em 72 dos 78 artigos?
   - É preciso rectificar documentos já emitidos? (A1a, P-LEG-06)
3. Cada artigo do catálogo está bem enquadrado? Por exemplo, kits fotovoltaicos, transporte, TPA e serviços. (A2)
4. A empresa pratica só operações isentas? (A3)
5. A empresa é Grande Contribuinte ou fornecedora do Estado?
   - Está obrigada à facturação electrónica desde 1/1/2026?
   - Tem facturas de 25 M Kz ou mais? (A1b, A6)
6. Que SAF-T entrega hoje (facturação, inventário, contabilidade) e com que software? (A7)

**Impostos no documento**
7. Os recibos e as facturas-recibo estão sujeitos ao Imposto do Selo de 1% (verba 23.3)?
   - Quem o liquida? Repercute-se no cliente?
   - Abrange TPA e transferências?
   - Como se trata no regime simplificado? (A1c, A3, P-LEG-08, D7)
8. Que clientes são entidades cativadoras de IVA (Estado, bancos, seguradoras, telecomunicações, petrolíferas)?
   - Que percentagem retém o Estado via SIGFE? (A4, A1b, P-LEG-05)
9. Em que serviços o cliente retém Imposto Industrial (6,5%)?
   - A base é com ou sem IVA?
   - O limiar de 20 000 Kz aplica-se por factura ou por contrato? (A5, D6)
10. Projectos de interesse público (OGE 2026): o fornecedor isenta ou liquida IVA com cativação? (D3)

**Documentos e correcções**
11. Quais são os dois casos de anulação directa (sem nota de crédito) previstos no DP 71/25, e em que condições se aplicam? (P-LEG-02)
12. Como se faz e se guarda a prova de que o cliente teve conhecimento da anulação ou rectificação por nota de crédito, num sistema online? (P-LEG-02, B7)
13. Um recibo emitido por engano pode ser anulado com motivo, com a factura a voltar a ficar em aberto? Qual é a base legal? Ou tem de existir outro procedimento?
14. Como se regulariza a factura de adiantamento na factura final, e com que menções? (P-LEG-09)
    - por linha negativa;
    - por nota de crédito;
    - por outra forma.
15. Que códigos SAF-T (AO) correspondem a cada meio de pagamento (transferência, cartão, cheque, numerário, Multicaixa e outros)? (P-LEG-04)
    - Os 12 rótulos foram copiados do FactPlus; os códigos não foram observados.
16. Prazo e condições para regularizar IVA por nota de crédito. (D4)

**A própria subscrição do VN INVOICE**
17. Que documento deve a Versão de Negócios emitir aos subscritores pela subscrição (factura, factura-recibo) e com que IVA?
18. Um serviço de software por subscrição tem retenção na fonte quando o cliente é uma empresa?

### 3.2 Jurista

19. Qual é o diploma da facturação electrónica em vigor? (P-LEG-01)
    - Quem está abrangido?
    - Prazos de comunicação.
    - Regime de contingência.
    - Penalização por atraso de mais de 24 h.
20. Qual é o texto em vigor do art. 12.º do CIVA depois da Lei 14/23 (renumeração e revogações) e a numeração dos Anexos? (B1, D2)
21. As medidas da Lei 14/25 (OGE 2026) são anuais ou permanentes? (B2)
22. As isenções do art. 15.º f) a h) continuam a ser isenção na factura ou passaram a restituição? (B3)
23. Imposto do Selo: quem é o sujeito passivo, e que menção de isenção deve constar do recibo? (B4, B5)
24. **Conservação:**
    - Qual é o prazo de conservação: 5 anos?
    - Aplica-se aos dados guardados pelo SaaS?
    - Quem responde por eles quando o subscritor deixa de pagar? (B6, P-LEG-02)
25. **Protecção de dados pessoais (Lei n.º 22/11, a confirmar a versão em vigor):**
    - É preciso registar ou notificar a Agência de Protecção de Dados?
    - O alojamento no Contabo (União Europeia) é transferência internacional de dados? Precisa de autorização?
26. **Chaves da AGT:**
    - Num SaaS com várias empresas, quem pode guardar e usar a chave privada de cada contribuinte?
    - Que contrato ou mandato é preciso? (P-AGT-09)
27. Termos de serviço, política de privacidade e consentimento para email marketing.

### 3.3 AGT (técnico)

28. **Certificação do software:**
    - Qual é o procedimento de validação ou certificação de um SaaS multi-empresa?
    - Como se obtém o `softwareValidationNumber`? (P-AGT-10, C6)
29. A documentação v2 da facturação electrónica substitui a v1? (P-AGT-13, C1)
30. **SAF-T (AO):**
    - Onde está o XSD oficial em vigor, e que versão?
    - Como se representam o IVA cativo, as retenções e o Selo? (P-LEG-04, C4, D8)
31. **Assinaturas:**
    - A assinatura com hash encadeado (DE 74/19) e as assinaturas JWS são ambas exigidas?
    - O DE 74/19 continua em vigor? (C3, D10)
32. **Pormenores técnicos ainda em aberto:**
    - canonicalização JWS;
    - `typ`;
    - payloads de `jwsSignature`;
    - `signatureVersion`;
    - URLs de homologação;
    - `companyName`;
    - limites de polling;
    - `submissionUUID`;
    - momento da validação das assinaturas. (P-AGT-01 a 08, 11, 12)
33. **Isenções:**
    - Os anexos 6.1 a 6.6 estão publicados?
    - A tabela de isenções está actualizada face à Lei 14/23?
    - M10 e M16 ainda valem? (P-AGT-07, C2, D1)
34. Arredondamento oficial do IVA (por linha ou por total) e tolerância na validação. (D5)
35. Prazo oficial para submeter documentos emitidos em contingência. As fontes dão 24 h, 40 dias ou 45 dias. (D9)
36. A pró-forma não consta da lista de tipos. Pode ser emitida fora da facturação electrónica, como documento não fiscal? (AGT-DOC-05)

Pré-requisito: **designar o contabilista e o jurista** (P-LEG-07). Sem isso, nada de fiscal se activa.

---

## 4. Contas, registo e login (proposta)

Mudou desde a Fase P0: o Supabase Auth saiu com a mudança para o Contabo. A identidade passa a viver na nossa base de dados.

### Recomendação

| Necessidade | Proposta | Porquê | Alternativas |
|---|---|---|---|
| Registo, login, sessões, recuperação de senha, verificação de email, 2FA, empresas com vários utilizadores | **Better Auth** (biblioteca open source em TypeScript, dentro da app Next.js, dados no nosso PostgreSQL via Prisma) | Sem custo por utilizador; dados ficam connosco; tem 2FA, organizações e limitação de tentativas | Auth.js (fraco para email+senha); Keycloak ou Zitadel (servidor de identidade à parte, mais pesado); Clerk (pago por utilizador, dados fora) |
| Emails do sistema (verificação, recuperação, convites, avisos de trial, envio de facturas) | **Resend** (já iniciado; falta o DNS) | Simples, bom para Next.js | Amazon SES, Postmark, Brevo (transaccional) |
| Protecção contra robôs no registo e login | **Cloudflare Turnstile** | Gratuito, discreto para o utilizador | hCaptcha |
| Emails descartáveis | Lista aberta de domínios descartáveis, guardada no servidor | Sem serviço externo | (nenhuma) |
| Login com Google (opcional, mais tarde) | Better Auth (fornecedor Google) | Menos senhas esquecidas | (nenhuma) |

### Como funciona

**Registo de um novo subscritor**
1. Nome, email e senha. Passa pelo Turnstile e pelo limite de tentativas por IP.
2. Email de verificação. Sem email verificado não se cria empresa.
3. «Criar empresa»: o NIF é consultado no Portal do Contribuinte e preenche nome e morada.
4. Numa só transacção nascem a empresa, o utilizador como proprietário e o trial de 30 dias.

**Login**
- Email e senha. A sessão fica num cookie seguro.
- 2FA opcional, obrigatório para o Super Admin.
- Com várias empresas, escolhe-se a empresa activa. Fica guardada no servidor, nunca no URL.

**Recuperação de senha**
- Link de uso único e curta duração.
- Ao mudar a senha, todas as sessões terminam e chega um email de aviso.
- A mensagem é sempre a mesma, exista ou não a conta, para não revelar emails registados.

**Convites**
- O proprietário ou administrador convida por email, com um papel.
- O convite expira em 7 dias e conta para o limite de utilizadores do plano.

### Protecção contra contas duplicadas e abuso do trial
- **Email:**
  - único, normalizado (minúsculas, sem espaços);
  - não se aceitam domínios descartáveis.
- **NIF:** único entre empresas activas. O mesmo NIF não abre um segundo trial.
- **Trial:** um por empresa. Reactivar uma conta expirada faz-se por pagamento.
- **Limites de tentativas:**
  - registo e login por IP e por email;
  - bloqueio progressivo depois de falhas.
- **Sinais para revisão humana no backoffice:** NIF, nome, telefone ou IP parecidos com outra conta. Não se bloqueia às cegas, porque o mesmo dono pode ter várias empresas.
- **Telefone verificado por SMS:** opcional, mais tarde. O fornecedor de SMS para Angola está por escolher e confirmar.

### Clientes das empresas (os destinatários das facturas)
- Não fazem login no VN INVOICE.
- Recebem a factura por email, com link de consulta e PDF.
- O NIF de cada cliente é validado na consulta ao Portal do Contribuinte, quando houver.

---

## 5. Subscrição: o que acontece quando o trial acaba (proposta, já desenhada em `docs/subscriptions.md`)

### Regras
- O trial começa quando a **empresa** é criada e dura 30 dias.
- A data de fim é gravada no servidor. Logout, outro browser ou outro dispositivo não reiniciam nada.

### Avisos e estados
- **Avisos:** a 15, 7, 3 e 1 dia do fim, por email e na aplicação, com um contador de dias no cabeçalho.
- **No fim do trial sem pagamento (estado «expirado»):**
  - **fica bloqueado:** emitir documentos, criar clientes e criar produtos;
  - **continua disponível:** consultar tudo, descarregar PDFs, exportar os dados e o SAF-T, e pagar um plano;
  - **nada é apagado.** Os documentos fiscais têm de ficar acessíveis durante o prazo legal (pergunta 24).
- **Pagamento confirmado** (estado «activo»):
  - o período começa na confirmação;
  - quem renova antes do fim não perde dias.
- **Fim do período sem renovação:**
  - passa a «pagamento em atraso», com um período de tolerância a definir (por exemplo 7 dias);
  - depois passa a «expirado».
- **Cancelamento:** mantém o acesso até ao fim do período pago.
- **Suspensão:** só pelo Super Admin, com motivo registado.

### Pagamento da subscrição
1. O subscritor escolhe o plano e o ciclo (mensal ou anual). O valor é sempre calculado no servidor.
2. **Fase inicial:**
   - é gerada uma referência interna;
   - o subscritor paga por transferência;
   - a equipa confirma no backoffice a partir do extracto, com motivo registado.
3. **Depois:** referência Multicaixa automática, quando houver contrato, documentação e credenciais.
   - Pode ser directamente com a EMIS ou com um agregador local (por exemplo ProxyPay; condições a confirmar).
   - A confirmação automática segue o mesmo caminho de código que a manual.
4. A Versão de Negócios emite o documento fiscal da subscrição ao subscritor (perguntas 17 e 18).

### Tarefas automáticas diárias
- Expirar trials.
- Marcar pagamentos em atraso.
- Terminar tolerâncias.
- Enviar avisos.
- Expirar referências de pagamento.

No Contabo correm como tarefa agendada que chama rotas internas protegidas por segredo (já não há Vercel Cron). Todas podem correr duas vezes sem efeito duplicado.

### Decisões em falta (responsável)
- **Planos:** nomes, preços mensal e anual, desconto anual e limites (utilizadores, documentos por mês, empresas).
- **Duração da tolerância** depois do fim do período.
- **Trial:** se permite emitir documentos fiscais reais quando a emissão abrir.
  - Proposta: permite, porque os documentos são válidos e ficam guardados.

---

## 6. Gestão de subscritores e CRM

### Precisamos de um CRM?
**No arranque, não um CRM externo.** A fonte de verdade sobre cada subscritor (empresa, utilizadores, plano, trial, pagamentos, estado) tem de estar **na nossa base de dados**, porque é ela que decide o que o subscritor pode fazer. Um CRM externo pode ficar dessincronizado e não deve controlar acessos.

### Backoffice do VN INVOICE (a construir, bloco 7)
- **Lista de empresas:**
  - filtros: em trial, a expirar em X dias, activas, em atraso, expiradas, suspensas;
  - pesquisa por NIF, nome, email ou telefone.
- **Ficha da empresa:**
  - utilizadores, plano, datas do trial e do período, pagamentos e documentos emitidos no mês;
  - **notas internas, etiquetas e histórico de contactos** (a parte de CRM de que precisamos no início);
  - acções: prolongar o trial, confirmar um pagamento, suspender ou reactivar, sempre com motivo.
- **Pagamentos:** pendentes, confirmados, expirados e discrepâncias, com exportação CSV para conciliação.
- **Indicadores:**
  - trials activos e conversão trial→pago;
  - receita mensal recorrente;
  - cancelamentos;
  - empresas sem actividade há X dias, para contacto proactivo.
- Tudo com registo de auditoria.

### Quando faz sentido um CRM externo
Quando houver equipa comercial (leads, propostas, funil de vendas). Opções:
- Twenty: open source, pode correr no nosso servidor.
- HubSpot: tem plano gratuito.
- Brevo: tem um CRM simples junto do email marketing.

Liga-se ao backoffice por eventos de sentido único: «empresa criada», «trial a expirar», «pagou», «cancelou». O CRM nunca decide acessos.

---

## 7. Suporte ao cliente e outros serviços

| Necessidade | Proposta | Notas |
|---|---|---|
| Chat no site e na app, caixa de email de suporte, WhatsApp | **Chatwoot** (open source; no nosso servidor ou na versão cloud) | Junta numa só caixa o chat, o email e o WhatsApp Business. Ligar o WhatsApp exige conta Meta Business |
| Base de conhecimento (artigos de ajuda) | Centro de ajuda do Chatwoot, ou a página `/app/help` que já existe | Os FAQ dos ecrãs ficam como estão, atrás do botão «?» |
| Email marketing (novidades, dicas, reactivação de trials) | **Brevo**, ou **Listmonk** no nosso servidor | Só a quem aceitou receber. Ligação para sair em todos os envios. Separado dos emails do sistema |
| Página de estado (o sistema está em baixo?) | Serviço externo de monitorização (por exemplo UptimeRobot ou Better Stack) | Tem de estar fora do nosso servidor: se ele cair, a página tem de continuar no ar |
| Erros da aplicação | **Sentry** | Sem dados pessoais nem fiscais nos eventos |
| Estatísticas de uso do site | **Umami** ou **Plausible** (sem cookies de rastreio) | Evita banners de consentimento pesados |
| Backups da base de dados | Cópia diária cifrada para armazenamento fora do servidor (por exemplo Contabo Object Storage) | Com teste de restauro antes do lançamento |

**Fluxo de suporte proposto**
1. O subscritor abre uma conversa no chat da app. Ao iniciar, a empresa e o plano já seguem com o pedido.
2. A equipa responde no Chatwoot, com acesso ao backoffice para ver a ficha da empresa.
3. Os pedidos que mexem em dados fiscais nunca se resolvem a editar documentos emitidos. Encaminham-se para nota de crédito, com explicação ao cliente.
4. Os assuntos recorrentes viram artigos de ajuda.

---

## 8. Decisões pedidas ao responsável

1. **Contabilista e jurista:** designá-los, porque desbloqueiam a secção 3.
2. **Autenticação:** aprovar Better Auth + Resend + Turnstile, ou indicar outra opção.
3. **Planos:** nomes, preços, limites e duração da tolerância.
4. **Pagamento da subscrição:** conta bancária para as transferências e decisão entre EMIS directa ou agregador.
5. **Suporte e marketing:** aprovar Chatwoot e Brevo (ou Listmonk).
6. **Servidor:** confirmar se o Chatwoot e o Listmonk correm no mesmo servidor ou num segundo, para não pôr a facturação em risco.
7. **Ordem de trabalho:** começar pela base de dados (bloco 1), que é pré-requisito de tudo o resto.
