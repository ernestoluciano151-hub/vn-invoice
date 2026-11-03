// Depois dos e2e: o servidor dos testes (pasta .next-e2e) reescreve o next-env.d.ts, que é gerado e não
// vai para o Git. Volta a apontar para a pasta normal, para o typecheck não depender da .next-e2e.
import { readFileSync, writeFileSync } from "node:fs";

export default async function globalTeardown() {
  const file = "next-env.d.ts";
  try {
    const content = readFileSync(file, "utf8");
    if (content.includes("./.next-e2e/")) writeFileSync(file, content.replaceAll("./.next-e2e/", "./.next/"));
  } catch {
    // Sem o ficheiro, o próximo `next dev` cria-o.
  }
}
