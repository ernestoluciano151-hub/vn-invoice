import { test } from "node:test";
import assert from "node:assert/strict";
import { aoaToForeign, isValidRate, rateAgeDays } from "../../src/modules/exchange-rates/domain/convert.ts";
import { bnaReferenceRateUrl, parseBnaReferenceRate } from "../../src/modules/exchange-rates/bna/parse.ts";
import { BnaRateClient, CACHE_TTL_MS } from "../../src/modules/exchange-rates/bna/client.ts";

// Formato observado em www.bna.ao (01/11/2026).
const sample = (taxa: unknown = 913, extra: Record<string, unknown> = {}) => ({
  genericResponse: [{ taxa, descricaoTipoCambio: "Taxa de referencia - VENDA", tipoCambio: "B", data: "2026-10-30", designacaoMoeda: "DÓLAR AMERICANO", codigoMoeda: "USD", ...extra }],
  success: true,
});
const T = "2026-11-01T10:00:00.000Z";

test("equivalência: kwanzas ÷ taxa, meio-para-cima a 2 casas", () => {
  assert.equal(aoaToForeign("913000", "913"), "1000.00");
  assert.equal(aoaToForeign("100000", "1046.008"), "95.60");
  assert.equal(aoaToForeign("1", "913"), "0.00");
  assert.equal(aoaToForeign("456.5", "913"), "0.50");
  assert.throws(() => aoaToForeign("100", "0"));
});

test("taxa: só decimais positivos", () => {
  assert.ok(isValidRate("913") && isValidRate("1046.008"));
  for (const bad of ["0", "-1", "abc", "1,5", "", "1.1234567"]) assert.equal(isValidRate(bad), false, bad);
});

test("idade da taxa face à data do documento (fim-de-semana)", () => {
  assert.equal(rateAgeDays({ rateDate: "2026-10-30" }, "2026-11-01"), 2);
});

test("BNA: URL da taxa de VENDA (tipocambio=b)", () => {
  assert.equal(bnaReferenceRateUrl("EUR"), "https://www.bna.ao/service/rest/taxas/get/taxa/referencia?moeda=eur&tipocambio=b");
});

test("BNA: leitura estrita da resposta", () => {
  const ok = parseBnaReferenceRate(sample(), "USD", T);
  assert.deepEqual(ok, { ok: true, rate: { currency: "USD", rate: "913", rateDate: "2026-10-30", kind: "sell", source: "BNA", fetchedAt: T } });
  const eur = parseBnaReferenceRate(sample(1046.008, { codigoMoeda: "EUR" }), "EUR", T);
  assert.ok(eur.ok && eur.rate.rate === "1046.008");
  assert.equal(parseBnaReferenceRate(sample(913, { tipoCambio: "G" }), "USD", T).ok, false); // compra ≠ venda
  assert.equal(parseBnaReferenceRate(sample(913, { codigoMoeda: "EUR" }), "USD", T).ok, false);
  assert.equal(parseBnaReferenceRate(sample(0), "USD", T).ok, false);
  assert.equal(parseBnaReferenceRate(sample("913"), "USD", T).ok, false);
  assert.equal(parseBnaReferenceRate({ success: false }, "USD", T).ok, false);
  assert.equal(parseBnaReferenceRate(null, "USD", T).ok, false);
});

test("cliente BNA: cache de 1 h, nova consulta depois, última taxa se o BNA falhar", async () => {
  let now = Date.parse(T);
  let calls = 0;
  let fail = false;
  const fetchImpl = async () => {
    calls += 1;
    if (fail) throw new Error("rede");
    return new Response(JSON.stringify(sample()), { status: 200 });
  };
  const c = new BnaRateClient(fetchImpl, () => now);
  const a = await c.get("USD");
  assert.ok(a.ok && !a.stale && a.rate.rate === "913");
  await c.get("USD");
  assert.equal(calls, 1);
  now += CACHE_TTL_MS + 1;
  fail = true;
  const b = await c.get("USD");
  assert.equal(calls, 2);
  assert.ok(b.ok && b.stale);
  const fresh = new BnaRateClient(async () => { throw new Error("rede"); }, () => now);
  const none = await fresh.get("EUR");
  assert.equal(none.ok, false);
});
