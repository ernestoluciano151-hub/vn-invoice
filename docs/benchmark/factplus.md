# Análise comparativa — FactPlus (fonte secundária)

> 29/10/2026 · Observado em modo de leitura na conta da Versão de Negócios (app.factplus.co.ao). Nada foi gravado nem emitido.
> **O FactPlus não é fonte oficial** (INSTRUCOES_OBRIGATORIAS §4.1, nível 6). Serve de inspiração de produto. Regras fiscais vistas lá são **pistas a confirmar**.

## Funcionalidades que o VN INVOICE ainda não tem

| Área | FactPlus | Estado VN INVOICE | Fase |
|---|---|---|---|
| Painel | Facturação hoje/mês/ano; gráfico mensal comparando 3 anos; cobranças (no prazo/vencido/recebido); top devedores; quadro trimestral (facturação, pago, base, imposto) | Placeholder | 5 |
| Lista de documentos | Pesquisa livre; filtros: período (presets), tipo, intervalo de valor, vencimento, estado (rascunho/final/pago/cancelado/pendente/rejeitado), número, arquivados; atalhos Vencidos/No prazo; selecção em massa; vencidos a vermelho | Placeholder | 5 |
| Detalhe | Pagamento/Recibo, Cancelar, PDF, 2.ª via, Enviar por email, Clonar, Arquivar, Nota de crédito ("acertos"), saldo, documentos relacionados (pró-forma→factura), alertas de vencimento, comentários, Histórico, **Histórico AGT** (erro, descrição, data) | Não existe | 5 |
| Editor | V/Ref. do cliente, Local, desconto global %, retenção %, vencimentos 45/90 dias e "Outro", pró-forma com "Válido até", pesquisar-ou-criar cliente e item no mesmo campo, resumo: Soma/Desconto/Desconto global/Base/Imposto/Retenção/Total | Parcial (45/90 dias e tipos adicionados) | 2–5 |
| Tipos | Factura, Factura-recibo, Adiantamento, Global, Nota de débito, Autofacturação, Nota de crédito, Pró-forma, Guia de transporte, Encomenda, Recibo, Venda a dinheiro | Tipos registados em `document-types.ts` (indisponíveis com motivo) | 5 |
| Guia de transporte | Matrícula, data de carga, local de carga e de entrega | — | por confirmar |
| Contactos | Tipo (normal/autofacturação), IVA cativo, NIF, endereço, CP, website, país, província (21), telefone/telemóvel com indicativo, contacto preferencial, preferências (cópias, vencimento, idioma, meio de pagamento, observações, moeda) | Modelo alargado em `customers/types.ts`; UI por fazer | 5 |
| Itens | Código, descrição, unidade (serviço/unidade), retenção, preço, taxa, motivo de isenção, PVP | Catálogo demo | 5 |
| Relatórios | Conta corrente de cliente, pagamentos em falta, liquidação de impostos, facturação por item, relatório de facturação, mapa de impostos, por colaborador, pagamentos efectuados; SAF-T AO mensal; SAF-T de inventário anual | Placeholder | 5 |
| Configurações | Dados da empresa (regime de IVA), logótipo, ocultar dados, observações e rodapé predefinidos, nº de cópias, dados bancários (vários), impostos, séries (nome alfanumérico, predefinida), templates de email com variáveis, Facturação Electrónica (chave privada do contribuinte), exportação/importação, API key, referências Multicaixa | Placeholder | 4–7 |
| Conta | Plano trimestral com quota de documentos e de utilizadores | Previsto (subscrições) | 6 |

