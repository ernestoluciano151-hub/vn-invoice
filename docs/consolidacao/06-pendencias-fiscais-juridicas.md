# 06 · Registo de pendências fiscais e jurídicas

> 01/11/2026 · **Nenhuma resposta do contabilista ou do jurista foi recebida.** Nenhum dos dois está designado (P-LEG-07).
> Este registo consolida e não substitui. As fontes canónicas continuam a ser:
> - `docs/compliance/REGISTO_DE_CONFORMIDADE.md` (pendências P-LEG e P-AGT);
> - `docs/fiscal-engine/review-questions.md` (A, B, C, D);
> - `docs/fiscal-engine/tax-rules-register.md` (205 regras).

## 1. Princípios em vigor enquanto não houver respostas

1. Nenhuma regra fiscal discutida é tratada como aprovada. Só as regras **internas** estão `active`; as legais ficam `confirmed`, mas inactivas.
2. Não se activam automaticamente isenções, reduções ou benefícios fiscais pendentes.
3. **Isenção de IVA ≠ isenção de Imposto Industrial ≠ isenção de IRT ≠ isenção de Imposto do Selo.** Cada imposto tem a sua regra, a sua base legal e o seu estado.
4. Não há benefícios automáticos por região, actividade ou tipo de entidade.
5. Ser associação, cooperativa, fundação ou PME **não** torna uma empresa isenta. O enquadramento é configurado por regra validada, nunca deduzido.
6. Nada é apresentado como «validado pela AGT» sem a resposta efectiva do serviço oficial.

## 2. Pendências fiscais (contabilista)

| ID | Pergunta | Bloqueia | Ref. | Estado |
|---|---|---|---|---|
| F-01 | Regime de IVA da Versão de Negócios: simplificado (indicado pelo responsável) ou geral (mostrado no FactPlus)? Comprovativo | Perfil fiscal, menções, preços (D-04) | A1 | PENDENTE |
| F-02 | Menção M00 (regime simplificado) ou isenção M13 (art. 12.º n.º 1 d)) nos artigos? Rectificar documentos já emitidos? | Catálogo de artigos | A1a, P-LEG-06 | PENDENTE |
| F-03 | Enquadramento de cada artigo (kits fotovoltaicos, transporte, TPA, serviços) | Catálogo | A2 | PENDENTE |
| F-04 | Só operações isentas? | Selo | A3 | PENDENTE |
| F-05 | Grande Contribuinte ou fornecedora do Estado? Obrigada à facturação electrónica desde 1/1/2026? | Calendário AGT | A1b, A6 | PENDENTE |
| F-06 | SAF-T entregue hoje e com que software | Exportações | A7 | PENDENTE |
| F-07 | Imposto do Selo 1% (verba 23.3) em recibos e facturas-recibo: quem liquida, repercussão, TPA e transferências, regime simplificado | Recibos | A1c, P-LEG-08, D7 | PENDENTE |
| F-08 | Entidades cativadoras de IVA e percentagens; retenção SIGFE | Valor a receber | A4, P-LEG-05 | PENDENTE |
| F-09 | Retenção de Imposto Industrial 6,5%: serviços abrangidos, base com ou sem IVA, limiar de 20 000 Kz | Documentos de serviços | A5, D6 | PENDENTE |
| F-10 | Projectos de interesse público (OGE 2026): isenção ou cativação | Clientes específicos | D3 | PENDENTE |
| F-11 | Os dois casos de anulação directa (sem nota de crédito) do DP 71/25 | Ciclo de vida | P-LEG-02 | PENDENTE |
| F-12 | Prova de conhecimento do adquirente na anulação ou rectificação por nota de crédito, num SaaS | Notas de crédito | P-LEG-02, B7 | PENDENTE |
| F-13 | Base legal para anular um recibo emitido por engano | Recibos | (levantado nas sessões) | PENDENTE |
| F-14 | Regularização do adiantamento na factura final, e menções | Factura final | P-LEG-09 | PENDENTE |
| F-15 | Códigos SAF-T dos meios de pagamento (os 12 rótulos vêm do FactPlus) | SAF-T, recibos | P-LEG-04 | PENDENTE |
| F-16 | Prazo e condições da regularização do IVA por nota de crédito | Notas de crédito | D4 | PENDENTE |
| F-17 | Documento e IVA da **venda da subscrição** VN INVOICE aos subscritores | Preços (D-04), facturação própria | (novo) | PENDENTE |
| F-18 | Retenção na fonte sobre serviços de software por subscrição, quando o cliente é uma empresa | Valor a receber das subscrições | (novo) | PENDENTE |
| F-19 | Códigos promocionais e descontos: como aparecem no documento da subscrição (desconto comercial na linha ou no total) | Facturação própria | (novo) | PENDENTE |

