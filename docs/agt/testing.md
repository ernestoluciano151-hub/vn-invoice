# AGT — Testes e homologação

> Testes locais ≠ homologação. Nada aqui foi executado contra servidores da AGT.

## Testes automatizados existentes (locais)
Executar: `node --test "tests/agt/*.test.ts"` (Node ≥ 23.6; sem dependências).

| Ficheiro | Cobre |
|---|---|
| `tests/agt/jws.test.ts` | Base64URL; estrutura JWS; `typ`; verificação; rejeição (chave errada, payload alterado, `alg: none`, formato); RSA < 2048 e não-RSA rejeitadas; chave privada nunca exposta; payloads oficiais. |
| `tests/agt/canonical-json.test.ts` | Serialização compacta, ordem, números, UTF-8, rejeição de valores não serializáveis, determinismo. |
| `tests/agt/workflow.test.ts` | Configuração (disabled por omissão, produção bloqueada, homologação ≠ produção, redacção de segredos); Basic Auth (exemplo oficial); estados e E46; `resultCode`; backoff; séries (janela, intervalo, titularidade); erros (dois formatos); mapeamento (tipos, `documentNo`, QR, números exactos, 999999999, validações); pedidos assinados verificáveis; limite de 30; isolamento de chaves entre empresas. |

Fixtures: chaves RSA geradas no momento do teste; NIF `000000000/000000001`; séries `TESTE…`; taxa fictícia de 10% identificada como tal.

## Por implementar (dependem da Fase 3)
Submissão e polling com BD (idempotência por `submissionUUID`, recuperação após reinício, workers concorrentes), isolamento de tenants nas consultas Prisma, reconciliação, SAF-T.

## Plano de homologação
1. Pedir credenciais Basic Auth (email oficial) — **responsável do projecto**.
2. Gerar o par de chaves do software (homologação) e registar a pública no Portal do Parceiro de homologação.
3. Obter `softwareValidationNumber` / processo de certificação (P-AGT-10).
4. Obter uma conta de contribuinte de testes e a sua chave (P-AGT-09); registar estabelecimento ou usar "SEDE".
5. Esclarecer P-AGT-01 a P-AGT-08 por escrito; ajustar `payloads.ts`/configuração.
6. Em homologação: `listarSeries` → `solicitarSerie` → `registarFactura` (1 documento) → `obterEstado` até final → `consultarFactura` → caso rejeitado e correcção com `documentStatus C` → lote de 30 → erros forçados (E04, E12, E22, assinatura inválida).
7. Guardar evidências (pedido sem segredos, resposta, data) em `docs/compliance/homologacao/`.
8. Só com aprovação oficial: configurar produção (`AGT_ALLOW_PRODUCTION=true`).

**Estado real: não iniciado.**