## Pistas fiscais a confirmar (não implementar como facto)
- Taxa de IVA de 14% e "Isento 0%" configuradas na conta.
- Motivos de isenção com códigos (ex.: "M13 — alínea d) do n.º 1 do artigo 12.º do CIVA") e lista de alíneas dos artigos 12.º, 14.º, 15.º e 16.º do CIVA → confrontar com o anexo 6.4 da AGT (P-AGT-07).
- "IVA cativo" no cliente → P-LEG-05 (novo).
- Menção impressa "Processado por programa validado n.º …/AGT/…" → exigência e formato por confirmar na legislação.
- A configuração de Facturação Electrónica pede só a **chave privada do contribuinte** obtida no Portal do Parceiro — indício útil para P-AGT-09.

## Observação de UX
O fluxo de inserção é: escolher/criar cliente → datas e condições → "+" abre um campo único que pesquisa um item ou cria um novo a partir do código → resumo recalculado → "Guardar como rascunho" → finalizar no detalhe.

## Fluxo de facturação — passo 2: «Novo contacto» (observado em 01/11/2026)

Observado no formulário `clients/new` da FactPlus, sem gravar nada. Os campos com «*»
são obrigatórios na interface da FactPlus, que é uma fonte secundária; a obrigatoriedade
legal vem do DP 71/25, art. 10.º (RJF-REQ-01) e do DE 683/25 (DE683-CF-01).

| Secção | Campo | Obrigatório na FactPlus | Notas |
|---|---|---|---|
| Dados do Cliente | Tipo | Sim | Normal / Autofacturação. Com Autofacturação aparece «Tipo de doc.*» e o campo passa a «Número doc.*» |
| | Tipo de doc. | Sim, só em autofacturação | NIF, Bilhete de identidade, Cartão de residente, Cartão de eleitor, Carta de condução, Assento de nascimento |
| | IVA Cativo | Sim (Não por omissão) | Com «Sim» aparece **Percentagem*** (máx. 3 dígitos) |
| | Nome | Sim | |
| | Contribuinte (NIF) | **Não** | Só letras e dígitos. Aviso de NIF «aparentemente não válido», com ligação à consulta de NIF do Portal do Contribuinte |
| | Endereço | Sim | Máx. 120 caracteres |
| | Caixa Postal, Website | Não | Caixa Postal: máx. 20 |
| | País | Não (Angola por omissão) | |
| | Cidade | Sim | Em Angola é uma lista das 21 províncias (inclui Cuando, Cubango, Icolo e Bengo e Moxico Leste); fora de Angola é texto livre |
| | Email, Telefone, Telemóvel, Fax | Não | Indicativo do país (+244 por omissão) |
| Contacto Preferencial | Nome, Email, Telefone, Telemóvel | Não | Pessoa de contacto |
| Preferências de facturação | Usar definições de conta | — (activo por omissão) | |
| | Nº de cópias | — | Original / Duplicado (omissão) / Triplicado |
| | Vencimento | — | Pronto Pagamento, 15 (omissão), 30, 45, 60, 90 dias |
| | Idioma | — | Português |
| | Meio de pagamento | — | 12 meios; omissão «Transferência bancária ou débito direto autorizado» |
| | Observações | — | Máx. 200 caracteres; texto por omissão sobre a disponibilização ao cliente |
| | Moeda | — | AOA por omissão |
| | Razão de isenção de retenção | — (oculto por omissão) | Lista própria da FactPlus com referências ao CIVA. **Não copiar**: usar a tabela oficial AGT |

**Decisão do responsável (01/11/2026):** o NIF **não é obrigatório**, porque o cliente pode
ser consumidor final. Isto está de acordo com o DE 683/25: um adquirente doméstico sem
identificação é comunicado à AGT com `customerTaxID = "999999999"`. Esse valor já está
implementado em `src/modules/agt/mapping/register-invoice.ts`.

**Pendente:** ver na lei se há limites de valor ou tipos de documento em que a identificação
do adquirente é obrigatória (DP 71/25, art. 10.º; o adquirente é identificado quando exerce
actividade). Até lá, o sistema apenas avisa e não bloqueia.

## Configurações e conta (observado em 01/11/2026)

