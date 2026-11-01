# CLAUDE.md — VN INVOICE

@AGENTS.md

## Regra n.º 1 (obrigatória, não opcional)

No início de **cada** sessão, antes de qualquer alteração:

1. Ler este ficheiro.
2. Ler **[`INSTRUCOES_OBRIGATORIAS.md`](INSTRUCOES_OBRIGATORIAS.md)** — documento central e vinculativo.
3. Ler a documentação dos módulos a alterar (`docs/`, `docs/agt/`, `docs/compliance/`).
4. Consultar a documentação oficial relevante (AGT, legislação) quando houver impacto fiscal.
5. Verificar o estado actual do repositório e das funcionalidades.
6. Apresentar a análise da tarefa (fases A–E de `INSTRUCOES_OBRIGATORIAS.md` §5) antes de alterações relevantes.

Se `INSTRUCOES_OBRIGATORIAS.md` não existir: parar e recriá-lo antes de implementar.

## Fiscal Engine (obrigatório)

Facturação, recibos/pagamentos, notas de crédito, cadastro de artigos, relatórios, SAF-T e integração AGT **consomem** o Fiscal Engine (`src/modules/fiscal-engine/` — núcleo M1 implementado e equivalente ao cálculo actual; ver `docs/fiscal-engine/`). Nenhum destes módulos calcula impostos, retenções ou totais fiscais por conta própria, nem guarda taxas/códigos fiscais no código. Até à migração M2 (autorizada pelo responsável), a UI continua a usar `src/modules/invoicing/domain/calculate.ts`; qualquer alteração a um dos dois cálculos tem de manter `tests/fiscal-engine/equivalence.test.ts` a passar. Só regras `active` são aplicadas; as taxas de IVA confirmadas estão no catálogo como `confirmed` (inactivas) até revisão profissional.

## Nunca

- Inventar endpoints, códigos, taxas, isenções, prazos ou regras fiscais.
- Copiar conteúdo fiscal português do protótipo (`design-reference/`).
- Afirmar certificação, homologação, "Validado pela AGT" ou pagamento confirmado sem prova real.
- Colocar segredos ou chaves privadas no código, no frontend, em logs ou em imagens Docker.
- Apagar ou editar documentos emitidos, submissões ou auditoria.
- Usar credenciais ou ambiente de produção da AGT em testes.

## Projecto

- Next.js 16 (App Router) · React 19 · TypeScript estrito · Tailwind CSS 4 · PostgreSQL + Prisma (Fase 3) · Docker Compose (Contabo VPS).
- Design system Liquid Glass: tokens em `src/app/globals.css`; referência em `design-reference/` (só visual).
- Domínio de facturação: `src/modules/invoicing/` (cálculos em `decimal.js`, nunca `number`).
- Integração AGT: `src/modules/agt/` (só servidor). Análise em `docs/agt/`.
- Registo de conformidade: `docs/compliance/REGISTO_DE_CONFORMIDADE.md`.

## Comandos

```bash
npm run dev          # desenvolvimento
npm run lint
npm run typecheck
npm test             # testes de domínio e AGT (node:test)
```

## Idioma

Português (variante angolana/europeia): "factura", "facturação", "actualizar". Código e identificadores em inglês.
