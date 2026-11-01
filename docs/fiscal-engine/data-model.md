# Fiscal Engine — Modelo de dados proposto

> **Proposta — não aplicada.** Não existe schema Prisma; esta proposta entra na migration inicial da Fase 3 e será apresentada para revisão antes de aplicada (INSTRUCOES §8). Não há dados existentes a migrar.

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
