# AGT — Estratégia de assinatura

> Fonte: AGT-FE-v1 "Estrutura das Assinaturas Digitais", "Gestão de Certificados e Chaves" e páginas de serviço (29/10/2026). Implementação: `src/modules/agt/signing/`. Testes: `tests/agt/jws.test.ts`, `tests/agt/canonical-json.test.ts`.

## Confirmado [DOC]
- RS256 (RSA + SHA-256), chaves RSA ≥ 2048 bits (4096 recomendado), formato PEM recomendado. (PKCS#1 v1.5 decorre da definição de RS256 no RFC 7518 — não do texto AGT.)
- JWS Compact Serialization; Base64URL **sem padding**.
- Assina-se o **objecto JSON completo** — nunca a concatenação de campos.
- Três assinaturas: `jwsSoftwareSignature` (chave do produtor), `jwsDocumentSignature` e `jwsSignature` (chave do contribuinte).

## Implementação [ARQ]
- `signJws(payload, key, { typ })`: cabeçalho `{"alg":"RS256","typ":…}`, payload serializado por `canonicalize`, assinatura `crypto.sign("sha256", …)`.
- **Sem `iat`** nem outras claims: o payload contém "apenas os campos exigidos" (ver nota sobre `iat` após §3 da análise técnica).
- `SigningKey` embrulha a `KeyObject`: o PEM não é guardado; `toJSON`/`toString`/`inspect` devolvem `REDACTED`; erros de leitura não reproduzem o conteúdo.
- Chaves < 2048 bits, não-RSA ou públicas são recusadas antes de assinar.
- `verifyJws` só aceita `alg: RS256` (rejeita `none` e outros).

## Ambiguidades (não implementadas como facto)
| Ponto | Escolha provisória | Pendência |
|---|---|---|
| Ordem das chaves / canonicalização | Ordem de inserção = ordem dos exemplos oficiais; `sortKeys` disponível | P-AGT-01 |
| `typ` | `JWT` (texto), configurável `AGT_JWS_TYP=JOSE` (exemplos) | P-AGT-02 |
| `jwsSignature` de `registarFactura` | Campo nem sequer documentado neste serviço (I-20). `{taxRegistrationNumber, submissionUUID}` — **hipótese**, bloqueado em produção | P-AGT-03 |
| `jwsSignature` de `validarDocumento` | 5 campos do bloco "Payload assinatura" (a tabela lista 2) — bloqueado em produção | P-AGT-03 / I-24 |
| Momento da validação das assinaturas | Recepção ou processamento — tratados os dois | P-AGT-11 / I-21 |
| `jwsSignature` de `solicitarSerie` | 5 campos do bloco "Payload assinatura" | P-AGT-03 / I-07 |
| `jwsSignature` de `listarSeries` | `{taxRegistrationNumber}` | P-AGT-03 / I-08 |
| `signatureVersion` | Enviado em `softwareInfoDetail`, fora da assinatura | P-AGT-04 |

**Correcção (01/11/2026):** a documentação da API (v1) não define um hash encadeado, mas o **Decreto Executivo n.º 74/19** (regras de validação de software) exige uma assinatura RSA por documento **encadeada com o hash do documento anterior** da mesma série/tipo, e a menção impressa "xxxx-Processado por programa validado n.º …/AGT" (registo: SAFT-TEC-02, RJF-MENC-01). A relação com as assinaturas JWS da FE está por esclarecer (P-AGT-14). Nada foi implementado.

## Armazenamento e rotação de chaves
Ver `authentication.md` §3.
