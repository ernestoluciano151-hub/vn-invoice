// Cópia de segurança da base (pg_dump em formato próprio), com o SHA-256 do ficheiro ao lado.
// npm run db:backup  → backups/vn-invoice-AAAAMMDD-HHMMSS.dump e .dump.sha256
// Em desenvolvimento corre dentro do contentor do compose.dev.yaml. Em produção (Fase 8) o mesmo, com
// as credenciais dos segredos do servidor; a cópia sai do servidor cifrada (ver doc. 08).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

const user = process.env.POSTGRES_USER;
const database = process.env.POSTGRES_DB;
if (!user || !database) {
  console.error("Defina POSTGRES_USER e POSTGRES_DB (npm run db:backup lê o .env.local).");
  process.exit(2);
}

const dir = process.env.BACKUP_DIR ?? "backups";
await mkdir(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const file = join(dir, `vn-invoice-${stamp}.dump`);

const dump = spawn(
  "docker",
  ["compose", "--env-file", ".env.local", "-f", "compose.dev.yaml", "exec", "-T", "postgres", "pg_dump", "-U", user, "-d", database, "--format=custom", "--no-owner"],
  { stdio: ["ignore", "pipe", "inherit"] },
);
const exited = new Promise((resolve) => dump.on("close", resolve));
await pipeline(dump.stdout, createWriteStream(file, { mode: 0o600 }));
const code = await exited;
if (code !== 0) {
  console.error(`pg_dump terminou com o código ${code}. A cópia não é válida.`);
  process.exit(1);
}

const sha256 = createHash("sha256").update(await readFile(file)).digest("hex");
await writeFile(`${file}.sha256`, `${sha256}  ${file.split("/").pop()}\n`, { mode: 0o600 });
console.log(`Cópia criada: ${file}\nSHA-256: ${sha256}`);
