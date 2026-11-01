import { test } from "node:test";
import assert from "node:assert/strict";
import { extractViewState, nifSearchBody, parseNifSearchResponse, NIF_AJAX_URL, NIF_PAGE_URL } from "../../src/modules/taxpayer-lookup/agt-portal/parse.ts";
import { AgtPortalNifClient, CACHE_FOUND_MS, CACHE_NOT_FOUND_MS, RATE_LIMIT_MAX } from "../../src/modules/taxpayer-lookup/agt-portal/client.ts";
import type { PortalRequest, PortalResponse } from "../../src/modules/taxpayer-lookup/agt-portal/https-transport.ts";
import { isActiveTaxpayer, isLookupableTaxId, matchVatRegime } from "../../src/modules/taxpayer-lookup/domain/suggest.ts";

// Estrutura observada no Portal do Contribuinte (01/11/2026), com dados fictícios.
const PAGE = `<form id="j_id_2x" name="j_id_2x" method="post" action="/consultar-headNifId-do-contribuinte">
<input id="j_id_2x:txtNIFNumber" name="j_id_2x:txtNIFNumber" type="text" value="" class="form-control" />
<input type="hidden" name="j_id_2x_SUBMIT" value="1" />
<input type="hidden" name="javax.faces.ViewState" id="j_id__v_0:javax.faces.ViewState:1" value="VS+abc/123=" autocomplete="off" /></form>`;

const row = (title: string, value: string, extra = "") =>
  `<div class="form-group"><label class="col-sm-6 control-label bold text-left padding-left-67"> ${title} </label><div class="col-sm-6"><label ${extra}class="control-label">${value}</label></div></div>`;

function found(nif: string, name: string, opts: { status?: string; regime?: string } = {}) {
  const panel = `<div id="showpanelNIF"><h3>Resultado da Consulta</h3>${row("NIF:", nif, 'id="taxPayerNidId" ')}${row("Nome:", name)}${row("Tipo:", "COLECTIVO - Empresa")}${row("Estado:", opts.status ?? "Activo")}${row("Inadimplente:", "N&atilde;o")}<!-- <h:outputLabel> NIF do Representante Fiscal: </h:outputLabel> -->${row("Regime de IVA:", opts.regime ?? "Sem actividade em IVA (Não factura IVA)")}${row("<!--Indicador de Não Residente:-->", "Residente Fiscal")}</div>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<partial-response id="j_id__v_0"><changes><update id="j_id_2x:j_id_36"><![CDATA[<script>PrimeFaces.cw('Growl','w',{msgs:[]});</script>]]></update><update id="showpanelNIF"><![CDATA[${panel}]]></update></changes></partial-response>`;
}

const NOT_FOUND = `<?xml version="1.0" encoding="UTF-8"?>\n<partial-response id="j_id__v_0"><changes><update id="j_id_2x:j_id_36"><![CDATA[<script>PrimeFaces.cw('Growl','w',{msgs:[{summary:"",detail:"NIF não encontrado",severity:'warn'}]});</script>]]></update><update id="showpanelNIF"><![CDATA[<div id="showpanelNIF"></div>]]></update></changes></partial-response>`;

const T = "2026-11-01T10:00:00.000Z";

test("portal: ViewState lido do formulário", () => {
  assert.equal(extractViewState(PAGE), "VS+abc/123=");
  assert.equal(extractViewState("<form></form>"), null);
});

test("portal: corpo do POST igual ao do botão Pesquisar", () => {
  const p = new URLSearchParams(nifSearchBody("5000000000", "VS+abc/123="));
  assert.equal(p.get("javax.faces.partial.ajax"), "true");
  assert.equal(p.get("javax.faces.source"), "j_id_2x:j_id_34");
  assert.equal(p.get("javax.faces.partial.render"), "showpanelNIF");
  assert.equal(p.get("j_id_2x:txtNIFNumber"), "5000000000");
  assert.equal(p.get("javax.faces.ViewState"), "VS+abc/123=");
});

test("portal: leitura do resultado, com entidades e comentários", () => {
  const r = parseNifSearchResponse(found("5000000000", "EMPRESA EXEMPLO &amp; FILHOS, LDA"), "5000000000", T);
  assert.deepEqual(r, {
    ok: true,
    taxpayer: {
      taxId: "5000000000",
      name: "EMPRESA EXEMPLO & FILHOS, LDA",
      kind: "COLECTIVO - Empresa",
      status: "Activo",
      defaulting: "Não",
      vatRegime: "Sem actividade em IVA (Não factura IVA)",
      residence: "Residente Fiscal",
      source: "portal-contribuinte",
      fetchedAt: T,
    },
  });
});

test("portal: NIF inexistente, outro NIF ou formato estranho", () => {
  assert.deepEqual(parseNifSearchResponse(NOT_FOUND, "0000000001", T), { ok: false, code: "not_found", reason: "NIF não encontrado no Portal do Contribuinte." });
  const other = parseNifSearchResponse(found("5000000001", "OUTRA"), "5000000000", T);
  assert.ok(!other.ok && other.code === "unexpected");
  assert.equal(parseNifSearchResponse("<html>erro</html>", "5000000000", T).ok, false);
  const noName = parseNifSearchResponse(found("5000000000", ""), "5000000000", T);
  assert.ok(!noName.ok && noName.code === "unexpected");
});

test("regime: só há sugestão quando o texto é o nome exacto de um regime", () => {
  assert.equal(matchVatRegime("Regime Geral"), "general");
  assert.equal(matchVatRegime("  regime  simplificado "), "simplified");
  assert.equal(matchVatRegime("Regime de Exclusao"), "exclusion");
  assert.equal(matchVatRegime("Sem actividade em IVA (Não factura IVA)"), null);
  assert.equal(matchVatRegime(""), null);
});

