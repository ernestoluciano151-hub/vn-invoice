# Questões para revisão profissional e para a AGT

> 01/11/2026 · Organizado por destinatário. Cada questão indica as regras do registo (`tax-rules-register.md`) e o impacto no VN INVOICE.
> **Ainda não há contabilista ou jurista designado** (P-LEG-07). Até à revisão, as regras abaixo ficam **inactivas** no Fiscal Engine.

## A. Contabilista (enquadramento e operação)

| # | Questão | Regras | Impacto |
|---|---|---|---|
| A1 | ~~Que regime de IVA tem a Versão de Negócios?~~ **Respondido pelo responsável (01/11/2026): regime simplificado, não liquida IVA.** Falta: comprovativo (Portal do Contribuinte) e confirmação pelo contabilista. | IVA-REG-SIMP-*, IVA-REG-GER-03 | Perfil fiscal; menção obrigatória «IVA — Regime Simplificado» |
| A1a | As facturas emitidas no FactPlus usam "Isento — art. 12.º n.º 1 d)" (M13, livros) em vez da menção do regime simplificado (M00). É preciso corrigir ou rectificar documentos já emitidos? | IVA-REG-SIMP-02, AGT-ISE-M00/M13 | Documentos já emitidos noutro software |
| A1b | Sendo fornecedora de entidades do Estado, a empresa está obrigada à facturação electrónica desde 1/1/2026? Que percentagem retém o Estado via SIGFE (art. 69.º-D)? | RJF-FE-04, EFACT-FASES-01, IVA-REG-SIMP-04 | Obrigatoriedade FE já em vigor; valor a receber |
| A1c | Os recibos de um sujeito do regime simplificado estão sujeitos a Imposto do Selo de 1% (verba 23.3)? A isenção da Lei 7/19 art. 7.º só refere o regime geral. | SELO-VERBA-23.3-01, SELO-ISENT-IVA-01 | Selo em recibos/facturas-recibo |
| A2 | Os artigos do catálogo (kits fotovoltaicos, transporte, TPA, serviços) estão correctamente isentos pela "alínea d) do n.º 1 do art. 12.º do CIVA"? Que tratamento deve ter cada um? | IVA-ISE-12-*, AGT-COD-M13 | Configuração fiscal dos 78 artigos importados |
| A3 | A empresa pratica só operações isentas? Se sim, o CIVA art. 74.º sujeita os recibos a Selo de 1%? | SELO-IVA-74, SELO-ISEN-IVA-01 | Selo em recibos e facturas-recibo |
| A4 | Que clientes são entidades cativadoras (Estado, bancos, seguradoras, telecomunicações, petrolíferas)? | IVA-CAT-* | Valor a receber e reconciliação |
| A5 | Em que serviços prestados deve o cliente reter Imposto Industrial (6,5%)? Aplica-se o limiar de Kz 20 000? | II-WHT-* | Retenções no documento e valor a receber |
| A6 | A empresa é Grande Contribuinte ou fornecedora do Estado? Facturas ≥ Kz 25 M? | RJF-FE-*, RJF-FE-04 | Obrigatoriedade da facturação electrónica |
| A7 | Que SAF-T entrega hoje (facturação mensal, inventário, contabilidade) e com que software? | SAFT-* | Exportações a suportar |

## B. Jurista (interpretação)

| # | Questão | Regras |
|---|---|---|
| B1 | Texto em vigor do art. 12.º do CIVA após a Lei 14/23: as alíneas foram renumeradas? Que alíneas foram revogadas (bens alimentares, jogos)? | IVA-ISE-12-*, IVA-ISE-12-AGT-ACTUAL |
| B2 | As medidas fiscais da Lei 14/25 (OGE 2026) são anuais ou permanentes? | IVA-RATE-06, IVA-REG-CHG-01, IVA-ISE-OGE26-* |
| B3 | Isenções do art. 15.º f)–h): continuam como isenção na factura ou passaram a restituição? | IVA-ISE-15-f/g/h |
| B4 | Quem é o sujeito passivo do Selo da verba 23.3: o emitente do recibo? | SELO-SP-01 |
| B5 | Que menção exacta de isenção de Selo deve constar do recibo (norma da Lei 7/19)? | SELO-AVERB-01 |
| B6 | Prazo de conservação: 5 anos pelo Código Geral Tributário? Aplica-se aos dados electrónicos do SaaS? | RJF-ARQ-01 |
| B7 | Como fazer a prova de conhecimento do adquirente na anulação ou rectificação por NC (art. 8.º DP 71/25) num SaaS? | RJF-ANUL-01 |

## C. AGT (técnico)

| # | Questão | Ref. |
|---|---|---|
| C1 | A documentação de facturação electrónica v2 substitui a v1? Que versão está em vigor? | P-AGT-13 |
| C2 | A tabela de isenções (anexo 6.4) está actualizada face à Lei 14/23? M10 e M16 continuam válidos? | AGT-COD-* |
| C3 | Relação entre a assinatura RSA encadeada com hash (DE 74/19) e as assinaturas JWS da FE: são ambas exigidas a um software com FE? | P-AGT-14, SAFT-TEC-02 |
| C4 | Onde está publicado o XSD oficial do SAF-T (AO) em vigor, e que versão? | SAFT-TEC-01 |
| C5 | Canonicalização JWS, `typ`, payloads de `jwsSignature` e callback (já listados) | P-AGT-01..12 |
| C6 | Processo de validação do software e obtenção do `softwareValidationNumber` para um SaaS multi-empresa | RJF-SW-*, SAFT-VAL-01 |

## D. Conflitos e lacunas do revisor de completude (2.ª passagem)

> Lista completa (30 lacunas + conflitos) no fim de `tax-rules-register.md`. Prioritárias:

| # | Questão | Destinatário |
|---|---|---|
| D1 | **M10 e M16** constam da tabela AGT de isenções, mas as alíneas a) e g) do art. 12.º foram revogadas (bens alimentares passaram a 5%). Que códigos usar hoje? | AGT |
| D2 | Numeração dos Anexos do CIVA após a Lei 14/23 (Cabinda: Anexo II ou III? equipamentos médicos: III ou IV?) | Jurista / AGT |
| D3 | Projectos de interesse público (OGE 2026): o fornecedor isenta ou liquida IVA com cativação? | Contabilista / AGT |
| D4 | Valor tributável (descontos, abatimentos, despesas acessórias, juros) e regularização do IVA por nota de crédito (prazo, condições) | Jurista |
| D5 | Arredondamento oficial do IVA (por linha ou por total) e tolerância na validação FE/SAF-T | AGT |
| D6 | Base da retenção de 6,5% (com ou sem IVA) e aplicação do limiar de Kz 20 000 (por factura ou por contrato) | Contabilista |
| D7 | Imposto do Selo verba 23.3: quem liquida, se é repercutível, se abrange factura-recibo, TPA e transferências, e como se trata nos regimes simplificado e de exclusão | Contabilista / jurista |
| D8 | Como se representam o IVA cativo, as retenções e o Selo na factura electrónica e no SAF-T | AGT |
| D9 | Prazo oficial de submissão dos documentos emitidos em contingência (as fontes dão 24 h, 40 ou 45 dias) | AGT |
| D10 | O DE 74/19 (hash encadeado e menção "Processado por programa validado") continua em vigor face ao DP 71/25 e ao DE 683/25? | AGT |