Observado sem gravar nada. O menu lateral tem duas partes: **Definições** (Dados da empresa,
Personalização de documentos, Impostos, Séries, Template de mensagens, Facturação Electrónica),
**Funcionalidades** (Exportação e Importação de dados) e **Integrações** (API, Plataforma de
Pagamentos). O menu dos três pontos (topo) é um atalho para: Nova factura, Nova pró-forma,
Nova guia de transporte, Novo contacto, Novo item, Exportar SAF-T AO e SAF-T de Inventário Anual.

| Secção | O que tem | Como fica no VN INVOICE |
|---|---|---|
| Dados da empresa | Empresa*, Contribuinte*, Endereço*, Regime IVA* (só «Regime Geral» na lista), Email, Website, Telefone* (+244), Fax, Cidade*; País, Idioma, Moeda, separador decimal e numeração fixos; meio de pagamento por omissão; resultados por página (10/20/30). Dica: as preferências do contacto prevalecem sobre as globais | Igual, **sem** regime de IVA na empresa (o enquadramento é declarado no item, P-TEN-02). Província em lista (21) |
| Personalização de documentos | Logótipo (jpg/png, até 300 KB, até 420×550 px), «Ocultar dados», Observações e Rodapé por omissão, Nº de cópias, Vencimento, até 3 contas bancárias (NIB / IBAN / SWIFT/BIC / Outro, até 56 caracteres) | Igual |
| Impostos | Taxas editáveis pelo utilizador («Adicionar imposto», «Taxa14 14%», «Isento 0%»), taxa predefinida para novos itens; separador «Liquidação de Impostos» com IVA 14% e «IPS 1%» (sigla não identificada) | **Não** se deixa criar taxas: vêm do Fiscal Engine. Só se escolhe a taxa predefinida dos novos itens entre as regras activas |
| Séries | Uma série por ano (2020, 2023, 2025, 2026), letras e números sem espaços, série predefinida | Na facturação electrónica as séries são pedidas à AGT; fica para a ligação AGT |
| Template de mensagens | Mensagens de email (envio de documentos, conta corrente, agradecimento) por tipo de documento, com variáveis e cópia para o remetente | Fica para quando houver envio de email |
| Facturação Electrónica | Campo de texto para colar a «Chave Privada» dada no Portal do Parceiro; depois de gravar fica bloqueado | **Diferente por segurança**: chaves e credenciais AGT só no servidor, nunca num campo do navegador (INSTRUCOES_OBRIGATORIAS) |
| Exportação de dados | Contactos ou itens em XLS, CSV ou XML | CSV de clientes e itens |
| Importação de dados | Itens ou clientes por ficheiro modelo (até mil linhas) | Já existe importador FactPlus (`src/modules/import/factplus.ts`) |
| API | Chave de API do utilizador | Mais tarde |
| Plataforma de Pagamentos | Referências Multicaixa via ProxyPay | Fase de pagamentos (Multicaixa/EMIS) |
| Conta | Plano e saldo (documentos e utilizadores por trimestre), dados de facturação, «Limpar / Eliminar conta» (apaga documentos), Meu perfil, Gerir utilizadores com perfis Administrador, Colaborador e Vendedor | Perfis iguais quando houver autenticação. **Nunca** apagar documentos emitidos (CLAUDE.md) |

Nota: na FactPlus a conta da Versão de Negócios está em «Regime Geral», mas o responsável
indicou que a empresa está no regime simplificado. No VN INVOICE isto resolve-se no item (M00).

## Fluxo de facturação — passo 3: «Nova factura» e «Pró-forma» (observado em 01/11/2026)

Fonte secundária (comportamento do FactPlus, não é regra fiscal). Teste feito com um cliente empresa já existente e um item do catálogo; ficou **um rascunho** no FactPlus (não emitido).

