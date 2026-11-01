# VN INVOICE — Instruções obrigatórias

> Documento central de desenvolvimento. **Vinculativo** para qualquer pessoa ou sessão de IA que altere este repositório.
> Criado em 29/10/2026. Actualizar sempre que uma regra, fonte ou requisito mudar (ver §13).

---

## 1. O que é o VN INVOICE

**VN INVOICE — Versão de Negócios Invoice**: SaaS multi-empresa de facturação por subscrição para o mercado angolano. Moeda principal: Kwanza (AOA/Kz). Período experimental de 30 dias, subscrição por referência Multicaixa e futura integração oficial com a EMIS. Infraestrutura alvo: Contabo VPS (Ubuntu Server LTS) + Docker Compose + PostgreSQL.

**Princípios, por ordem de prioridade:**

1. **Conformidade antes de funcionalidade.** Nenhuma regra fiscal é implementada sem fonte oficial identificada.
2. **Nada de fingir.** Nenhum ecrã, documento ou mensagem afirma certificação, homologação, validação AGT, pagamento confirmado ou sucesso que não tenha acontecido de facto.
3. **Integridade dos documentos.** Um documento emitido é imutável; correcções fazem-se pelos meios oficiais.
4. **Isolamento entre empresas.** Uma empresa nunca vê nem usa dados, séries, credenciais ou chaves de outra.
5. **Segredos fora do código.** Credenciais e chaves privadas nunca entram no Git, no frontend nem nas imagens Docker.

**Ordem obrigatória de trabalho:**

```
LER → INVESTIGAR → ANALISAR → DOCUMENTAR → VALIDAR → PLANEAR → IMPLEMENTAR → TESTAR → REVER → HOMOLOGAR (quando aplicável)
```

---

## 2. Início de cada sessão (obrigatório)

Antes de qualquer alteração:

1. Ler `CLAUDE.md`.
2. Ler este documento.
3. Ler a documentação do(s) módulo(s) a alterar (`docs/`, `docs/agt/`).
4. Consultar a documentação oficial relevante (§4) se a tarefa tiver impacto fiscal.
5. Verificar o estado do repositório (`git status`, estrutura, testes existentes).
6. Apresentar a análise da tarefa (§5) **antes** de executar alterações relevantes.

Se este documento estiver em falta: parar a implementação e recriá-lo primeiro.

---

## 3. Regras de conformidade fiscal (Angola)

- **Não inventar** endpoints, códigos de estado, códigos de erro, algoritmos, payloads, taxas, isenções, retenções, artigos legais, prazos ou regras de numeração.
- **Não importar regras de outro país.** O protótipo visual (`design-reference/`) é português (EUR, IVA 23%, AT, SAF-T PT, ATCUD, IBAN PT): o seu conteúdo fiscal é **proibido** como configuração angolana.
- **Emissão interna ≠ validação AGT.** Um documento emitido no VN INVOICE só é "Validado pela AGT" depois de a AGT o devolver como válido no serviço oficial de consulta.
- **Taxas fiscais são configuração**, não código. Regras não confirmadas ficam desactivadas (`src/modules/invoicing/config/tax-rates.ts`).
- **Proforma não é documento fiscal** até confirmação em contrário (não consta da lista de tipos da API AGT).
- Qualquer dúvida que possa alterar a validade fiscal de um documento, a obrigação de um contribuinte, a assinatura, a numeração, um prazo legal ou a conformidade **não se resolve por suposição**: regista-se como pendência (§10).

---

## 3-A. Fiscal Engine — fonte única das regras fiscais

- Todas as regras fiscais (taxas, isenções, retenções, arredondamentos, enquadramentos) vivem no **catálogo versionado do Fiscal Engine**, com base legal, fonte, vigência e estado (`docs/fiscal-engine/`).
- Facturação, recibos, notas de crédito, artigos, relatórios, SAF-T e AGT **não** implementam cálculos fiscais próprios: chamam o motor e usam o seu resultado.
- Uma regra só é aplicada automaticamente se estiver `active` (confirmada por fonte oficial **e** activada pelo processo de revisão). Inserir na base de dados não a activa.
- Documentos emitidos guardam um retrato fiscal imutável; alterar uma regra cria nova versão e nunca reescreve o histórico.
- Recibos e pagamentos não recalculam impostos do documento original.
- O registo de regras é `docs/fiscal-engine/tax-rules-register.md`; pendências legais em `docs/compliance/REGISTO_DE_CONFORMIDADE.md`.

