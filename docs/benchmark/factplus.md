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
