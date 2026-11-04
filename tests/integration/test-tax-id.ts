// NIF de teste: 10 dígitos a começar por 7, ao acaso (o mesmo formato dos e2e). Não é de ninguém conhecido.
import { randomInt } from "node:crypto";

export const testTaxId = () => `7${randomInt(100_000_000, 1_000_000_000)}`;
