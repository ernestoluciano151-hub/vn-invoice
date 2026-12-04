import { test } from "node:test";
import assert from "node:assert/strict";
import { httpsUrl, renderTransactionalEmail, type TransactionalEmailData } from "../../src/modules/communications/email/transactional.ts";
import { documentEmailData } from "../../src/modules/documents/email.ts";

// Dados de teste (emitente de teste indicado pelo responsável; cliente e contas fictícios).
const issuer = { name: "VERSÃO DE NEGÓCIOS LDA", taxId: "5002174308", bankAccounts: [{ label: "IBAN", value: "AO06 0000 0000 0000 0000 0000 0" }] };

function base(kind: TransactionalEmailData["kind"]): TransactionalEmailData {
  return {
    kind,
    issuer,
    customerName: "Cliente de Teste, Lda",
    document: { label: kind === "receipt" ? "Recibo" : "Factura", number: kind === "receipt" ? "RG 2026/3" : "FT 2026/28", issueDate: "20/11/2026", dueDate: "05/12/2026", dueLabel: "Vencimento", total: "300.000,00 Kz" },
    reminder: kind === "reminder" ? { openAmount: "120.000,00 Kz", overdue: false } : undefined,
    logoUrl: "https://vninvoice.co.ao/brand/vn-invoice-icon.png",
  };
}

const stripTags = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ");

test("factura: assunto, pré-visualização, resumo e versão em texto", () => {
  const email = renderTransactionalEmail(base("invoice"));
  assert.equal(email.subject, "Factura FT 2026/28 de VERSÃO DE NEGÓCIOS LDA");
  assert.ok(email.html.startsWith("<!DOCTYPE html>"));
  assert.match(email.html, /<div style="display:none;[^"]*">Factura FT 2026\/28 no valor de 300\.000,00 Kz, vencimento 05\/12\/2026\. O PDF segue em anexo\./);
  for (const part of ["Exmo.(s) Sr.(s) Cliente de Teste, Lda,", "Valor total", "300.000,00 Kz", "Data de emissão", "Vencimento", "05/12/2026", "PDF em anexo", "Dados bancários", "NIF"]) {
    assert.ok(stripTags(email.html).includes(part), `falta «${part}» no HTML`);
  }
  assert.match(email.text, /^Exmo\.\(s\) Sr\.\(s\) Cliente de Teste, Lda,\n\nSegue em anexo o documento Factura FT 2026\/28, de VERSÃO DE NEGÓCIOS LDA, no valor de 300\.000,00 Kz\./);
  assert.match(email.text, /Valor total: 300\.000,00 Kz/);
  assert.match(email.text, /IBAN: AO06 0000/);
  assert.ok(!/<[a-z]/i.test(email.text), "o texto simples não leva HTML");
});

test("recibo: valor recebido, sem vencimento", () => {
  const email = renderTransactionalEmail(base("receipt"));
  assert.equal(email.subject, "Recibo RG 2026/3 de VERSÃO DE NEGÓCIOS LDA");
  const visible = stripTags(email.html);
  assert.ok(visible.includes("Valor recebido"));
  assert.ok(visible.includes("Pagamento recebido"));
  assert.ok(visible.includes("Data do recibo"));
  assert.ok(!visible.includes("Vencimento"));
  assert.match(email.text, /Obrigado pelo pagamento\. Segue em anexo o recibo RG 2026\/3/);
});

test("lembrete (só o modelo): por pagar e em atraso", () => {
  const upcoming = renderTransactionalEmail(base("reminder"));
  assert.equal(upcoming.subject, "Lembrete: Factura FT 2026/28 de VERSÃO DE NEGÓCIOS LDA");
  assert.match(upcoming.text, /vence a 05\/12\/2026 e tem 120\.000,00 Kz por pagar\./);
  assert.ok(stripTags(upcoming.html).includes("Valor em aberto"));
  assert.ok(stripTags(upcoming.html).includes("Por pagar"));

  const overdue = renderTransactionalEmail({ ...base("reminder"), reminder: { openAmount: "120.000,00 Kz", overdue: true } });
  assert.equal(overdue.subject, "Pagamento em atraso: Factura FT 2026/28 de VERSÃO DE NEGÓCIOS LDA");
  assert.match(overdue.text, /venceu a 05\/12\/2026/);
  assert.ok(stripTags(overdue.html).includes("Em atraso"));
});

test("só tabelas, sem botão de descarga nem link para portal (o PDF vai em anexo)", () => {
  for (const kind of ["invoice", "receipt", "reminder"] as const) {
    const { html } = renderTransactionalEmail(base(kind));
    assert.ok(!/<a\s/i.test(html), `${kind}: não leva links`);
    assert.ok(!/display:\s*(flex|grid)/i.test(html), `${kind}: sem flex nem grid`);
    assert.ok(!/<(section|article|header|footer|main|nav)\b/i.test(html), `${kind}: sem elementos de página`);
    assert.equal((html.match(/<div\b/g) ?? []).length, 1, `${kind}: só o bloco escondido da pré-visualização é div`);
    assert.ok(/role="presentation"/.test(html));
    assert.ok(!/javascript:|data:/i.test(html));
  }
});

