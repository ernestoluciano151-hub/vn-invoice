/**
 * Pedidos HTTPS ao Portal do Contribuinte (só servidor).
 * Verificação TLS sempre ligada: raízes do sistema + o intermédio que o portal
 * não envia (ver certificate.ts).
 */
import https from "node:https";
import tls from "node:tls";
import { DIGICERT_GLOBAL_G2_TLS_RSA_SHA256_2020_CA1 } from "./certificate.ts";

export type PortalRequest = { method: "GET" | "POST"; url: string; headers: Record<string, string>; body?: string };
export type PortalResponse = { status: number; setCookies: string[]; body: string };
export type PortalTransport = (req: PortalRequest) => Promise<PortalResponse>;

const TIMEOUT_MS = 8000;
const MAX_BODY_BYTES = 512 * 1024;
const CA = [...tls.rootCertificates, DIGICERT_GLOBAL_G2_TLS_RSA_SHA256_2020_CA1];

export const httpsTransport: PortalTransport = (req) =>
  new Promise((resolve, reject) => {
    const r = https.request(req.url, { method: req.method, headers: req.headers, ca: CA, timeout: TIMEOUT_MS }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY_BYTES) r.destroy(new Error("Resposta demasiado grande."));
        else chunks.push(c);
      });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, setCookies: res.headers["set-cookie"] ?? [], body: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    r.on("timeout", () => r.destroy(Object.assign(new Error("Tempo esgotado."), { name: "TimeoutError" })));
    r.on("error", reject);
    if (req.body) r.write(req.body);
    r.end();
  });
