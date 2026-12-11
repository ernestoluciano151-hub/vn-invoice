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

## 4. Cofre das chaves dos contribuintes (F6, feito a 10/12/2026)

Aprovado pelo responsável com três decisões: **chave-mestra num Docker secret**, **carregamento só pela equipa no backoffice** e **a chave substituída deixa de existir**. Só homologação: produção espera pela P-AGT-09 e pela J-09.

| Peça | Onde | O que faz |
|---|---|---|
| Cifra em envelope | `src/modules/agt/keys/envelope.ts` | AES-256-GCM com uma DEK aleatória por chave; a DEK cifrada com a chave-mestra. Os dois cifrados levam como dados autenticados a empresa, o NIF, o ambiente e o id da linha: copiados para outra linha não abrem. Guarda-se o identificador público da chave-mestra (`master_key_id`) |
| Ficheiro da chave | `src/modules/agt/keys/taxpayer-key-file.ts` | Só PEM (PKCS#8, PKCS#8 cifrado ou PKCS#1), RSA de 2048 bits ou mais, até 16 KB. A senha do ficheiro serve só para o abrir e não se guarda; guarda-se o PKCS#8. Impressão digital: SHA-256 da chave pública (SPKI DER). As mensagens nunca repetem o ficheiro |
| Base | migração `20261211100000_agt_taxpayer_credential` (só aditiva) | Uma chave em uso por empresa e ambiente; só homologação (restrição própria, a tirar numa migração quando a P-AGT-09 e a J-09 tiverem resposta); retirar apaga os cifrados e guarda quem e quando; nada mais muda; nada se apaga; sem `TRUNCATE` |
| Fornecedor | `src/modules/agt/keys/credential-repository.ts` (`DbTaxpayerKeyProvider`) | Abre a chave só para assinar, confere empresa e NIF (uma empresa que mudou de NIF não assina com a chave antiga) e apaga o PKCS#8 decifrado da memória. Falhas: o motivo vai para o log do servidor, sem bytes; a interface diz só que não abriu |
| Backoffice | `src/modules/platform-admin/agt-keys-store.ts`, ficha da empresa | Carregar, substituir e retirar, só `PLATFORM_ADMIN` (`agt.keys.manage`), com motivo, só para empresas de `AGT_TRIAL_TENANT_IDS` em homologação. O NIF é o da ficha da empresa. Auditoria da plataforma (com o motivo) e da empresa (sem ele) na mesma transacção, com a impressão digital e nunca a chave |
| Uso | `src/app/app/agt-actions.ts` (`consultAtAgt`) | O botão «Consultar na AGT» assina com a chave do cofre. A tarefa de envio recebe o mesmo fornecedor quando for ligada ao arranque |

**Chave-mestra.** Gera-se com `openssl rand -base64 32` e entra por `AGT_KEY_ENCRYPTION_KEY_FILE` (Docker secret, na lista de `src/lib/server/secret-files.ts`), nunca na imagem, no Git ou na base. Tem de ter uma cópia guardada à parte da cópia da base: sem ela, as chaves cifradas não abrem e têm de ser carregadas de novo. **Rotação**, por agora: gerar uma nova, trocar o segredo e carregar de novo as chaves das empresas (as antigas deixam de abrir e o backoffice mostra o erro). Re-cifrar as DEK sem recarregar fica para quando houver chaves de produção.

Hoje, numa construção de produção (`NODE_ENV=production`), a emissão da AGT está fechada (`agtIssueEnvironment`), por isso o backoffice de produção mostra «Só se carrega a chave AGT de empresas do ensaio em homologação» e não pede a chave-mestra. O ensaio corre em desenvolvimento, com a chave-mestra no `.env.local`.
