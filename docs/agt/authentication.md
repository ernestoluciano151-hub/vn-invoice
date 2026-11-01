# AGT — Autenticação, credenciais e chaves

> Fonte: AGT-FE-v1 "Autenticação & Autorização" e "Gestão de Certificados e Chaves" (29/10/2026).

## 1. Basic Auth [DOC]
Todas as chamadas: `Authorization: Basic base64(username:password)`. Credenciais emitidas **ao produtor de software** mediante pedido para `produtores.dfe.dcrr.agt@minfin.gov.ao` (nome e NIF da empresa produtora). Implementação: `basicAuthHeader` em `src/modules/agt/http/client.ts` (testado contra o exemplo oficial).

**Estado:** credenciais ainda **não pedidas**. Acção administrativa do responsável do projecto.

## 2. Quem tem que chave

| Material | Titular | Origem [DOC] | Uso | Onde vive [ARQ] |
|---|---|---|---|---|
| Username/password Basic Auth | Produtor (VN INVOICE) | AGT, por email | todas as chamadas | Docker secret `agt_password`; variável `AGT_USERNAME` |
| Chave privada do software | Produtor | **gerada por nós**; pública registada no Portal do Parceiro | `jwsSoftwareSignature` | ficheiro montado `/run/secrets/agt_software_key.pem` (0400), passphrase em secret separado |
| Chave privada do contribuinte | Cada empresa cliente | **gerada pela AGT**, no portal do contribuinte | `jwsDocumentSignature`, `jwsSignature` | BD, cifrada por tenant (envelope encryption) |

**Nunca**: no Git, no frontend, em imagens Docker, em logs, em mensagens de erro. Uma empresa nunca usa a chave de outra (`InMemoryTaxpayerKeyProvider` e a futura implementação Prisma verificam tenant **e** NIF).

## 3. Armazenamento e rotação [ARQ]

- **Chave do software**: gerar com `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -aes-256-cbc` numa máquina controlada; registar a pública no Portal do Parceiro (homologação primeiro). Um par **por ambiente** (homologação ≠ produção).
- **Rotação**: novo par → registar pública (nova `signatureVersion`) → configurar `AGT_SIGNATURE_VERSION` → manter a antiga activa até drenar submissões pendentes → revogar no portal.
- **Comprometimento** [DOC]: revogar no portal, gerar novo par, actualizar a pública. Documentos já aceites continuam válidos; novas submissões com a chave revogada são recusadas.
- **Chaves de contribuintes**: cifra com DEK (AES-256-GCM) por chave; DEK cifrada com chave-mestra (`AGT_KEY_ENCRYPTION_KEY`, secret de servidor, fora da BD e dos backups da BD). Rotação da chave-mestra = re-cifrar DEKs.
- **Pendente (P-AGT-09)**: formato em que a AGT entrega a chave do contribuinte e enquadramento de um produtor SaaS a assinar em nome de múltiplos contribuintes.
