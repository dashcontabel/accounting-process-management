import type { Action, Board, Role } from "@/lib/model";
export type Snapshot = { board: Board; perfil: Role; email: string; revision: string };
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(action: Action, data: object = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ action, ...data }),
    });
  } catch {
    throw new ApiError(
      503,
      "Conexão interrompida. Confira o board antes de repetir a operação.",
    );
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new ApiError(
      502,
      "O servidor não confirmou a operação. Atualize o board para conferir.",
    );
  }
  if (!response.ok || result.ok !== true)
    throw new ApiError(response.status, result.error || "Falha na operação.");
  return result.data as T;
}
export type Run = <T = unknown>(action: Action, payload?: object) => Promise<T>;
export type Save = (action: Action, payload: object) => Promise<boolean>;
export function message(e: unknown) {
  return e instanceof Error ? e.message : "Falha ao processar a solicitação.";
}