## 4. Fontes oficiais e controlo de versões

### 4.1 Hierarquia
1. Legislação angolana em vigor (fontes oficiais).
2. Regulamentos, instruções e orientações oficiais da AGT.
3. Documentação técnica oficial da API e schemas da AGT.
4. Esclarecimentos oficiais obtidos junto das entidades competentes (por escrito, arquivados em `docs/compliance/esclarecimentos/`).
5. Documentação técnica de fornecedores envolvidos.
6. Fontes secundárias — **só como apoio**, nunca como fundamento de uma obrigação.

Fóruns, respostas de IA e exemplos da Internet **não** fundamentam obrigações fiscais.

### 4.2 Fontes registadas

| Fonte | URL | Versão / data de consulta | Notas |
|---|---|---|---|
| API de Facturação Electrónica — AGT | https://quiosqueagt.minfin.gov.ao/doc-agt/faturacao-electronica/1/index.html | Doc. "1", endpoints `/sigt/fe/v1/`, `schemaVersion` "2.0". Consultada em 29/10/2026. A página não tem número de versão nem data. | Contém incoerências internas — ver `docs/agt/technical-analysis.md` §3. |
| Selector "Facturação Electrónica 2" | https://quiosqueagt.minfin.gov.ao/doc-agt/2/index.html | 29/10/2026 | Devolve a aplicação genérica do Portal do Contribuinte, **sem conteúdo técnico**. Não é tratada como especificação. |
| Portal do Parceiro (homologação) | https://portaldoparceiro.hml.minfin.gov.ao/ | — | Registo do software e da chave pública do produtor. Não consultado (requer conta). |
| Portal do Parceiro (produção) | https://portaldoparceiro.minfin.gov.ao/ | — | Idem. |
| Legislação de facturação electrónica, SAF-T (AO), IVA | **Por identificar** | — | Ver pendências P-LEG-* no registo de conformidade. |

### 4.3 Regras de versão
- Cada requisito implementado indica a fonte e a versão/data no `docs/compliance/REGISTO_DE_CONFORMIDADE.md`.
- **Não combinar especificações de versões diferentes.** Se aparecer uma nova versão da documentação AGT, criar uma secção nova na análise técnica, listar as diferenças e só depois migrar.
- Guardar uma cópia de trabalho do texto consultado não substitui a fonte; a URL oficial é sempre a referência.

---

## 5. Procedimento antes de executar código, prompts ou scripts

Para qualquer tarefa relevante (nova funcionalidade, regra fiscal, migration, script, dependência, operação destrutiva), apresentar **antes de executar**:

| Fase | Conteúdo |
|---|---|
| **A — Análise teórica** | O quê, porquê, resultado esperado; módulos, ficheiros, APIs, modelos e dependências afectados. |
| **B — Análise legal e fiscal** | Há impacto fiscal, contabilístico, documental ou regulamentar? Fontes consultadas (com versão/data). Classificar cada ponto: **obrigação legal confirmada · requisito técnico oficial · decisão interna de arquitectura · hipótese técnica · questão a esclarecer**. |
| **C — Segurança e impacto** | Dados fiscais, numeração/séries, assinaturas, chaves, isolamento entre empresas, permissões, integridade da BD, auditoria, pagamentos/subscrições, funcionalidades existentes, produção. |
| **D — Plano** | Objectivo · fundamentação · fontes · ficheiros · alterações · riscos · testes · critérios de aceitação · pendências. |
| **E — Decisão** | Requisitos confirmados e alteração segura → executar. Dúvida legal material, especificação em falta, risco de perda de dados ou de violação AGT → **parar a parte afectada**, explicar e apresentar opções. |

Operações destrutivas, alterações críticas à BD ou que toquem dados reais exigem **autorização explícita** do responsável do projecto.

Uma decisão de arquitectura **nunca** é apresentada como obrigação legal.

---

