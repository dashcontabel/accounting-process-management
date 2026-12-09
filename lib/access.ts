import { actions, permitted, type Member, type Action } from "./model";
import {
  boardResponse,
  memberResponse,
  sessionMemberResponse,
  membersResponse,
  kanbanResponse,
  payloads,
} from "./contracts";
import { BoardError } from "./gateway";
import { hashPassword } from "./password";

export type Call = (action: string, data: object) => Promise<unknown>;
export type CachedRead = (action: "board.read" | "kanban.read", actorSub: string, revision: string) => Promise<unknown>;
export async function googleLogin(
  provider: string | undefined,
  accountId: string | undefined,
  profile:
    | { sub?: string; email?: string; email_verified?: unknown }
    | undefined,
  call: Call,
) {
  if (
    provider !== "google" ||
    !profile?.email ||
    profile.email_verified !== true ||
    !profile.sub ||
    profile.sub !== accountId
  )
    return false;
  try {
    const member = memberResponse.parse(
      await call("usuarios.login", { email: profile.email, sub: profile.sub }),
    );
    return member.ativo && member.googleSub === profile.sub;
  } catch (e) {
    // O NextAuth interrompe a autenticação quando signIn devolve uma URL.
    // Encaminhe apenas códigos conhecidos. Detalhes do serviço ficam no servidor.
    if (e instanceof BoardError) {
      if (e.message === "Ação inválida.") return "/login?error=BoardDeployment";
      if (
        /^(Aba ausente: Usuários|Cabeçalhos incompatíveis em Usuários|Há linhas sem ID ou IDs repetidos em Usuários)/i.test(
          e.message,
        )
      )
        return "/login?error=BoardUsers";
      if (e.status === 403 && e.message !== "Acesso negado.") return false;
      if (/ocupada|não respondeu a tempo/i.test(e.message))
        return "/login?error=BoardUnavailable";
    }
    return "/login?error=BoardIntegration";
  }
}
export async function authorize(
  sub: string | undefined,
  call: Call,
): Promise<Member & { revision: string }> {
  if (!sub) throw new BoardError(401, "Entre com sua conta.");
  const raw = await call("usuarios.session", { sub });
  const result = sessionMemberResponse.safeParse(raw);
  if (!result.success && memberResponse.safeParse(raw).success)
    throw new BoardError(503, "Apps Script desatualizado. Atualize a implantação para habilitar o cache.");
  if (!result.success || !result.data.ativo || (!sub.startsWith("password:") && result.data.googleSub !== sub))
    throw new BoardError(403, "Acesso não autorizado.");
  return result.data;
}
export async function operate(
  sub: string | undefined,
  input: unknown,
  call: Call,
  cachedRead?: CachedRead,
) {
  const member = await authorize(sub, call);
  if (
    !input ||
    typeof input !== "object" ||
    !("action" in input) ||
    !actions.includes(input.action as Action)
  )
    throw new BoardError(400, "Operação inválida.");
  const { action, ...payload } = input;
  const op = action as Action;
  if (!permitted(member.perfil, op))
    throw new BoardError(403, "Seu perfil não permite esta operação.");
  const parsed = payloads[op].safeParse(payload);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.join(".");
    throw new BoardError(
      400,
      "Dados inválidos" +
        (field ? " no campo " + field : "") +
        ". Confira os campos e o formato do arquivo.",
    );
  }
  if (op === "session.read")
    return { perfil: member.perfil, email: member.email, revision: member.revision };
  const readOp = op === "snapshot.read" ? "board.read" : op;
  let data: object = parsed.data;
  if (action === "usuarios.create" || action === "usuarios.update") {
    const user = (action === "usuarios.create" ? payloads["usuarios.create"] : payloads["usuarios.update"]).parse(payload);
    const { password, ...record } = user.record;
    if (password !== undefined) {
      try {
        // A implantação anterior aceitava editar o usuário e ignorava o hash.
        await call("usuarios.passwordLookup", { email: "diagnostico@example.invalid" });
      } catch (error) {
        if (error instanceof BoardError && (error.status === 403 || error.message === "Ação inválida.")) {
          throw new BoardError(503, "O Apps Script deste ambiente ainda não aceita senhas. Publique a nova versão do /exec e execute prepararUsuarios.");
        }
        if (error instanceof BoardError && error.message.startsWith("Coluna passwordHash ausente")) {
          throw new BoardError(503, "Execute prepararUsuarios para adicionar a coluna passwordHash na planilha deste ambiente.");
        }
        throw error;
      }
    }
    data = { ...user, record: { ...record, ...(password === undefined ? {} : { passwordHash: password === null ? "" : await hashPassword(password) }) } };
  }
  const result = cachedRead && (readOp === "board.read" || readOp === "kanban.read") && op !== "backup.export"
    ? await cachedRead(readOp, sub!, member.revision)
    : await call(op === "backup.export" ? "board.read" : readOp, {
    ...data,
    actorSub: sub,
    requestedAction: op,
  });
  if (op === "board.read" || op === "snapshot.read" || op === "backup.export") {
    const board = boardResponse.safeParse(result);
    if (!board.success)
      throw new BoardError(502, "A planilha retornou um board incompatível.");
    if (op === "board.read") return board.data;
    if (op === "snapshot.read") return { board: board.data, perfil: member.perfil, email: member.email, revision: member.revision };
    const { clientes, demandas, listas, config } = board.data;
    return {
      sistema: "Barros e Sá — Gestão Contábil e Fiscal",
      versao: "1.0",
      dataExportacao: new Date().toISOString(),
      clientes,
      demandas,
      listas,
      config,
    };
  }
  if (op === "usuarios.list") return membersResponse.parse(result);
  if (op === "kanban.read") {
    const board = kanbanResponse.safeParse(result);
    if (!board.success)
      throw new BoardError(502, "A planilha retornou um Kanban incompatível.");
    return board.data;
  }
  return result;
}
