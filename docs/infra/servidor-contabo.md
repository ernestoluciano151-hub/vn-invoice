# Servidor de produção — Contabo VPS

> Configurado em 01/11/2026. Estado real verificado nessa data. **Ainda não executa a aplicação** (a Fase 3 — base de dados — e o deploy com Docker Compose vêm depois). Serve uma **página provisória** (Caddy) — ver abaixo.

## Inventário

| Item | Valor |
|---|---|
| Fornecedor / produto | Contabo · Cloud VPS 6 (2026) · região EU |
| Instância | `vmi3707146` |
| IPv4 / IPv6 | `173.249.41.218` · `2a02:c207:2370:7146::1/64` |
| Recursos | 6 vCPU · 12 GB RAM · 200 GB disco |
| Sistema | Ubuntu 24.04.5 LTS · fuso horário **UTC** (a aplicação converte para Africa/Luanda) |
| Backup Contabo | Auto Backup **activo** (painel); snapshots: nenhum |
| Consola de emergência | VNC no painel Contabo (usar se o SSH falhar) |
| Domínio | `vninvoice.co.ao` — registado na Interweb a 01/11/2026 (válido até 01/11/2027, renovação anual) |
| DNS | Desde 07/11/2026 na **Cloudflare** (plano gratuito, conta do responsável): nameservers `rick.ns.cloudflare.com` e `suzanne.ns.cloudflare.com`, alterados no painel da Interweb (que continua a ser o registador). Registos copiados da Interweb: `A @`, `A admin`, `A pagamentos-teste` → 173.249.41.218 (o `pagamentos-teste` sai a 24/11/2026: já não está no `Caddyfile` e o registo apaga-se na Cloudflare); `www` CNAME → `@`; `send` e `rsend` CNAME e `resend._domainkey` TXT (Resend); `_dmarc` e `_rlxparked` TXT. Proxy ligado só em `@`, `www` e `admin`. Ver `deploy-producao.md`, passo 7 |

## Acesso

- Só por **chave SSH**: `ssh -i ~/.ssh/vn_invoice_contabo deploy@173.249.41.218`
- `root` **não** entra por SSH; login por palavra-passe **desactivado** (`/etc/ssh/sshd_config.d/00-vn-invoice-hardening.conf`, lido antes do ficheiro do cloud-init).
- Utilizador `deploy`: grupos `sudo` (sem palavra-passe — a conta não tem palavra-passe) e `docker`.
- A chave privada está apenas no Mac do responsável (`~/.ssh/vn_invoice_contabo`). **Nunca** a colocar no repositório. Para dar acesso a outra pessoa: nova chave dela, acrescentada a `/home/deploy/.ssh/authorized_keys`.

## Segurança aplicada

| Medida | Configuração |
|---|---|
| Firewall (UFW) | entrada negada por omissão; abertas só 22 (SSH), 80, 443 |
| fail2ban | jail `sshd`: 5 tentativas / 10 min → bloqueio 1 h |
| Actualizações | `unattended-upgrades` diário (segurança) |
| Docker | Engine 29.9.2 + Compose v5.6.1 (repositório oficial); logs com rotação 10 MB × 5; `live-restore` |

**Atenção Docker + UFW:** portas publicadas por contentores (`ports:`) contornam o UFW. Regra para o `compose.production.yaml`: **só o proxy HTTPS publica portas (80/443)**; PostgreSQL e a aplicação ficam apenas na rede interna do Compose, sem `ports:`.

## Outra aplicação no servidor: VN Tickets & Events (29/12/2026)

Instalada com autorização do responsável, ainda **sem acesso público**. É um produto separado: repositório, base de dados, segredos e contentores próprios (projecto `vn-tickets` do Compose).