### Nova factura
- **Cliente:** pesquisa num único campo «Procurar ou criar novo contacto». Ao escolher, aparece o bloco «Dados do Cliente» (nome, contribuinte, email, país, endereço, caixa postal, cidade) **bloqueado**; só há «Remover cliente». Escrever um nome novo cria o contacto ao guardar.
- **Detalhes do documento:** data, vencimento (pronto pagamento, 15/30/45/60/90 dias, outro), V/ Ref., série (ano), moeda (lista mundial), local, observações (pré-preenchidas pelas configurações), retenção (%) e desconto global (%).
- **Itens:** pesquisa no catálogo («código · descrição»). A linha traz código bloqueado, descrição editável, preço com 4 casas, quantidade, taxa (só a taxa do item) e desconto %; caixote para retirar.
- **Quadro de impostos** (taxa, incidência, valor) e **sumário** (soma, desconto, desconto global, base, imposto, retenção, total). Linha «Pagamento previsto pelo Factplus para …».
- **Acções:** só «Cancelar» e «Guardar como rascunho». A emissão é um passo à parte.
- **Rascunho:** pré-visualização igual ao documento final com a menção «Este documento não serve de factura», total por extenso, dados bancários, histórico (criado por, data), comentários e «Histórico AGT». Aviso «Existem dados obrigatórios por preencher em Dados da empresa» **só depois** de criar.
- **Botões do rascunho:** Finalizar, Editar, Download PDF, Enviar, Apagar, Clonar. «Finalizar» emite logo, **sem diálogo de confirmação** (verificado no código da página, não accionado).
- **Factura emitida:** Pagamento / Recibo, Cancelar, Download PDF, Download 2.ª via, Enviar, Clonar, Arquivar, Nota de crédito, saldo (pago / em dívida), documentos relacionados (ex.: pró-forma de origem) e alertas de vencimento.
- **Lista:** pesquisa, pesquisa avançada (data de emissão, tipo, valor, vencimento, estado, número, arquivados, «Vencidos», «Dentro do prazo»), estado por letra (R, F, P), vencimento a vermelho quando passou, acções em massa (arquivar, apagar, PDF) e «Calcular sumário». Estados: Rascunho, Final, Pago, Cancelado, Pendente, Rejeitado.
- **Outros documentos** a partir da lista: factura-recibo, factura de adiantamento, nota de débito, autofacturação, factura global.

### Pró-forma
- Mesmo formulário da factura; o vencimento passa a «Válido até». Número próprio (ex.: «PP 2026/24»).
- **Ciclo:** Rascunho → Finalizada → **Aceite** ou **Recusada** → «Copiar como factura» (a factura fica nos documentos relacionados).
- **Acções:** Copiar como factura, Recusar, Nova pró-forma, Cancelar, PDF, 2.ª via, Enviar, Clonar, Arquivar.
- **Cancelar** abre «Razão de cancelamento» (texto **obrigatório**) e avisa que a acção é irreversível e que a data continua a contar para a numeração. O documento não desaparece: fica com estado «Cancelado». Só o rascunho tem «Apagar».

## Fluxo de facturação — passo 4: restantes documentos, relatórios e pagamentos (observado em 01/11/2026)

Fonte secundária: comportamento observado no FactPlus (conta do responsável, só leitura de formulários). Nada daqui é regra fiscal por si; os pontos fiscais seguem para o registo de conformidade antes de serem implementados.

### Um só formulário para todos os tipos

Factura, factura-recibo, nota de débito, factura de adiantamento, factura global e autofacturação usam **o mesmo formulário** (cliente, data, vencimento, V/ Ref., série, moeda, local, observações, retenção %, desconto global %, itens). Só mudam o título e campos ocultos (`type`, `type1`). Consequências observadas:

- **Nota de débito:** não pede o documento de origem.
- **Factura de adiantamento:** não fica ligada à encomenda nem à factura final.
- **Factura global:** não tem período nem lista de documentos que agrega.
- **Autofacturação:** é uma «factura-recibo (autofacturação)» (`_originalType=invoicesauto`); o «cliente» faz de fornecedor.

