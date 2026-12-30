// E2e da avaria nos pagamentos (docs/infra/plano-alerta-pagamentos.md). Arranca o servidor dos e2e com a EasyPay
// «ligada» a um endereço local onde ninguém responde, com credenciais inventadas: nada sai para a EasyPay.
import { spawnSync } from "node:child_process";

const DEAD = "https://127.0.0.1:59999";
const env = {
  ...process.env,
  E2E_EASYPAY_DOWN: "1",
  PLATFORM_AUTH_URL: `http://admin.localhost:${process.env.E2E_PORT ?? 3200}`,
  EASYPAY_ENVIRONMENT: "test",
  EASYPAY_ALLOW_PRODUCTION: "false",
  EASYPAY_API_URL: DEAD,
  EASYPAY_TOKEN_URL: `${DEAD}/oauth2/token`,
  EASYPAY_TOKEN_RESOURCE: "resource-fake",
  EASYPAY_CLIENT_ID: "client-fake",
  EASYPAY_CLIENT_SECRET: "secret-fake",
  EASYPAY_CLIENT_SECRET_FILE: "",
  EASYPAY_REF_METHOD: "REF_FAKE01",
};
const run = (args) => {
  const { status } = spawnSync(process.execPath, args, { stdio: "inherit", env });
  if (status !== 0) process.exit(status ?? 1);
};
run(["scripts/prepare-e2e-db.mjs"]);
run(["node_modules/@playwright/test/cli.js", "test", "e2e/payment-incident.spec.ts"]);