| Item | Valor |
|---|---|
| Pasta | `/srv/vn-tickets` (deploy:deploy, 750) |
| Portas | `3100` (app), `3180` (Nginx), `55432` (Postgres), `56379` (Redis), todas só em `127.0.0.1` |
| Limites de memória | app 1,5 GB, worker 512 MB, Postgres 1 GB, Nginx 128 MB; o Redis não tem limite no contentor, só os 256 MB de dados |
| Ligação ao VN INVOICE | Só o bloco `tickets.vninvoice.co.ao` no `Caddyfile` (`deploy-producao.md`, §3.1) |

- **Swap:** 4 GB em `/swapfile`, permanente (`/etc/fstab`; a versão anterior ficou em `/etc/fstab.antes-swap-vn-tickets`). O servidor não tinha nenhuma.
- **Impacto medido durante a instalação:** 486 pedidos à página inicial do VN INVOICE, nenhum falhado, o mais lento em 1,6 s; nunca menos de 8,5 GB de memória disponível.
- **Reinício:** a 29/12/2026 havia um pendente por actualizações do sistema, e a Contabo avisou nesse dia que ia desligar e ligar o servidor a partir das 18h (actualização da plataforma dela). Conferido antes, só a ler: o Docker arranca com o sistema e todos os contentores das duas aplicações têm `restart: unless-stopped`.

## Página provisória (01/11/2026)

- Código: `deploy/placeholder/` (compose, Caddyfile, `site/index.html`); no servidor em `/srv/vn-invoice/app/placeholder`. A aplicação de produção fica em `/srv/vn-invoice/code` (ver `deploy-producao.md`).
- Contentor `placeholder-caddy-1` (`caddy:2.10-alpine`, `restart: unless-stopped`) publica 80/443 (TCP) e 443/UDP; `www` → redirecção 308 para o domínio principal.
- HTTPS automático: o Caddy tenta emitir o certificado e reenvia com backoff até a delegação `.ao` ficar pública. Ver estado: `docker compose logs -f` na pasta acima.
- Actualizar a página: editar `deploy/placeholder/site/index.html`, copiar com `scp` e não é preciso reiniciar.
- **04/11/2026:** registo DNS `pagamentos-teste` (A, 173.249.41.218) criado no interweb.ao para o webhook do ensaio de pagamentos (D-34). **Por aplicar no servidor:** o `Caddyfile` e o `compose.yaml` de `deploy/placeholder/` (site `pagamentos-teste` só com `POST /api/webhooks/easypay`, Caddy na rede do anfitrião, 443/UDP aberto no UFW). Comandos e reversão em `docs/infra/ensaio-pagamento-real.md` §1.
- **03/11/2026:** a página passou a identificar o produtor do software (Versão de Negócios, Lda, NIF, responsável legal e telefone, fornecidos pelo responsável), pedido para o processo da AGT. Sem qualquer afirmação de certificação. Verificado: `https://vninvoice.co.ao` responde 200 com o ficheiro do repositório, `www` redirecciona (301) e o certificado Let's Encrypt é válido de 01/11/2026 a 30/01/2027 (renovação automática pelo Caddy).

## Estrutura

```
/srv/vn-invoice/          (deploy:deploy, 750)
├── app/                  código/compose de produção
├── backups/              dumps da base de dados (a configurar com cópia fora do servidor)
└── secrets/              (700) segredos montados como Docker secrets — nunca no Git
```

## Pendente

1. ~~Delegação de `vninvoice.co.ao`~~ ✅ publicada; o Caddy emitiu o certificado a 01/11/2026 (confirmado a 03/11/2026 em 8.8.8.8 e 1.1.1.1).
2. ~~`Dockerfile`, compose e Caddyfile~~ ✅ preparados a 05/11/2026 (`deploy/production/`); procedimento em `deploy-producao.md`, por correr no servidor.
3. Backups da BD com cópia **fora** do servidor (Contabo Object Storage ou outro) e teste de restauro.
4. Monitorização (uptime, disco, certificados).
5. Riscos de servidor único (sem alta disponibilidade): documentados em `docs/risks.md`; recuperação = reinstalação + restauro do último backup.
