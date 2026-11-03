// Gera .env.chatwoot.local para o Chatwoot local (compose.chatwoot.yaml) com segredos aleatórios.
// Não mostra nenhum valor. Se o ficheiro já existir, não mexe (os volumes dependem das senhas).
// Variáveis segundo o .env.example oficial do Chatwoot (github.com/chatwoot/chatwoot).
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";

const file = ".env.chatwoot.local";
if (existsSync(file)) {
  console.log(`${file} já existe; nada mudou.`);
  process.exit(0);
}

const hex = (bytes) => randomBytes(bytes).toString("hex");
const postgresPassword = hex(24);
const redisPassword = hex(24);

const lines = [
  "# Chatwoot local (desenvolvimento). Gerado por scripts/chatwoot-setup.mjs. Não partilhar, não commitar.",
  `SECRET_KEY_BASE=${hex(64)}`,
  "FRONTEND_URL=http://localhost:3100",
  "FORCE_SSL=false",
  // A conta de administrador cria-se na página de instalação; depois disso ninguém se regista sozinho.
  "ENABLE_ACCOUNT_SIGNUP=false",
  "DEFAULT_LOCALE=pt",
  "POSTGRES_HOST=postgres",
  "POSTGRES_USERNAME=postgres",
  `POSTGRES_PASSWORD=${postgresPassword}`,
  "REDIS_URL=redis://redis:6379",
  `REDIS_PASSWORD=${redisPassword}`,
  "RAILS_ENV=production",
  "RAILS_MAX_THREADS=5",
  "RAILS_LOG_TO_STDOUT=true",
  "LOG_LEVEL=info",
  "ACTIVE_STORAGE_SERVICE=local",
  // Sem SMTP em desenvolvimento: o Chatwoot local não envia emails.
  "MAILER_SENDER_EMAIL=VN INVOICE Suporte <suporte@localhost>",
  "SMTP_ADDRESS=",
  "ENABLE_PUSH_RELAY_SERVER=false",
  "DISABLE_TELEMETRY=true",
  "",
];
writeFileSync(file, lines.join("\n"), { mode: 0o600 });
console.log(`${file} criado (segredos aleatórios, não mostrados).`);
