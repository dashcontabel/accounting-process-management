import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Call } from "./access";
import { BoardError } from "./gateway";

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
const stored = /^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/;
const login = z.object({ email: z.email().max(254), password: z.string().min(1).max(128) });
const account = z.object({ id: z.string().min(1), email: z.email(), actor: z.string().startsWith("password:"), passwordHash: z.string().regex(stored) });

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return "scrypt$" + salt.toString("hex") + "$" + key.toString("hex");
}

export async function passwordLogin(input: unknown, call: Call) {
  const credentials = login.safeParse(input);
  if (!credentials.success) return null;
  let raw: unknown;
  try {
    raw = await call("usuarios.passwordLookup", { email: credentials.data.email.toLowerCase() });
  } catch (error) {
    if (error instanceof BoardError && error.message === "Ação inválida.") throw new Error("BoardDeployment");
    if (error instanceof BoardError && error.message.startsWith("Coluna passwordHash ausente")) throw new Error("BoardUsers");
    throw new Error("BoardIntegration");
  }
  const user = account.safeParse(raw);
  const match = user.success ? stored.exec(user.data.passwordHash) : null;
  const key = await derive(credentials.data.password, match ? Buffer.from(match[1], "hex") : Buffer.alloc(16));
  if (!user.success || !match || !timingSafeEqual(key, Buffer.from(match[2], "hex"))) return null;
  return { id: user.data.actor, email: user.data.email };
}
