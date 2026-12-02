export class BoardError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function postScript(
  url: string,
  secret: string,
  action: string,
  data: object,
  transport: typeof fetch = fetch,
) {
  if (!url || !secret || secret.length < 32)
    throw new BoardError(
      503,
      "Integração com a planilha pendente de configuração.",
    );
  let response: Response;
  try {
    response = await transport(url, {
      method: "POST",
      redirect: "follow",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, secret, action }),
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    throw new BoardError(
      503,
      "A planilha não respondeu a tempo. Recarregue para conferir o resultado antes de repetir.",
    );
  }
  if (!response.ok)
    throw new BoardError(
      502,
      "O serviço da planilha retornou uma falha de comunicação.",
    );
  let body;
  try {
    body = await response.json();
  } catch {
    throw new BoardError(
      502,
      "O Apps Script não retornou JSON. Confira a URL /exec e a implantação.",
    );
  }
  if (body?.ok === false) {
    const message =
      typeof body.error === "string"
        ? body.error
        : "Falha ao processar a operação.";
    const code =
      (
        {
          DENIED: 403,
          CONFLICT: 409,
          BUSY: 503,
          INVALID: 400,
          CONFIG: 503,
        } as Record<string, number>
      )[body.code] ??
      (/alterado|conflito|não encontrado/i.test(message)
        ? 409
        : /negado/i.test(message)
          ? 403
          : 400);
    throw new BoardError(code, message);
  }
  if (body?.ok !== true || !Object.hasOwn(body, "data"))
    throw new BoardError(502, "Resposta inválida do Apps Script.");
  return body.data;
}
