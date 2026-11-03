// Gera o par de chaves VAPID das notificações push e escreve-o no .env.local (doc. 05 §11).
// A chave privada nunca é mostrada. Não substitui chaves que já existam: trocar as chaves invalida todas as
// subscrições (cada browser teria de voltar a activar), por isso só com --rodar.
// Em produção, a privada vai para /srv/vn-invoice/secrets/vapid_private_key (docs/infra/segredos-producao.md).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import webpush from "web-push";

const file = ".env.local";
const rotate = process.argv.includes("--rodar");
let env = existsSync(file) ? readFileSync(file, "utf8") : "";
const has = (name) => new RegExp(`^${name}=.+$`, "m").test(env);

if (has("VAPID_PRIVATE_KEY") && !rotate) {
  console.log("Já existem chaves VAPID no .env.local; nada mudou. Para as trocar: npm run push:keys -- --rodar");
  process.exit(0);
}

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
function set(name, value) {
  const line = `${name}=${value}`;
  env = new RegExp(`^${name}=.*$`, "m").test(env) ? env.replace(new RegExp(`^${name}=.*$`, "m"), line) : `${env.replace(/\n?$/, "\n")}${line}\n`;
}
set("VAPID_PUBLIC_KEY", publicKey);
set("VAPID_PRIVATE_KEY", privateKey);
writeFileSync(file, env, { mode: 0o600 });
console.log(`Chaves VAPID escritas no ${file}. Chave pública: ${publicKey}`);
