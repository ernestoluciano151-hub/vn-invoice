// Teste de recuperação: restaura uma cópia numa base temporária e confirma que os documentos voltam
// inteiros. npm run db:restore-check [ficheiro.dump]  (sem ficheiro, usa a cópia mais recente de backups/)
// Confere o SHA-256 do ficheiro da cópia, o número de linhas das tabelas de negócio face à base de origem
// e, PDF a PDF, que o conteúdo restaurado ainda dá o SHA-256 e o tamanho registados. A base temporária
// é apagada no fim. Nunca toca na base de origem.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const user = process.env.POSTGRES_USER;
const source = process.env.POSTGRES_DB;
if (!user || !source) {
  console.error("Defina POSTGRES_USER e POSTGRES_DB (npm run db:restore-check lê o .env.local).");
  process.exit(2);
}
const COMPOSE = ["compose", "--env-file", ".env.local", "-f", "compose.dev.yaml", "exec", "-T", "postgres"];
const TABLES = ["organization", "company_profile", "customer", "catalog_item", "document", "document_pdf", "deleted_draft", "audit_log", "consent_events"];

function run(args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", [...COMPOSE, ...args], { stdio: [input ? "pipe" : "ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    if (input) createReadStream(input).pipe(child.stdin);
    child.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`${args[0]} falhou (${code}): ${err.trim().slice(0, 300)}`))));
  });
}
const sql = (database, query) => run(["psql", "-U", user, "-d", database, "-At", "-v", "ON_ERROR_STOP=1", "-c", query]);

async function latestBackup() {
  const dir = process.env.BACKUP_DIR ?? "backups";
  const files = (await readdir(dir)).filter((f) => f.endsWith(".dump")).sort();
  if (!files.length) throw new Error(`Não há cópias em ${dir}/. Corra npm run db:backup primeiro.`);
  return join(dir, files.at(-1));
}

const file = process.argv[2] ?? (await latestBackup());
const problems = [];

// 1. O ficheiro é o que foi criado (SHA-256 guardado ao lado).
const expected = (await readFile(`${file}.sha256`, "utf8").catch(() => "")).split(/\s+/)[0];
const actual = createHash("sha256").update(await readFile(file)).digest("hex");
if (!expected) problems.push(`falta ${file}.sha256`);
else if (expected !== actual) problems.push("o SHA-256 do ficheiro da cópia não bate com o registado");

const target = `vn_invoice_restore_check_${Date.now()}`;
await sql("postgres", `create database "${target}"`);
try {
  // 2. Restauro completo (estrutura, dados, triggers e verificações).
  await run(["pg_restore", "-U", user, "-d", target, "--no-owner", "--exit-on-error"], file);

  // 3. As tabelas de negócio têm as mesmas linhas que a origem (a cópia é recente). Com uma cópia de produção
  //    restaurada no computador (RESTORE_CHECK_OFFLINE=1) não há origem para comparar: mostra as contagens.
  const offline = process.env.RESTORE_CHECK_OFFLINE === "1";
  for (const table of TABLES) {
    const after = await sql(target, `select count(*) from "${table}"`);
    if (offline) {
      console.log(`${table}: ${after} linhas`);
      continue;
    }
    const before = await sql(source, `select count(*) from "${table}"`);
    if (before !== after) problems.push(`${table}: ${before} linhas na origem, ${after} na cópia restaurada`);
  }

  // 4. Cada PDF restaurado ainda dá o SHA-256 e o tamanho registados na emissão.
  const pdfs = Number(await sql(target, `select count(*) from document_pdf`));
  const broken = Number(
    await sql(target, `select count(*) from document_pdf where sha256 <> encode(sha256(content), 'hex') or size_bytes <> octet_length(content)`),
  );
  if (broken) problems.push(`${broken} PDF(s) restaurados não batem com o SHA-256 ou o tamanho`);

  // 5. As protecções voltaram com a cópia: o original continua a não se poder alterar.
  const guarded = await sql(target, `select count(*) from pg_trigger where tgname in ('document_pdf_guard', 'document_pdf_no_truncate', 'document_guard')`);
  if (Number(guarded) < 3) problems.push("os triggers de imutabilidade não vieram com a cópia");

  const issuedWithoutPdf = await sql(
    target,
    `select count(*) from document d where d.status <> 'draft' and d.type <> 'receipt' and not exists (select 1 from document_pdf p where p.tenant_id = d.tenant_id and p.document_id = d.id)`,
  );
  console.log(`Cópia: ${file}`);
  console.log(`PDFs conferidos: ${pdfs}. Emitidos ainda sem PDF arquivado (anteriores ao arquivo): ${issuedWithoutPdf}.`);
} finally {
  await sql("postgres", `drop database if exists "${target}"`);
}

if (problems.length) {
  console.error(`Recuperação FALHOU:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("Recuperação confirmada: a cópia restaura por inteiro e todos os PDFs batem com o SHA-256.");