O motivo de isenção da empresa está fixo num campo oculto (`exemption_reason=Regime Geral`).

### Nota de crédito

Não existe «Nova nota de crédito» solta: cria-se a partir de uma factura emitida (`acertos?Nota_de_credito&invoicetype=Factura&invoice=<id>`). O formulário vem preenchido com o cliente e as linhas da factura (editáveis) e guarda `invoice_id`, `doc_type` e `rejected_document_no`. **Não tem campo de motivo**, só «Observações».

Regras mostradas pelo FactPlus:
- não se cria NC de uma factura paga sem antes cancelar o recibo;
- não se cancela uma factura paga sem antes cancelar o pagamento ou recibo.

### Recibo

Nasce de «Pagamento / Recibo» na factura (série `RG`). Mostra documento, número, facturado, pago, pendente, quadro de impostos, total pago e meio de pagamento. Mostra também «Histórico» e «Histórico AGT» (erros). A factura passa a «P» (paga) e ganha o saldo e a ligação ao recibo. Regra: o valor do recibo não pode ultrapassar o total dos documentos relacionados.

### Guias e encomenda

- **Guia de transporte e guia de remessa:** o mesmo formulário (`doctype=Guia` / `GuiaRemessa`), com matrícula, data de entrega, local de carga (morada, cidade, código postal) e local de entrega. As linhas levam preço e IVA.
- **Nota de encomenda:** data e local de entrega e vencimento, com campo oculto `owner_invoice_id`.

### Relatórios

| Relatório | Filtros | Colunas |
| --- | --- | --- |
| Conta corrente de cliente | cliente, período | — |
| Pagamentos em falta | cliente | cliente, documento, número, vence, estado, em falta, valor |
| Liquidação de impostos | mês e ano | documento, total, IVA (regime geral) |
| Facturação por item | item, período | item, quantidade, preço médio, valor, imposto, total |
| Relatório de facturação | tipo de documento, período | documento, número, cliente, data, sem IVA, retenção |
| Mapa de impostos | período | taxa, incidência, total do IVA |
| Por colaborador | utilizador, período | documento, número, cliente, data, sem IVA, retenção |
| Pagamentos efectuados | cliente | cliente, documento, recibo, factura, vence, em falta, valor |

### Configurações relacionadas

- **Séries:** nome só com letras e números, uma predefinida (ex.: «2026»).
- **Facturação electrónica:** pede a «chave privada» dada pela AGT, que fica bloqueada depois de gravada e passa a comunicar «em tempo real todos os documentos». Nesta conta está vazia.
- **Plataforma de pagamentos:** referências Multicaixa (entidade e API key de um prestador).
- **Exportação:** só contactos e itens (XLS, CSV, XML).
- **Impostos:** «Isento 0%», «Taxa14 14%», IVA 14% e IPS 1% em «Liquidação de impostos».

### Itens e motivos de isenção

O formulário de item tem código, descrição, unidade (Serviço/Unidade), retenção, preço, Taxa/IVA, motivo de isenção e PVP. Com a empresa no **Regime Geral**, a lista de motivos **não inclui M00 (regime simplificado) nem M04 (regime de exclusão)**. O motivo depende do regime do emitente. É coerente com a validação `vatRegimeWarning` do VN INVOICE, que hoje só avisa.

### O que levar para o VN INVOICE (versão melhorada)

1. **Um formulário por tipo, com os campos que o tipo exige:**
   - nota de crédito e nota de débito com documento de origem obrigatório e motivo obrigatório (menção «anulação» ou «rectificação», P-LEG-02);
   - factura global com período;
   - adiantamento ligado à factura final;
   - guias sem preço obrigatório.
