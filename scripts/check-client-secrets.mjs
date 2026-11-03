// Procura segredos no que chega ao browser (CLAUDE.md, «Segredos só no servidor»; doc. 08).
// Corre depois de `next build`: npm run build && npm run check:client-secrets.
// Lê os valores das variáveis secretas do ambiente (o mesmo do build) e procura-os, e a formatos
// conhecidos de chaves, em .next/static, nas páginas pré-geradas e em public/. Sai com código 1 se encontrar.
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";

const root = process.cwd();

/** Variáveis que o browser pode ver (doc. 05 §10). Tudo o resto com nome de segredo fica de fora do browser. */
const PUBLIC_VARS = new Set(["TURNSTILE_SITE_KEY", "CHATWOOT_WEBSITE_TOKEN", "UMAMI_WEBSITE_ID", "VAPID_PUBLIC_KEY"]);
const SECRET_NAME = /(SECRET|PASSWORD|PASSPHRASE|PRIVATE|API_KEY|API_TOKEN|AUTH_TOKEN|_TOKEN$|API_USER|USERNAME|HMAC|DATABASE_URL)/;
const MIN_VALUE_LENGTH = 8;

const PATTERNS = [
  ["chave privada PEM", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ["chave do Resend", /\bre_[A-Za-z0-9_]{24,}\b/],
  ["endereço Postgres com senha", /postgres(?:ql)?:\/\/[^\s"'`:@/]+:[^\s"'`@/]+@/],
];

/** Pastas servidas ao browser e, nas páginas pré-geradas, só os ficheiros que saem tal como estão. */
const TARGETS = [
  { dir: ".next/static", accept: () => true },
  { dir: ".next/server/app", accept: (file) => /\.(html|rsc|body|meta)$/.test(file) },
  { dir: "public", accept: () => true },
];

async function* walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.isFile()) yield path;
  }
}

const secrets = Object.entries(process.env)
  .filter(([name]) => !name.startsWith("NEXT_PUBLIC_") && !PUBLIC_VARS.has(name) && SECRET_NAME.test(name))
  .filter(([, value]) => value && value.trim().length >= MIN_VALUE_LENGTH)
  .map(([name, value]) => [name, value.trim()]);

try {
  await stat(join(root, ".next/static"));
} catch {
  console.error("Não há build em .next/static. Corra `npm run build` primeiro.");
  process.exit(2);
}

const findings = [];
let scanned = 0;
for (const { dir, accept } of TARGETS) {
  for await (const file of walk(join(root, dir))) {
    if (!accept(file)) continue;
    scanned += 1;
    const content = await readFile(file, "latin1");
    const where = relative(root, file);
    // Só o nome da variável aparece no relatório, nunca o valor.
    for (const [name, value] of secrets) if (content.includes(value)) findings.push(`${where}: valor de ${name}`);
    for (const [label, pattern] of PATTERNS) if (pattern.test(content)) findings.push(`${where}: ${label}`);
  }
}

if (findings.length) {
  console.error(`Encontrados ${findings.length} segredos no código do browser:`);
  for (const finding of findings) console.error(`  ${finding}`);
  process.exit(1);
}
console.log(
  `Sem segredos no código do browser (${scanned} ficheiros; ${secrets.length} variáveis secretas comparadas: ${secrets.map(([n]) => n).join(", ") || "nenhuma"}).`,
);