test("tudo o que vem de fora é escapado; o assunto fica numa linha", () => {
  const email = renderTransactionalEmail({
    ...base("invoice"),
    issuer: { ...issuer, name: 'Empresa <b>"X"</b>\r\nBcc: alvo@exemplo.ao' },
    customerName: "<script>alert(1)</script>",
    message: "Bom dia,\n<img src=x onerror=alert(1)> & obrigado",
  });
  assert.ok(!email.subject.includes("\n") && !email.subject.includes("\r"));
  assert.ok(!email.html.includes("<script>"));
  assert.ok(!email.html.includes("<img src=x"));
  assert.ok(!email.html.includes("<b>"));
  assert.ok(email.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(email.html.includes("Bom dia,<br>&lt;img src=x onerror=alert(1)&gt; &amp; obrigado"));
  assert.ok(email.html.includes("Empresa &lt;b&gt;&quot;X&quot;&lt;/b&gt; Bcc: alvo@exemplo.ao"));
});

test("logótipo só por https; o botão (pronto para o link assinado) leva VML para o Outlook e só aceita https", () => {
  assert.ok(renderTransactionalEmail(base("invoice")).html.includes('<img src="https://vninvoice.co.ao/brand/vn-invoice-icon.png"'));
  assert.ok(!renderTransactionalEmail({ ...base("invoice"), logoUrl: "http://localhost:3000/brand/vn-invoice-icon.png" }).html.includes("<img"));
  assert.equal(httpsUrl("javascript:alert(1)"), null);
  assert.equal(httpsUrl("não é url"), null);

  const withAction = renderTransactionalEmail({ ...base("invoice"), action: { label: "Ver documento", url: "https://exemplo.ao/d?x=1&y=2" } });
  assert.match(withAction.html, /<!--\[if mso\]><v:roundrect [^>]*href="https:\/\/exemplo\.ao\/d\?x=1&amp;y=2"/);
  assert.match(withAction.html, /<!--\[if !mso\]><!-- --><a href="https:\/\/exemplo\.ao\/d\?x=1&amp;y=2"/);
  assert.match(withAction.text, /Ver documento: https:\/\/exemplo\.ao\/d\?x=1&y=2/);
  assert.throws(() => renderTransactionalEmail({ ...base("invoice"), action: { label: "x", url: "http://exemplo.ao" } }), /https/);
});

test("do documento guardado: valores no formato único, datas DD/MM/AAAA e dados da emissão, nada fixo", () => {
  const doc = {
    id: "d1",
    type: "invoice",
    status: "issued",
    number: "FT 2026/28",
    company: { name: "Empresa de Teste, Lda", taxId: "5000000001", address: "", municipality: "", province: "", country: "AO", phone: "", email: "", bankAccounts: [{ kind: "iban", value: "AO06 1111" }, { kind: "other", label: "Banco X", value: "123" }] },
    draft: { issueDate: "2026-11-20", dueDate: "2026-12-05", customer: { name: "Cliente de Teste" } },
    totals: { total: "300000.00" },
  } as never;
  const data = documentEmailData(doc, { siteUrl: "https://vninvoice.co.ao", message: "Olá" });
  assert.equal(data.kind, "invoice");
  assert.equal(data.document.total, "300.000,00 Kz");
  assert.equal(data.document.issueDate, "20/11/2026");
  assert.equal(data.document.dueDate, "05/12/2026");
  assert.equal(data.document.dueLabel, "Vencimento");
  assert.deepEqual(data.issuer.bankAccounts, [{ label: "IBAN", value: "AO06 1111" }, { label: "Banco X", value: "123" }]);
  assert.equal(data.logoUrl, "https://vninvoice.co.ao/brand/vn-invoice-icon.png");
  const html = renderTransactionalEmail(data).html;
  assert.ok(!html.includes("5002174308") && !/vers[ãa]o de neg[óo]cios/i.test(html), "nenhum dado de outra empresa");

  const receipt = documentEmailData({ ...(doc as object), type: "receipt", number: "RG 2026/3" } as never, { siteUrl: "https://vninvoice.co.ao" });
  assert.equal(receipt.kind, "receipt");
  assert.equal(receipt.document.dueDate, undefined);
  const credit = documentEmailData({ ...(doc as object), type: "credit_note", number: "NC 2026/1" } as never, { siteUrl: "https://vninvoice.co.ao" });
  assert.equal(credit.document.dueDate, undefined);
  assert.throws(() => documentEmailData({ ...(doc as object), number: null } as never, { siteUrl: "https://vninvoice.co.ao" }), /emitidos/);
});
