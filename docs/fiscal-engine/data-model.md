# Fiscal Engine — Modelo de dados proposto

> **Proposta — não aplicada.** Não existe schema Prisma; esta proposta entra na migration inicial da Fase 3 e será apresentada para revisão antes de aplicada (INSTRUCOES §8). Não há dados existentes a migrar.

## Aplicado a 04/12/2026 (Fase 9, preparado e desligado; D-31)

Só a parte do modelo das regras pedida no doc. 06 §4. Nada foi activado e o cálculo não mudou (`tests/fiscal-engine/equivalence.test.ts` e `tests/fiscal-engine/catalog-frozen.test.ts`).

- **`FiscalRule` (em memória, `src/modules/fiscal-engine/domain/types.ts`)** ganhou três campos opcionais: `legal` (`{ diploma, article, paragraph?, subparagraph? }`, ao lado do `legalBasis` em texto livre, que fica por compatibilidade), `operationTypes` (lista de textos; os valores ficam para a revisão profissional) e `conditions` (lista tipada: `{ kind: "fact", fact, operator: "in" | "not_in", values }` com os factos `issuer.vatRegime`, `customer.kind`, `document.type`, `line.operationType`, `line.exemptionCode`, ou `{ kind: "evidence", description }`). A validação está em `domain/rule-schema.ts` (`parseLegalReference`, `parseConditions`, `parseOperationTypes`, `fiscalRuleShapeErrors`); um motivo de isenção numa condição tem de existir na tabela oficial da AGT. **As condições não são avaliadas pelo cálculo.** Nenhuma regra do catálogo v1 usa ainda estes campos.
- **`fiscal_rule_versions`** (migração `20261204100000_fiscal_rule_versions`, modelo `FiscalRuleVersion`): `rule_id`, `version`, `author`, `recorded_at`, `reason`, `snapshot` (a regra completa). `UNIQUE (rule_id, version)`; o retrato tem de ter o mesmo id, a mesma versão e um estado conhecido; trigger recusa `UPDATE`, `DELETE` e `TRUNCATE`. Regras globais, sem `tenant_id` (ver «Decisões»). Gravação por `recordFiscalRuleVersion` (`infrastructure/rule-versions.ts`), que valida a forma antes de gravar. Gravar uma versão não muda o catálogo em uso nem activa nada.
- **Não acrescentados:** impostos `II` e `IRT` (só quando houver regras validadas para eles), a tabela `FiscalRule` na base e as restantes entidades desta proposta.

Cada entidade só é proposta se tiver justificação directa num requisito do brief ou da análise legal.

## Entidades

```prisma
/// Regra fiscal global (publicada pela plataforma). Imutável por versão.
model FiscalRule {
  id              String   // identificador lógico imutável, ex. "IVA-STD"
  version         Int
  tax             String   // IVA | IS | IEC | CEOC | NS | RET_II | RET_IRT ...
  treatment       String   // subject | exempt | not_subject | withholding
  ratePercent     Decimal? @db.Decimal(7, 4)
  method          String?  // percentagem | valor fixo | outro (documentado)
  officialCode    String?  // ex. taxCode AGT (NOR/ISE…) ou código de isenção oficial
  name            String
  description     String
  legalBasis      String   // diploma + artigo + alínea
  sourceUrl       String
  conditions      Json     // condições estruturadas (ex. exige comprovativo X)
  validFrom       DateTime @db.Date
  validTo         DateTime? @db.Date
  status          FiscalRuleStatus // draft|in_review|confirmed|active|suspended|expired|superseded|rejected
  supersededBy    String?  // "id@versão"
  reviewedAt      DateTime?
  reviewedBy      String?  // utilizador da equipa de conformidade
  activatedAt     DateTime?
  activatedBy     String?
  createdAt       DateTime @default(now())
  @@id([id, version])
  @@index([tax, status, validFrom])
}

/// Perfil fiscal por empresa (tenant). Histórico por versões.
model CompanyFiscalProfile {
  id            String   @id @default(uuid())
  tenantId      String
  version       Int
  taxId         String
  vatRegime     String?  // valor só de lista confirmada; null = não configurado (erro impeditivo)
  activities    Json     // códigos de actividade (CAE/eacCode) quando confirmados
  validFrom     DateTime @db.Date
  validTo       DateTime? @db.Date
  validation    String   // pending | verified | rejected
  notes         String?
  createdBy     String
  createdAt     DateTime @default(now())
  @@unique([tenantId, version])
}

/// Benefício/isenção dependente de prova (ex. autorização). Sem prova verificada → só aviso, nunca aplicação.
model CompanyFiscalBenefit {
  id          String   @id @default(uuid())
  tenantId    String
  ruleId      String
  ruleVersion Int
  evidenceRef String?  // ficheiro em storage privado
  verified    Boolean  @default(false)
  verifiedBy  String?
  validFrom   DateTime @db.Date
  validTo     DateTime? @db.Date
  @@index([tenantId])
}

/// Configuração fiscal predefinida de um artigo (por tenant).
model ItemFiscalDefault {
  itemId          String  @id
  tenantId        String
  ruleId          String
  ruleVersionHint Int?    // indicativo; a versão aplicada é resolvida na emissão
  withholdingRuleId String?
  priceIncludesVat Boolean @default(false)
  @@index([tenantId])
}

/// Retrato fiscal imutável gravado na emissão.
model DocumentFiscalSnapshot {
  documentId   String   @id
  tenantId     String
  engineVersion String
  fiscalDate   DateTime @db.Date
  context      Json     // perfil, cliente, tipo, regras usadas (id+versão)
  result       Json     // linhas, totais por categoria, retenções, explicações
  hash         String   // SHA-256 de context+result canónicos
  createdAt    DateTime @default(now())
  @@index([tenantId, fiscalDate])
}

/// Auditoria de configuração fiscal (append-only, protegida por trigger).
model FiscalAuditEvent {
  id          BigInt   @id @default(autoincrement())
  tenantId    String?  // null = regra global
  actorId     String
  action      String   // propose | review | activate | suspend | expire | profile_change | item_config_change
  entity      String
  entityId    String
  before      Json?
  after       Json?
  reason      String
  legalRef    String?
  createdAt   DateTime @default(now())
  @@index([tenantId, createdAt])
}
```

## Decisões

- `Decimal(18,2)` para totais, `Decimal(18,6)` para preços/quantidades (já decidido em `docs/database.md`); percentagens `Decimal(7,4)`. Nunca `float`.
- Regras globais sem `tenantId`; regras privadas por tenant **não** são propostas nesta fase (o brief menciona-as; não há requisito legal que as justifique — [ARQ], reavaliar).
- Não se cria tabela de "cálculos" transitórios: pré-visualizações não são persistidas; só o snapshot na emissão.
- Triggers impedem `UPDATE`/`DELETE` em `DocumentFiscalSnapshot` e `FiscalAuditEvent`, e `UPDATE` de colunas normativas em `FiscalRule` (alterar = nova versão).
- Backups: snapshots e auditoria incluídos no backup diário da BD (ver `docs/deployment.md`).
