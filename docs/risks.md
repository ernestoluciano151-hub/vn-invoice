# VN INVOICE — Riscos

> Fase P0 · Versão 0.1

| # | Risco | Prob. | Impacto | Mitigação | Dono |
|---|---|---|---|---|---|
| R1 | Fuga de dados entre empresas | Média | **Fatal** | Isolamento em três camadas + suite obrigatória de isolamento; nenhum módulo fecha sem ela | Eng. |
| R2 | Números de documento duplicados ou com buracos | Média | **Fatal** | Lock de série em transacção + constraint única + teste de concorrência | Eng. |
| R3 | Requisitos fiscais/AGT desconhecidos obrigarem a alterar documentos já emitidos | **Alta** | Alto | Campos `hash`/`previous_hash` reservados; snapshots; `document_events`; nenhuma afirmação de conformidade antes de certificação. **Acção: obter os requisitos oficiais antes de P4** | Ernesto |
| R4 | Documentação/credenciais EMIS demorarem | Alta | Médio | Provider interno com confirmação manual pelo mesmo caminho de código; negócio funciona sem a integração | Ernesto |
| R5 | Activação dupla de subscrição por pagamento repetido | Média | Alto | `UNIQUE (payment_id)` em `subscription_periods` + estados guardados + testes | Eng. |
| R6 | Erros de arredondamento em documentos | Média | Alto | `Decimal` em toda a parte, regra de arredondamento fixada e testada com casos-armadilha | Eng. |
| R7 | Perda de dados por falha ou migration destrutiva | Baixa | **Fatal** | Backups + PITR + restauro testado + backup antes de cada migration + revisão obrigatória | DevOps |
| R8 | Abuso de trials repetidos | Média | Médio | Email verificado, NIF único entre contas activas, rate limiting, revisão pelo Super Admin | Eng. |
| R9 | Geração de PDF lenta com volume | Média | Médio | Geração assíncrona em fila, cache do ficheiro emitido, medição em P4 antes de escolher a biblioteca | Eng. |
| R10 | Âmbito a crescer (stock, contabilidade, salários) | **Alta** | Alto | Roadmap fechado até P6; tudo o resto entra em lista de pós-lançamento | Ernesto |
| R11 | Dependência da Vercel/Supabase (preço ou limites) | Média | Médio | Postgres normal e Next.js sem APIs proprietárias no domínio; migração para VPS possível sem reescrita | Eng. |
| R12 | Emails a cair em spam (avisos de trial e facturas) | Alta | Médio | Domínio próprio com SPF, DKIM e DMARC; fornecedor com boa reputação; log de envios | DevOps |
| R13 | Conectividade e velocidade em Angola | Alta | Médio | Server Components, payloads pequenos, PDF sob pedido, UI utilizável em 3G | Eng. |
| R14 | Um só programador — factor de autocarro | Alta | Alto | Documentação em `docs/`, decisões registadas, código modular, testes como especificação | Ernesto |

## Três decisões que precisam de ti antes de P4

1. **Requisitos fiscais aplicáveis** (R3) — que tipos de documento são obrigatórios, que menções têm de constar, que regras de integridade e comunicação existem. Fonte oficial, não suposição.
2. **Preços e limites dos planos** (P2) — os valores concretos de cada plano em AOA.
3. **Documentação EMIS** (R4) — quando existir, entra a integração real.

Nenhuma destas bloqueia o arranque da Fase P1.
