// QR Code dos documentos impressos (página oficial «Especificações do QR Code», AGT v2, relida a 14/12/2026). npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import QRCode from "qrcode";
import { AGT_QR_LOGO_PATH, AGT_QR_SPEC, AgtQrError, agtQrDataUrl, agtQrPng } from "../../src/modules/agt/mapping/qr-code.ts";

const NIF = "5000000000";
const NO = "FT FT6325S2C/10006"; // exemplo oficial de documentNo

function pngSize(png: Buffer): { width: number; height: number } {
  assert.ok(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "é um PNG");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

test("conteúdo: o endereço do quiosque com o NIF e o documentNo, espaços em %20", async () => {
  const qr = await agtQrPng(` ${NIF} `, NO);
  assert.equal(qr.url, `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=${NIF}&document=FT%20FT6325S2C/10006`);
});

test("PNG 350×350, correcção M, um só segmento em modo Byte (UTF-8)", async () => {
  const qr = await agtQrPng(NIF, NO);
  assert.deepEqual(pngSize(qr.png), { width: AGT_QR_SPEC.sizePx, height: AGT_QR_SPEC.sizePx });
  const model = QRCode.create([{ data: Buffer.from(qr.url, "utf8"), mode: "byte" }], { errorCorrectionLevel: "M" });
  assert.equal(model.errorCorrectionLevel.bit, QRCode.create("x", { errorCorrectionLevel: "M" }).errorCorrectionLevel.bit);
  assert.equal(model.segments.length, 1);
  assert.equal(model.segments[0].mode.id, "Byte");
  assert.equal(model.version, qr.version);
});

test("versão (I-32): a 4 documentada não leva o endereço; usa-se a mínima onde cabe", async () => {
  const qr = await agtQrPng(NIF, NO);
  assert.ok(qr.version > AGT_QR_SPEC.documentedVersion, `versão ${qr.version}`);
  assert.throws(() => QRCode.create([{ data: Buffer.from(qr.url, "utf8"), mode: "byte" }], { errorCorrectionLevel: "M", version: AGT_QR_SPEC.documentedVersion }));
  assert.throws(() => QRCode.create([{ data: Buffer.from(qr.url, "utf8"), mode: "byte" }], { errorCorrectionLevel: "M", version: qr.version - 1 }));
});

test("o mesmo documento dá sempre o mesmo QR (o papel e o PDF batem)", async () => {
  assert.equal(await agtQrDataUrl(NIF, NO), await agtQrDataUrl(NIF, NO));
  assert.notEqual(await agtQrDataUrl(NIF, NO), await agtQrDataUrl(NIF, "FT FT6325S2C/10007"));
});

test("sem NIF válido ou sem número da AGT, não há QR", async () => {
  await assert.rejects(agtQrPng("", NO), AgtQrError);
  await assert.rejects(agtQrPng("500 000", NO), AgtQrError);
  await assert.rejects(agtQrPng(NIF, "  "), AgtQrError);
});

test("logótipo da AGT abaixo de 20% da imagem, lido pelo lado ou pela área", () => {
  assert.ok(AGT_QR_SPEC.logoSideFraction < 0.2);
  assert.ok(AGT_QR_SPEC.logoSideFraction ** 2 < 0.2);
});

test("o logótipo oficial está no repositório e é um PNG", () => {
  const path = join(process.cwd(), ...AGT_QR_LOGO_PATH);
  assert.ok(existsSync(path), `falta ${AGT_QR_LOGO_PATH.join("/")}`);
  const { width, height } = pngSize(readFileSync(path));
  assert.ok(width > 0 && height > 0);
});
