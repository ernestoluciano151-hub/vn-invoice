import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CONSUMER_FINAL_TAX_ID,
  EMPTY_CUSTOMER_FORM,
  customerFromForm,
  formFromCustomer,
  isConsumerFinal,
  validateCustomerForm,
  type CustomerFormValues,
} from "../../src/modules/customers/domain/customer-form.ts";
import { UNIDENTIFIED_DOMESTIC_CUSTOMER } from "../../src/modules/agt/mapping/register-invoice.ts";

const none = new Set<string>();
const valid: CustomerFormValues = { ...EMPTY_CUSTOMER_FORM, name: "Cliente Teste", address: "Rua de exemplo, 1", province: "Luanda" };

test("obrigatórios: nome, endereço e província (Angola)", () => {
  const e = validateCustomerForm(EMPTY_CUSTOMER_FORM, none);
  assert.deepEqual(Object.keys(e).sort(), ["address", "name", "province"]);
  assert.deepEqual(validateCustomerForm(valid, none), {});
});

test("NIF opcional: sem NIF o cliente é consumidor final", () => {
  const c = customerFromForm(valid, "c1", "2026-11-01T10:00:00Z");
  assert.equal(c.taxId, "");
  assert.equal(isConsumerFinal(c), true);
  assert.equal(isConsumerFinal({ ...c, taxId: "5000000000" }), false);
});

test("o NIF genérico do consumidor final não é escrito à mão e coincide com o do módulo AGT", () => {
  assert.equal(CONSUMER_FINAL_TAX_ID, UNIDENTIFIED_DOMESTIC_CUSTOMER);
  assert.ok(validateCustomerForm({ ...valid, taxId: "999999999" }, none).taxId);
});

test("NIF: só letras, números e hífen; não repetido", () => {
  assert.ok(validateCustomerForm({ ...valid, taxId: "500 000" }, none).taxId);
  assert.ok(validateCustomerForm({ ...valid, taxId: "5000000000" }, new Set(["5000000000"])).taxId);
  assert.ok(validateCustomerForm({ ...valid, taxId: "abc123" }, new Set(["ABC123"])).taxId);
  assert.equal(validateCustomerForm({ ...valid, taxId: "5000000000" }, none).taxId, undefined);
});

test("autofacturação: tipo e número do documento obrigatórios", () => {
  const e = validateCustomerForm({ ...valid, kind: "self_billing" }, none);
  assert.ok(e.selfBillingDocType && e.taxId);
  assert.deepEqual(validateCustomerForm({ ...valid, kind: "self_billing", selfBillingDocType: "bi", taxId: "000000000LA000" }, none), {});
  // Ao voltar a "Normal", o tipo de documento não é guardado.
  assert.equal(customerFromForm({ ...valid, selfBillingDocType: "bi" }, "c", "t").selfBillingDocType, undefined);
});

test("IVA cativo: percentagem obrigatória entre 1 e 100", () => {
  assert.ok(validateCustomerForm({ ...valid, vatWithheld: "yes" }, none).vatWithheldPercent);
  assert.ok(validateCustomerForm({ ...valid, vatWithheld: "yes", vatWithheldPercent: "150" }, none).vatWithheldPercent);
  assert.deepEqual(validateCustomerForm({ ...valid, vatWithheld: "yes", vatWithheldPercent: "50" }, none), {});
  const c = customerFromForm({ ...valid, vatWithheld: "no", vatWithheldPercent: "50" }, "c", "t");
  assert.equal(c.vatWithheldFlag, false);
  assert.equal(c.vatWithheldPercent, undefined);
});

test("fora de Angola: cidade obrigatória em vez de província", () => {
  const e = validateCustomerForm({ ...valid, country: "Portugal", province: "" }, none);
  assert.ok(e.municipality);
  assert.equal(e.province, undefined);
  const c = customerFromForm({ ...valid, country: "Portugal", municipality: "Lisboa" }, "c", "t");
  assert.equal(c.province, "");
});

test("limites e formatos: endereço 120, email, telefone", () => {
  assert.ok(validateCustomerForm({ ...valid, address: "x".repeat(121) }, none).address);
  assert.ok(validateCustomerForm({ ...valid, email: "sem-arroba" }, none).email);
  assert.ok(validateCustomerForm({ ...valid, mobile: "abc" }, none).mobile);
  assert.deepEqual(validateCustomerForm({ ...valid, email: "a@b.ao", mobile: "+244 923 000 000" }, none), {});
});

test("preferências: por omissão usa as da empresa; ida e volta preserva os dados", () => {
  assert.deepEqual(customerFromForm(valid, "c", "t").billing, { useAccountDefaults: true });
  const custom: CustomerFormValues = { ...valid, useAccountDefaults: false, copies: "triplicate", paymentTermId: "net30", currency: "USD", notes: "Obs." };
  const c = customerFromForm({ ...custom, taxId: "abc-1" }, "c", "2026-11-01T10:00:00Z");
  assert.equal(c.taxId, "ABC-1");
  assert.equal(c.billing?.currency, "USD");
  assert.deepEqual(formFromCustomer(c), { ...custom, taxId: "ABC-1" });
  const later = customerFromForm(formFromCustomer(c), "c", "2026-11-02T10:00:00Z", c);
  assert.equal(later.createdAt, "2026-11-01T10:00:00Z");
});
