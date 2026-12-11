# AGT — Configuração e deploy

## Ambientes [ARQ]

| `AGT_ENVIRONMENT` | Uso | Rede |
|---|---|---|
| `disabled` (omissão) | dev sem integração | nenhuma chamada |
| `mock` | testes/dev com cliente falso | nenhuma chamada |
| `homologation` | testes oficiais | `https://sifphml.minfin.gov.ao` [DOC] |
| `production` | real | `https://sifp.minfin.gov.ao` [DOC]; exige `AGT_ALLOW_PRODUCTION=true` e `NODE_ENV=production` |

Proibido: credenciais de produção em `.env` locais; apontar homologação para o host de produção (o código recusa).

## Variáveis
Ver `.env.example`. Segredos (`AGT_PASSWORD`, passphrase, chave-mestra) via Docker secrets/ficheiros, nunca na imagem.

## Docker Compose (produção, Fase 8)
```yaml
services:
  app:
    secrets: [agt_password, agt_software_key, agt_key_passphrase, agt_key_encryption_key]
    environment:
      AGT_ENVIRONMENT: homologation
      AGT_SOFTWARE_PRIVATE_KEY_PATH: /run/secrets/agt_software_key
  agt-worker:            # mesmo image, comando do worker de submissão/polling
    secrets: [...]
secrets:
  agt_software_key: { file: /srv/vn-invoice/secrets/agt_software_key.pem }   # 0400, fora do repositório
```

## Checklist antes de activar homologação
- [ ] Credenciais recebidas e guardadas como secret.
- [ ] Chave do software gerada (4096) e pública registada no Portal do Parceiro de homologação.
- [ ] `AGT_SIGNATURE_VERSION` definido.
- [ ] Pendências P-AGT-01..05 respondidas ou aceites como risco de teste.
- [ ] Worker com logs sem segredos (verificado). Hoje a tarefa corre dentro do servidor (`instrumentation-node.ts`), só com `AGT_WORKER_ENABLED=true`, em homologação e no Mac do responsável (D-41).
