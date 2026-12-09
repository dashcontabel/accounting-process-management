import { randomBytes } from "node:crypto";
import { hashPassword } from "../lib/password";

async function main() {
  const password = randomBytes(24).toString("base64url");
  const hash = await hashPassword(password);
  console.log("Senha inicial (guarde em local seguro): " + password);
  console.log("Valor para a coluna passwordHash: " + hash);
}

void main().catch(() => {
  console.error("Falha ao gerar a senha inicial.");
  process.exitCode = 1;
});