2. **Nota de crédito só a partir da factura**, com linhas e quantidades limitadas ao que ainda não foi creditado. Saldo da factura e lista de documentos relacionados.
3. **Ordem segura:** o recibo cancela-se antes da NC de uma factura paga (regra observada; confirmar base legal).
4. **Recibo com imputação:**
   - várias facturas do mesmo cliente;
   - pagamento parcial;
   - pendente por factura;
   - meio de pagamento da lista do FactPlus (12 descrições). Os códigos SAF-T (TB, CC, CD, CH, NU…) não aparecem no formulário e ficam por confirmar com o XSD (P-LEG-04).
5. **Motivos de isenção filtrados pelo regime do emitente** (bloquear em vez de só avisar). Depende de confirmação P-AGT antes de activar.
6. **Relatórios:** conta corrente, pagamentos em falta, mapa de impostos, facturação por item e por tipo, pagamentos efectuados. Exportação de documentos, e não só de contactos.
7. **Chave da AGT nunca no navegador:** no VN INVOICE fica no servidor (`src/modules/agt/`). O FactPlus pede-a numa página web.

### Estado no VN INVOICE (01/11/2026)

Propostas 1 a 4 aplicadas (local, com a emissão fiscal ainda bloqueada): nota de crédito e de débito a partir do documento emitido, com motivo e menção; linhas da nota de crédito limitadas ao que falta creditar; saldo e estado de pagamento na factura; ordem segura recibo → nota de crédito, explicada antes do clique; recibo com vários documentos e pagamento parcial; pagamento e anulação no histórico da factura; factura global com período e data da operação; adiantamento ligado à factura final. As guias continuam fora (não constam da API AGT; obrigações por confirmar). Ver `docs/invoicing.md` §2 e FIS-DOC-02 a 07.

### Percurso real: Bexaltec (01/11/2026, autorizado pelo responsável)

Cliente BEXALTEC - SOLUCÕES INFORMÁTICAS, LDA (NIF 5003057992, confirmado no Portal do Contribuinte: empresa activa, «Sem actividade em IVA»). Item DMC01 «Detector multifuncional de cabo», 140 000 Kz, isento.

| Passo | Documento | O que o FactPlus fez |
| --- | --- | --- |
| Pró-forma | **PP 2026/26** (Final → Aceite) | Validade de 15 dias (16/11/2026). Depois de aceite aparece «Copiar como factura». |
| Factura | **FT 2026/26** (Final → Pago) | Criada em `from/<id-proforma>/invoices` com o campo oculto `ffrom` (ligação à pró-forma). Fica em «Documentos relacionados». |
| Recibo | **RG 2026/4** | Diálogo «Pagamento / Recibo»: valor (pode ser parcial), data, série, meio de pagamento SAF-T, observações. |

Observações para a versão melhorada:
- **Motivo de isenção:** o responsável pediu M00, mas a empresa está no Regime Geral e o FactPlus não o deixa escolher. Usou-se **M02** por decisão do responsável. No VN INVOICE o item ficou com M00, como pedido. Falta decidir se o VN INVOICE deve bloquear M00 quando o emitente está no Regime Geral (hoje só avisa).
- **O FactPlus oferece M94**, que não está na tabela oficial da AGT (ver `docs/fiscal-engine/tax-rules-register.md`, AGT-ISE-M90-M93). O VN INVOICE não o usa.
- **Pró-forma final** sem a frase «Este documento não serve de factura», e com a observação automática «…contando com a data desta factura».
- **Recibo:**
  - mostra «Factura 2026/26» sem o prefixo FT;
  - mostra um «Vencimento» que não faz sentido num recibo;
  - não repete o motivo de isenção.
