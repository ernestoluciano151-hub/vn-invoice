// Página inicial pública (revisão da D-35 a 07/11/2026): nenhum texto afirma certificação, homologação ou
// validação pela AGT (CLAUDE.md, «Nunca»). Lê o código-fonte, porque os componentes são TSX.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const PUBLIC_SOURCES = ["src/components/landing/landing-page.tsx", "src/app/page.tsx", "src/app/opengraph-image.tsx"];

/** Só os textos entre aspas (o que chega ao ecrã ou aos metadados), sem os comentários. */
function strings(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  return [...code.matchAll(/"([^"\\]|\\.)*"|`([^`\\]|\\.)*`|>([^<>{}]+)</g)].map((m) => m[0]);
}

test("o estado perante a AGT diz que ainda não está certificado", () => {
  const landing = read("src/components/landing/landing-page.tsx");
  assert.match(landing, /AGT_STATUS =\s*"O VN INVOICE ainda não está certificado pela Administração Geral Tributária\./);
});

test("nenhum texto público afirma certificação, homologação ou validação pela AGT", () => {
  const claims = /certificad|homologad|validad|aprovad|reconhecid|CERTIFIED/i;
  // As duas únicas frases permitidas negam ou perguntam: o estado real e a pergunta da FAQ que o mostra.
  const allowed = [/ainda não está certificado/, /^"O VN INVOICE já está certificado pela AGT\?"$/];
  for (const path of PUBLIC_SOURCES) {
    for (const text of strings(read(path))) {
      if (!claims.test(text) || allowed.some((a) => a.test(text))) continue;
      assert.fail(`${path}: ${text}`);
    }
  }
});

test("a página inicial e a imagem de partilha só usam o ícone (o logótipo horizontal tem o selo «CERTIFIED AT»)", () => {
  for (const path of PUBLIC_SOURCES) {
    for (const [asset] of read(path).matchAll(/brand\/[\w.-]+/g)) {
      assert.match(asset, /^brand\/vn-invoice-icon(-512)?\.png$/, `${path}: ${asset}`);
    }
  }
});