test("NIF: consulta só com texto válido e nunca o do consumidor final", () => {
  assert.ok(isLookupableTaxId(" 5000000000 ") && isLookupableTaxId("005123456la042"));
  for (const bad of ["", "999999999", "500 000", "<script>", "x".repeat(51)]) assert.equal(isLookupableTaxId(bad), false, bad);
  assert.ok(isActiveTaxpayer("Activo") && !isActiveTaxpayer("Suspenso"));
});

/** Portal simulado: regista pedidos e responde conforme o NIF. */
function fakePortal(answer: (nif: string) => string | Error = (nif) => found(nif, "EMPRESA EXEMPLO, LDA")) {
  const calls: PortalRequest[] = [];
  const transport = async (req: PortalRequest): Promise<PortalResponse> => {
    calls.push(req);
    if (req.method === "GET") return { status: 200, setCookies: ["JSESSIONID=abc; Path=/; Secure; HttpOnly", "oam.Flash.RENDERMAP.TOKEN=xyz; Path=/"], body: PAGE };
    const nif = new URLSearchParams(req.body).get("j_id_2x:txtNIFNumber") ?? "";
    const a = answer(nif);
    if (a instanceof Error) throw a;
    return { status: 200, setCookies: [], body: a };
  };
  return { calls, transport };
}

test("cliente: GET da página, POST com sessão e ViewState, resultado em cache", async () => {
  let now = Date.parse(T);
  const portal = fakePortal();
  const client = new AgtPortalNifClient(portal.transport, () => now);

  const r = await client.lookup(" 5000000000 ");
  assert.ok(r.ok && !r.cached && r.taxpayer.name === "EMPRESA EXEMPLO, LDA");
  assert.equal(portal.calls.length, 2);
  assert.equal(portal.calls[0].url, NIF_PAGE_URL);
  assert.equal(portal.calls[1].url, NIF_AJAX_URL);
  assert.equal(portal.calls[1].headers.Cookie, "JSESSIONID=abc; oam.Flash.RENDERMAP.TOKEN=xyz");
  assert.equal(portal.calls[1].headers["Faces-Request"], "partial/ajax");
  assert.match(portal.calls[1].headers.Accept, /\*\/\*/); // sem */* o portal responde vazio

  const again = await client.lookup("5000000000");
  assert.ok(again.ok && again.cached);
  assert.equal(portal.calls.length, 2);

  now += CACHE_FOUND_MS;
  await client.lookup("5000000000");
  assert.equal(portal.calls.length, 4);
});

test("cliente: NIF não encontrado fica em cache por menos tempo", async () => {
  let now = Date.parse(T);
  const portal = fakePortal(() => NOT_FOUND);
  const client = new AgtPortalNifClient(portal.transport, () => now);
  const r = await client.lookup("0000000001");
  assert.deepEqual(r, { ok: false, code: "not_found", reason: "NIF não encontrado no Portal do Contribuinte." });
  await client.lookup("0000000001");
  assert.equal(portal.calls.length, 2);
  now += CACHE_NOT_FOUND_MS;
  await client.lookup("0000000001");
  assert.equal(portal.calls.length, 4);
});

test("cliente: NIF inválido não chega ao portal", async () => {
  const portal = fakePortal();
  const client = new AgtPortalNifClient(portal.transport);
  for (const bad of ["", "999999999", "a b"]) {
    const r = await client.lookup(bad);
    assert.ok(!r.ok && r.code === "invalid");
  }
  assert.equal(portal.calls.length, 0);
});

test("cliente: falhas do portal não ficam em cache e nunca inventam dados", async () => {
  let fail = true;
  const portal = fakePortal((nif) => (fail ? Object.assign(new Error("t"), { name: "TimeoutError" }) : found(nif, "EMPRESA EXEMPLO, LDA")));
  const client = new AgtPortalNifClient(portal.transport);
  const r = await client.lookup("5000000000");
  assert.deepEqual(r, { ok: false, code: "unavailable", reason: "O Portal do Contribuinte não respondeu a tempo." });
  fail = false;
  assert.ok((await client.lookup("5000000000")).ok);

  const changed = new AgtPortalNifClient(async () => ({ status: 200, setCookies: [], body: "<html>nova página</html>" }));
  const c = await changed.lookup("5000000000");
  assert.ok(!c.ok && c.code === "unavailable");

  const down = new AgtPortalNifClient(async () => ({ status: 502, setCookies: [], body: "" }));
  const d = await down.lookup("5000000000");
  assert.ok(!d.ok && d.code === "unavailable");
});

test("cliente: pedidos iguais em simultâneo fazem uma só consulta", async () => {
  const portal = fakePortal();
  const client = new AgtPortalNifClient(portal.transport);
  const [a, b] = await Promise.all([client.lookup("5000000000"), client.lookup("5000000000")]);
  assert.ok(a.ok && b.ok);
  assert.equal(portal.calls.length, 2);
});

test("cliente: limite de consultas novas por minuto", async () => {
  let now = Date.parse(T);
  const portal = fakePortal();
  const client = new AgtPortalNifClient(portal.transport, () => now);
  for (let i = 0; i < RATE_LIMIT_MAX; i++) assert.ok((await client.lookup(`50000000${String(i).padStart(2, "0")}`)).ok);
  const busy = await client.lookup("5099999999");
  assert.ok(!busy.ok && busy.code === "busy");
  assert.ok((await client.lookup("5000000000")).ok); // em cache: não conta
  now += 60_000;
  assert.ok((await client.lookup("5099999999")).ok);
});