- **A factura paga continua a mostrar «Cancelar» e «Nota de crédito»**, mas os dois botões são recusados com aviso. No VN INVOICE as acções impossíveis não devem aparecer, ou devem dizer porquê antes do clique.
- **Histórico da factura:** regista «Criado» e «Finalizado», mas não o pagamento. O recibo só aparece nos documentos relacionados.
- **Histórico AGT:** vazio, porque esta conta não tem a chave de facturação electrónica.
- **Exportação:** o SAF-T exporta-se a partir do painel («Exportar SAF-T AO», «SAF-T de Inventário Anual»).
- **Próximo passo do responsável:** cancelar o recibo RG 2026/4 e depois emitir a nota de crédito da FT 2026/26 (regra do FactPlus para facturas pagas). Observar o motivo, as linhas, o efeito no saldo e a numeração NC.

## Visão Global (dashboard), observada em 01/11/2026

Leitura apenas, na conta de produção "VERSÃO DE NEGÓCIOS LDA". Nada foi alterado.

### O que tem

- **Facturação**: três valores (Hoje 140.000,00 Kz, Este mês 0,00 Kz, Este ano 17.363.255,62 Kz) e um gráfico de colunas por mês com as séries 2024, 2025 e 2026, em **escala logarítmica** (mínimo 5).
- **Cobranças**: colunas empilhadas de julho a janeiro, incluindo meses que ainda não chegaram, com «Dentro prazo», «Vencido» e «Recebido» na mesma pilha.
- **Top devedores**: gráfico circular; os valores só aparecem ao passar o rato.
- **Facturação por trimestre**: Facturação, Pago, S/Taxa/IVA e Taxa/IVA por trimestre. Os trimestres somam o total do ano. As linhas têm ligações vazias (`href=""`).
- **Atalhos**: Nova factura, Nova pró-forma, Nova guia de transporte, Novo contacto, Novo item, Exportar SAF-T AO, SAF-T de Inventário Anual.

### Incoerências observadas (só registo; causa não confirmada)

- «Hoje» (140.000,00 Kz em 01/11) é maior do que «Este mês» (0,00 Kz), apesar de hoje estar dentro do mês.
- O 4.º trimestre mostra «Pago 0», mas «Cobranças» mostra valores recebidos em outubro e novembro.
- «Cobranças» mistura o que está em dívida (um saldo) com o que foi recebido (um fluxo) na mesma coluna, o que torna a altura da coluna difícil de ler.
- A escala logarítmica faz parecer parecidos meses muito diferentes.

### O que o VN INVOICE fez (versão melhorada)

Cálculos em `src/modules/documents/domain/insights.ts` (decimal.js, testes em `tests/documents/insights.test.ts`); ecrã em `src/components/dashboard/`.

- **Uma só regra para todos os números**: facturado = documentos fiscais emitidos pela data de emissão, menos notas de crédito; recebido = recibos pela data do recibo e facturas-recibo pela emissão. Hoje, mês, ano, gráfico e trimestres batem certo entre si (há teste para isso).
- **Comparação justa com o ano anterior**: o mês até hoje contra o mesmo mês até ao mesmo dia; o ano até hoje contra o mesmo período.
- **Gráfico mensal em escala linear**, ano em curso contra o anterior, com legenda, dica ao passar o rato ou ao focar com o teclado, e vista em tabela. Os meses por chegar ficam vazios, não a zero. Alterna entre «Facturado» e «Recebido».
- **Em aberto por antiguidade** (a vencer, 1 a 30, 31 a 60, 61 a 90 e mais de 90 dias), separado do recebido.
- **Quem mais deve**: lista ordenada com valor, parte do total, quanto está vencido e uma ligação «Receber» que abre o recibo já com o cliente.
- **Resumo por trimestre** (sem IVA, IVA, facturado, recebido, total do ano), sem ligações vazias e com a nota de que não substitui a declaração do IVA.
- **Atalhos**: registar pagamento, novo cliente, novo produto ou serviço, ver documentos. «Exportar SAF-T (AO)» aparece desactivado, com o motivo (estrutura oficial por confirmar, P-LEG-04).
- Paleta do gráfico validada (azul `#2a78d6` e laranja `#eb6834`, contraste e daltonismo) contra a superfície dos cartões.
