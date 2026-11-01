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