## 6. Segurança e protecção de dados

- Segredos (credenciais AGT, chaves privadas, `DATABASE_URL`, chaves de email/pagamentos) só por variáveis de ambiente ou ficheiros montados em runtime. `.env*` está no `.gitignore`; só `.env.example` (sem valores reais) é versionado.
- Chaves privadas: ficheiros com permissões `0400`, fora da árvore do projecto e fora das imagens Docker; montadas como *secrets* do Docker Compose. Nunca registadas em logs, respostas de API ou mensagens de erro.
- **Distinguir dois tipos de chave** (fonte: doc. AGT "Gestão de Certificados e Chaves"):
  - Chave do **produtor de software** (VN INVOICE) → `jwsSoftwareSignature`. Gerada por nós; a pública é registada no Portal do Parceiro.
  - Chave do **contribuinte** (cada empresa cliente) → `jwsDocumentSignature` e `jwsSignature`. Emitida pela AGT e disponibilizada no portal do contribuinte. **Uma por empresa; nunca partilhada entre empresas.** Guardada cifrada (envelope encryption) e associada ao tenant.
- Toda a integração AGT corre no servidor. O frontend nunca recebe credenciais, chaves ou payloads assinados completos.
- Todas as operações protegidas validam o tenant no servidor; nunca confiar num `tenant_id` vindo do cliente.
- Erros técnicos internos e segredos nunca são mostrados ao utilizador final. As mensagens oficiais da AGT (código + descrição) são mostradas integralmente a utilizadores autorizados.
- Dados pessoais de clientes: recolher apenas o necessário; logs sem NIF/email completos quando não for preciso.

---

## 7. Integridade e conservação dos documentos fiscais

- **Rascunho** não consome número. O número definitivo é atribuído **pelo backend**, em transacção, com lock da série e `UNIQUE (tenant_id, series_id, number)`.
- **Documento emitido é imutável.** Proibido apagar ou editar silenciosamente documentos emitidos, histórico de submissões ou registos de auditoria (sem `DELETE` nem `UPDATE` de campos fiscais; correcções por eventos e documentos rectificativos).
- **Snapshots**: dados do cliente, preços, taxas e totais são congelados no momento da emissão.
- **Rejeição AGT**: o documento rejeitado mantém-se no histórico; a correcção é feita com **novo número**, `documentStatus = "C"` e `rejectedDocumentNo` (fonte: doc. AGT "Registar Factura", campo `documentStatus` e erro E46). Nunca reenviar com o mesmo número.
- Séries electrónicas só são usadas depois de **atribuídas pela AGT** (`solicitarSerie`) e dentro do intervalo autorizado. O sistema nunca inventa uma aprovação de série.
- Prazo de conservação, regras de anulação e de rectificação: **por confirmar na legislação** (pendência P-LEG-02). Até lá, nada é eliminado.

---

## 8. Alterações à base de dados

Antes de qualquer migration ou script que toque dados fiscais:

1. Analisar o schema actual.
2. Explicar as alterações e mostrar a migration **antes** de a aplicar.
3. Avaliar o impacto nos dados existentes.
4. Verificar constraints e relações tenant ↔ documentos ↔ séries.
5. Definir a estratégia de migração e de recuperação (rollback).
6. Confirmar a existência de backup quando houver dados importantes ou reais.
7. Ter testes que verifiquem a integridade após a alteração.

Migrations destrutivas (drop, rename com perda, alteração de tipos monetários) exigem autorização explícita.

---

## 9. Testes, homologação e produção

Estes estados são **distintos** e nunca se confundem em documentação, UI ou relatórios:

`análise teórica → implementação local → testes automatizados → testes de integração → testes em homologação AGT → aprovação/homologação oficial → produção`

- Testes locais usam **mocks e fixtures identificadas** (`DEMO`, `TEST`). Proibido usar credenciais de produção localmente.
- Proibido enviar documentos reais à AGT ou executar operações financeiras reais sem autorização explícita e configuração apropriada. O ambiente `production` da AGT exige `AGT_ALLOW_PRODUCTION=true` explícito.
- Testes a passar **não** significam conformidade nem homologação.
- Antes de qualquer deploy: apresentar riscos, alterações, resultados de testes e passos de recuperação.
- Lint, verificação de tipos e testes têm de ser **executados** (não presumidos) antes de dar uma fase por concluída.

