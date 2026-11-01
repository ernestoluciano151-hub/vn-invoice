/**
 * Identificador nosso de cada tentativa de pagamento, enviado ao fornecedor como `merchantTransactionId`.
 * Regra da AppyPay [DOC]: até 15 caracteres, só letras e números. É a chave de idempotência.
 */
export const MERCHANT_TRANSACTION_ID_MAX = 15;

const PATTERN = /^[A-Za-z0-9]+$/;
const ALPHABET = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // sem I e O, para não se confundirem com 1 e 0
const PREFIX = "VN";

export function isValidMerchantTransactionId(value: string): boolean {
  return value.length > 0 && value.length <= MERCHANT_TRANSACTION_ID_MAX && PATTERN.test(value);
}

/** Gera `VN` + 13 caracteres aleatórios (crypto). A unicidade final é garantida pela base de dados (UNIQUE). */
export function newMerchantTransactionId(random: (size: number) => Uint8Array = defaultRandom): string {
  const size = MERCHANT_TRANSACTION_ID_MAX - PREFIX.length;
  const bytes = random(size);
  let id = PREFIX;
  for (let i = 0; i < size; i += 1) id += ALPHABET[bytes[i] % ALPHABET.length];
  return id;
}

function defaultRandom(size: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(size));
}