## 3. Pendências jurídicas (jurista)

| ID | Pergunta | Bloqueia | Ref. | Estado |
|---|---|---|---|---|
| J-01 | Diploma da facturação electrónica em vigor: sujeitos, prazos, contingência, penalizações | Integração AGT | P-LEG-01 | PENDENTE |
| J-02 | Texto em vigor do CIVA (art. 12.º, Anexos) depois da Lei 14/23; Lei 14/25 anual ou permanente; art. 15.º f) a h) | Regras de IVA | B1–B3, D2 | PENDENTE |
| J-03 | Selo: sujeito passivo e menção de isenção no recibo | Recibos | B4, B5 | PENDENTE |
| J-04 | Prazo de conservação dos documentos e dados; quem responde quando o subscritor deixa de pagar ou elimina a conta | Retenção, eliminação de contas | B6, P-LEG-02 | PENDENTE |
| J-05 | Protecção de dados pessoais (Lei n.º 22/11, confirmar a versão em vigor): registo ou notificação à Agência de Protecção de Dados, bases legais, direitos dos titulares | Lançamento | (novo) | PENDENTE |
| J-06 | Consentimento para marketing (Brevo, Listmonk): requisitos de recolha, prova e saída | Fase 7 | (novo) | PENDENTE |
| J-07 | Transferência internacional de dados: servidor Contabo (UE); Resend (dados de conta nos EUA); Brevo (UE); Sentry; Cloudflare; Chatwoot Cloud, se escolhido. Precisa de autorização? Que cláusulas? | Escolha de fornecedores e regiões | (novo) | PENDENTE |
| J-08 | Termos de serviço, política de privacidade, contrato de subcontratação de dados (o VN INVOICE trata dados dos clientes das empresas por conta delas) | Lançamento | (novo) | PENDENTE |
| J-09 | Guarda e uso da chave privada AGT de cada contribuinte por um SaaS: mandato ou contrato necessário | Integração AGT | P-AGT-09 | PENDENTE |
| J-10 | Acesso assistido do suporte ao conteúdo de uma empresa: forma do consentimento e registo | Backoffice (D-07) | (novo) | PENDENTE |

## 4. Pendências técnicas AGT e do motor fiscal

- **AGT:** P-AGT-01 a P-AGT-13 (canonicalização, `typ`, payloads, versão 2 da documentação, homologação, XSD do SAF-T, anexos de isenções, contingência). Ver o registo de conformidade.
- **Modelo das regras (conflito C5).** O §6 da instrução exige, por regra, campos que o `FiscalRule` actual não tem como campos próprios. Proposta (Fase 9, sem mudar o cálculo nem o teste de equivalência):

| Campo exigido | Hoje | Proposta |
|---|---|---|
| Identificador, imposto, taxa ou tratamento, vigência, fonte, estado | `id`, `tax`, `treatment`/`ratePercent`, `validFrom`/`validTo`, `sourceUrl`, `status` | Mantém |
| Tipo de operação | não existe | `operationTypes: string[]` (venda de bens, prestação de serviços, importação…) |
| Base legal, artigo e disposição | `legalBasis` (texto livre) | `legal: { diploma, article, paragraph, subparagraph }` |
| Condições de aplicação | não existe | `conditions` declarativas (regime do emitente, tipo de adquirente, código de isenção…) |
| Histórico de versões | `version` (número) | Tabela `fiscal_rule_versions` só de acrescentar, com autor, data e motivo |
| Impostos | `IVA`, `IS`, `IEC`, `CEOC`, `NS`, `NONE` | Acrescentar `II` (Imposto Industrial, retenções) e `IRT` **só** quando houver regras validadas para eles |

## 5. Como uma pendência se fecha

1. Resposta escrita do profissional ou da entidade, arquivada em `docs/compliance/esclarecimentos/` com data e autor.
2. A regra correspondente passa de `confirmed` a `active` com `activationNote` (quem, quando, com base em quê).
3. Testes da regra e o teste de equivalência a passar.
4. Actualização deste registo e do registo de conformidade.