---

## 10. Dúvidas e pendências

Quando algo não está confirmado, registar no `docs/compliance/REGISTO_DE_CONFORMIDADE.md` (secção Pendências):

- Pergunta concreta · impacto no sistema · o que já está confirmado · o que falta · fonte/entidade a consultar · alternativa técnica temporária segura (se existir).

A ausência de resposta oficial **não** autoriza inventar uma regra. Quando necessário, pedir esclarecimento à AGT (contacto oficial para produtores: `produtores.dfe.dcrr.agt@minfin.gov.ao`, segundo a doc. "Autenticação & Autorização") ou revisão por contabilista/jurista qualificado.

---

## 11. Critérios de aceitação de uma funcionalidade

Uma funcionalidade só está **concluída** quando:

1. A análise (§5) foi apresentada e as pendências estão registadas.
2. Os requisitos fiscais usados estão no registo de conformidade com fonte.
3. O código está tipado (TypeScript estrito), sem segredos, e respeita o isolamento entre empresas.
4. Lint, typecheck e testes foram executados e passam (resultados reais no relatório).
5. A UI não afirma nada que não seja verdade (certificação, validação, pagamentos, sucesso).
6. A documentação do módulo está actualizada.

---

## 12. Revisão, aprovação e relatório

- Alterações fiscais, de segurança ou de BD são revistas antes de entrar na branch principal (PR com descrição das fontes).
- **Relatório obrigatório no fim de cada tarefa relevante**: (1) o que foi analisado; (2) fontes consultadas; (3) o que foi implementado; (4) ficheiros alterados; (5) testes executados e resultados; (6) requisitos confirmados; (7) dúvidas/pendências; (8) riscos; (9) o que falta; (10) estado real da homologação.
- Nunca afirmar que uma tarefa está concluída com passos essenciais por executar.

---

## 13. Estado actual dos requisitos (resumo)

O detalhe vive em `docs/compliance/REGISTO_DE_CONFORMIDADE.md`. Resumo a 29/10/2026:

| Situação | Exemplos |
|---|---|
| **Confirmado na doc. técnica AGT** | Basic Auth; RS256 com RSA ≥ 2048 bits; três assinaturas (`jwsSoftwareSignature`, `jwsDocumentSignature`, `jwsSignature`); processamento assíncrono com `requestID` + polling; endpoints `registarFactura`, `obterEstado`, `consultarFactura`, `listarFacturas`, `solicitarSerie`, `listarSeries`, `validarDocumento`; códigos de tipo de documento; correcção de rejeitados com novo número (E46); máximo de 30 documentos por pedido; arredondamento de `taxContribution` por excesso ao cêntimo; `taxPayable` com no máximo 2 casas. |
| **Ambíguo / contraditório na doc.** (I-01 a I-27) | Canonicalização (só "recomendada"); `typ` do cabeçalho JWS; tamanho "256" das assinaturas; se `registarFactura` leva `jwsSignature`; campos assinados em `solicitarSerie`, `listarSeries`, `validarDocumento`; momento da validação das assinaturas; `submissionUUID` por serviço; URLs de homologação; tipos de campos; dia 15 de Dezembro. |
| **Investigado em fontes oficiais (01/11/2026)** | 2 passagens independentes; registo principal com 205 regras (IVA, isenções, IVA cativo, retenções, Selo, RJF, SAF-T): 179 confirmadas por dois revisores, 26 parciais, 30 lacunas identificadas — `docs/fiscal-engine/legal-analysis.md`. Nenhuma activa sem revisão profissional (P-LEG-07). |
| **Por confirmar (legislação)** | Diploma que institui a facturação electrónica e o seu âmbito; taxas de IVA aplicáveis; regras de isenção (anexos 6.4–6.6 não publicados na doc.); prazos de comunicação; conservação; SAF-T (AO) aplicável. |
| **Não implementado** | Homologação AGT; credenciais; registo do software; certificação do software (`softwareValidationNumber`). |

**O VN INVOICE não está certificado nem homologado pela AGT.**
