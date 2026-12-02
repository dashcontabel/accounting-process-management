import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { operate } from "@/lib/access";
import { BoardError } from "@/lib/gateway";
import { script, cachedRead } from "@/lib/server";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
export async function POST(req: Request) {
  try {
    const origin = req.headers.get("origin");
    if (
      origin &&
      origin !== new URL(process.env.NEXTAUTH_URL || req.url).origin
    )
      throw new BoardError(403, "Origem inválida.");
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
      throw new BoardError(415, "Envie JSON.");
    const session = await getServerSession(authOptions);
    if (!session?.googleSub)
      throw new BoardError(401, "Entre com sua conta Google.");
    const raw = await req.text();
    if (raw.length > 1950000)
      throw new BoardError(413, "Arquivo acima do limite de importação.");
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      throw new BoardError(400, "JSON inválido.");
    }
    const data = await operate(session.googleSub, input, script, cachedRead);
    return Response.json({ ok: true, data }, { headers });
  } catch (e) {
    const error =
      e instanceof BoardError
        ? e
        : new BoardError(
            502,
            "Não foi possível consultar o serviço da planilha.",
          );
    return Response.json(
      { ok: false, error: error.message },
      { status: error.status, headers },
    );
  }
}
