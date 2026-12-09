import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { googleLogin, operate } from "../lib/access";
import { passwordLogin } from "../lib/password";
import { BoardError, postScript } from "../lib/gateway";
import { loginMessage } from "../lib/login-message";
import {
  deadline,
  calendarLink,
  statusIs,
  type Board,
  type Report,
  type UserRow,
  type KanbanBoard,
} from "../lib/model";
import { fixture, client, demand, testSecret } from "./sheets";

test("senha local usa o cadastro existente e a troca invalida sessões anteriores", async () => {
  const { db, as, read } = setup();
  const [head, ...rows] = db.matrices["Usuários"];
  head.push("passwordHash");
  for (const row of rows) row.push("");
  const email = "local@example.test", password = "senha inicial de teste";
  await as("admin-sub", "usuarios.create", {record:{id:"local", email, perfil:"Consulta", ativo:true, password}});
  const sign = (value: string) => passwordLogin({email,password:value},db.call);
  assert.equal(await sign("senha errada"), null);
  const user = await sign(password);
  assert.ok(user);
  await read(user.id);
  await assert.rejects(as(user.id,"clientes.create",{record:client}), {status:403});
  const users = await as("admin-sub","usuarios.list") as UserRow[];
  const row = users.find(x=>x.id==="local")!;
  assert.equal(row.hasPassword,true);
  assert.doesNotMatch(JSON.stringify(users), /passwordHash|scrypt|senha inicial/);
  await as("admin-sub","usuarios.update",{id:row.id,version:row.version,record:{perfil:"Consulta",ativo:true,password:null}});
  await assert.rejects(read(user.id), {status:403});
  assert.equal(await sign(password),null);
});
test("cadastro com senha rejeita implantação antiga antes de gravar", async () => {
  const {db} = setup();
  let saved = false;
  await assert.rejects(
    operate("admin-sub", {action:"usuarios.create", record:{
      id:"local", email:"local@example.test", perfil:"Consulta", ativo:true, password:"senha inicial de teste",
    }}, async (action, data) => {
      if (action === "usuarios.passwordLookup") throw new BoardError(403, "Acesso não autorizado.");
      if (action === "usuarios.create") saved = true;
      return db.call(action, data);
    }),
    /ainda não aceita senhas/,
  );
  assert.equal(saved, false);
});
test("histórico do Kanban registra erros e apontamentos por cartão sem duplicar reenvios", async () => {
  const { as, create } = setup();
  await create();
  await as("consulta-sub", "kanban.tarefa.create", {
    record: { id: "tarefa-registro", titulo: "Atividade teste", descricao: "", etapa: "a-fazer", responsavel: "" },
  });
  const erro = { id: "reg-1", cardType: "tarefa", cardId: "tarefa-registro", tipo: "Erro", descricao: "  Divergência no arquivo  " };
  const apontamento = { id: "reg-2", cardType: "demanda", cardId: demand.id, tipo: "Apontamento", descricao: "Análise em andamento." };
  await as("consulta-sub", "kanban.registro.create", erro);
  await as("consulta-sub", "kanban.registro.create", erro);
  await as("operador-sub", "kanban.registro.create", apontamento);
  await assert.rejects(as("consulta-sub", "kanban.registro.create", { ...erro, id: "reg-3", cardId: "ausente" }), { status: 409 });
  await assert.rejects(as("consulta-sub", "kanban.registro.create", { ...erro, id: "reg-4", autor: "outro@example.test" }), { status: 400 });
  const board = await as("admin-sub", "kanban.read") as import("../lib/model").KanbanBoard;
  assert.equal(board.registros?.length, 2);
  assert.equal(board.registros?.[0].autor, "consulta@example.test");
  assert.equal(board.registros?.[0].descricao, "Divergência no arquivo");
  assert.equal(board.registros?.[1].cardId, demand.id);
});
function setup() {
  const db = fixture();
  const as = (sub: string, action: string, payload: object = {}) =>
    operate(sub, { action, ...payload }, db.call);
  const read = async (sub = "admin-sub") =>
    (await as(sub, "board.read")) as Board;
  const create = async () => {
    await as("operador-sub", "clientes.create", { record: client });
    await as("operador-sub", "demandas.create", { record: demand });
  };
  return { db, as, read, create };
}
test("revisão do cache muda em gravações, edições manuais e atualização explícita", async () => {
  const { as, db } = setup();
  const revision = async () => (await as("consulta-sub", "session.read") as { revision: string }).revision;
  const before = await revision();
  assert.equal(await revision(), before);
  await as("operador-sub", "clientes.create", { record: client });
  const afterWrite = await revision();
  assert.notEqual(afterWrite, before);
  db.invalidarCachePlanilha();
  const afterEdit = await revision();
  assert.notEqual(afterEdit, afterWrite);
  await as("consulta-sub", "cache.refresh");
  assert.notEqual(await revision(), afterEdit);
  db.prepararCache();
  db.prepararCache();
  assert.deepEqual(db.triggers.map((t) => t.event).sort(), ["change", "edit"]);
});
test("falha ao invalidar impede a gravação e preserva a revisão anterior", async () => {
  const { as, db } = setup();
  const before = (await as("consulta-sub", "session.read") as { revision: string }).revision;
  db.failNextInvalidation();
  await assert.rejects(as("operador-sub", "clientes.create", { record: client }), { status: 503 });
  assert.equal(db.writes(), 0);
  assert.equal((await as("consulta-sub", "session.read") as { revision: string }).revision, before);
});
test("Kanban compartilhado permite criação, atribuição e movimentação por Consulta com controle de versão", async () => {
  const { as, db } = setup();
  const readKanban = async (sub = "consulta-sub") => await as(sub, "kanban.read") as KanbanBoard;
  const record = { id: "task-1", titulo: "Tarefa", descricao: "=texto literal", etapa: "a-fazer", responsavel: "u-op" };
  await as("consulta-sub", "kanban.tarefa.create", { record });
  await as("consulta-sub", "kanban.tarefa.create", { record });
  let board = await readKanban("operador-sub");
  assert.equal(board.tarefas.length, 1);
  assert.equal(board.tarefas[0].descricao, "=texto literal");
  assert.deepEqual(board.responsaveis.find((u) => u.id === "u-op"), { id: "u-op", email: "operador@example.test" });
  const version = board.tarefas[0].version;
  await as("consulta-sub", "kanban.tarefa.move", { id: record.id, version, etapa: "em-andamento" });
  await assert.rejects(as("operador-sub", "kanban.tarefa.update", {
    id: record.id, version, record: { titulo: "Novo", descricao: "", responsavel: "" },
  }), { status: 409 });
  board = await readKanban();
  assert.equal(board.tarefas[0].etapa, "em-andamento");
  await as("consulta-sub", "kanban.tarefa.update", {
    id: record.id, version: board.tarefas[0].version,
    record: { titulo: "Novo", descricao: "", responsavel: "u-le" },
  });
  assert.equal((await readKanban()).tarefas[0].responsavel, "u-le");
  await assert.rejects(as("consulta-sub", "kanban.tarefa.create", {
    record: { ...record, id: "task-2", responsavel: "inexistente" },
  }), { status: 409 });
  await assert.rejects(as("consulta-sub", "kanban.tarefa.delete", { id: record.id, version }), { status: 403 });
  const denied = db.raw({ secret: testSecret, actorSub: "consulta-sub", action: "kanban.etapa.create", id: "x", nome: "Não permitido" });
  assert.equal(denied.code, "DENIED");
  db.matrices.Usuários[2][4] = "false";
  board = await readKanban();
  assert.equal(board.responsaveis.some((u) => u.id === "u-op"), false);
  await assert.rejects(as("consulta-sub", "kanban.tarefa.update", {
    id: record.id, version: board.tarefas[0].version,
    record: { titulo: "Novo", descricao: "", responsavel: "u-op" },
  }), { status: 409 });
});
test("etapas do Kanban são administradas com validação de uso e concorrência", async () => {
  const { as } = setup();
  const readKanban = async () => await as("admin-sub", "kanban.read") as KanbanBoard;
  await assert.rejects(as("consulta-sub", "kanban.etapa.create", { id: "nova", nome: "Revisão" }), { status: 403 });
  await as("admin-sub", "kanban.etapa.create", { id: "nova", nome: "Revisão" });
  let board = await readKanban();
  const nova = board.etapas.at(-1)!, vizinha = board.etapas.at(-2)!;
  await as("admin-sub", "kanban.etapa.move", { id: nova.id, version: nova.version, direction: "up", neighborId: vizinha.id, neighborVersion: vizinha.version });
  board = await readKanban();
  assert.equal(board.etapas.at(-2)!.id, nova.id);
  await assert.rejects(as("admin-sub", "kanban.etapa.move", { id: nova.id, version: nova.version, direction: "up", neighborId: vizinha.id, neighborVersion: vizinha.version }), { status: 409 });
  await as("consulta-sub", "kanban.tarefa.create", { record: { id: "t", titulo: "Teste", descricao: "", etapa: nova.id, responsavel: "" } });
  await assert.rejects(as("admin-sub", "kanban.etapa.delete", { id: nova.id, version: nova.version }), /em uso/);
});
test("demandas movimentadas pelo Consulta refletem no board sem liberar edição e respeitam versões", async () => {
  const { as, read, create, db } = setup();
  await create();
  const initial = await read();
  const version = initial.versions.demandas[demand.id];
  await as("consulta-sub", "kanban.demanda.move", { id: demand.id, version, status: "Em Andamento" });
  assert.equal((await read()).demandas[0].status, "Em Andamento");
  await assert.rejects(as("consulta-sub", "kanban.demanda.move", { id: demand.id, version, status: "Concluído" }), { status: 409 });
  await assert.rejects(as("consulta-sub", "demandas.update", { id: demand.id, version, record: { observacoes: "Não permitido" } }), { status: 403 });
  const denied = db.raw({ secret: testSecret, actorSub: "consulta-sub", action: "demandas.move", id: demand.id, version, status: "Concluído" });
  assert.equal(denied.code, "DENIED");
});
test("nova demanda autenticada começa no backlog inclusive após renomeá-lo", async () => {
  const { as, read } = setup();
  await as("operador-sub", "clientes.create", { record: client });
  await assert.rejects(as("operador-sub", "demandas.create", {
    record: { ...demand, status: "Concluído" },
  }), /backlog/);
  await as("admin-sub", "listas.rename", { list: "status", value: "Pendente", newValue: "A fazer" });
  await as("operador-sub", "demandas.create", { record: { ...demand, status: "A fazer" } });
  assert.equal((await read()).demandas[0].status, "A fazer");
});
test("status e etapas permanecem sincronizados ao alterar as listas ou o Kanban", async () => {
  const { as, read, create } = setup();
  await create();
  await as("admin-sub", "listas.rename", { list: "status", value: "Pendente", newValue: "Backlog" });
  let board = await read();
  let kanban = await as("consulta-sub", "kanban.read") as KanbanBoard;
  assert.equal(board.demandas[0].status, "Backlog");
  assert.equal(board.listas.statusBase?.Pendente, "Backlog");
  assert.equal(kanban.etapas.find((s) => s.id === "a-fazer")?.nome, "Backlog");
  await assert.rejects(as("admin-sub", "listas.remove", { list: "status", value: "Backlog" }), /backlog/);
  await as("admin-sub", "listas.add", { list: "status", value: "Revisão" });
  kanban = await as("consulta-sub", "kanban.read") as KanbanBoard;
  const review = kanban.etapas.find((s) => s.nome === "Revisão")!;
  await as("admin-sub", "kanban.etapa.rename", { id: review.id, version: review.version, nome: "Em revisão" });
  board = await read();
  assert.ok(board.listas.status.includes("Em revisão"));
  assert.ok(!board.listas.status.includes("Revisão"));
});
test("preparação migra etapas antigas sem perder tarefas e pode ser repetida", async () => {
  const { db, as } = setup();
  db.matrices["Kanban Etapas"] = [
    ["id", "nome"], ["a-fazer", "A fazer"], ["em-andamento", "Em andamento"],
    ["concluido", "Concluído"], ["custom", "Revisão"],
  ];
  db.matrices["Kanban Tarefas"].push(["t", "Tarefa", "Descrição", "custom", "u-op"]);
  db.prepararKanban();
  const kanban = await as("consulta-sub", "kanban.read") as KanbanBoard;
  assert.equal(kanban.etapas.find((s) => s.id === "a-fazer")?.nome, "Pendente");
  assert.equal(kanban.etapas.find((s) => s.id === "em-andamento")?.nome, "Em Andamento");
  assert.equal(kanban.tarefas[0].etapa, "custom");
  assert.ok((await as("consulta-sub", "board.read") as Board).listas.status.includes("Revisão"));
  const writes = db.writes();
  db.prepararKanban();
  assert.equal(db.writes(), writes);
});
test("Google exige autorização prévia, e-mail verificado e vincula sub uma única vez", async () => {
  const { db } = setup();
  db.matrices.Usuários.push([
    "novo",
    "novo@example.test",
    "",
    "Consulta",
    "true",
  ]);
  const sign = (sub: string, email: string, verified: unknown) =>
    googleLogin(
      "google",
      sub,
      { sub, email, email_verified: verified },
      db.call,
    );
  assert.equal(await sign("novo-sub", "novo@example.test", false), false);
  assert.equal(await sign("novo-sub", "novo@example.test", "true"), false);
  assert.equal(await sign("x", "ausente@example.test", true), false);
  assert.equal(db.writes(), 0);
  assert.equal(await sign("novo-sub", "NOVO@example.test", true), true);
  assert.equal(await sign("intruso", "novo@example.test", true), false);
  assert.equal(await sign("novo-sub", "novo@example.test", true), true);
  assert.equal(
    await sign("novo-sub", "novo-endereco@example.test", true),
    true,
  );
  assert.equal(db.writes(), 1);
});
test("login informa a etapa que falhou e mantém erros externos fora da página", async () => {
  const denied = {
    sub: "id-teste",
    email: "teste@example.test",
    email_verified: true,
  };
  for (const [status, reason, code] of [
    [400, "Ação inválida.", "BoardDeployment"],
    [503, "Aba ausente: Usuários", "BoardUsers"],
    [403, "Acesso negado.", "BoardIntegration"],
    [503, "Planilha ocupada. Tente novamente.", "BoardUnavailable"],
  ] as const) {
    const result = await googleLogin("google", denied.sub, denied, async () => {
      throw new BoardError(status, reason);
    });
    assert.equal(result, "/login?error=" + code);
    assert.ok(loginMessage(code));
    assert.notEqual(loginMessage(code), loginMessage("AccessDenied"));
  }
  assert.equal(loginMessage(), undefined);
  assert.doesNotMatch(loginMessage("valor-externo")!, /valor-externo/);
});
test("duas sessões compartilham a demanda, o status e a versão original SHA-256", async () => {
  const { as, read, create } = setup();
  await create();
  const b = await read("admin-sub");
  const version = b.versions.demandas[demand.id];
  const canonical = JSON.stringify(
    Object.entries(demand).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  assert.equal(
    version,
    createHash("sha256")
      .update(canonical)
      .digest("base64")
      .replaceAll("+", "-")
      .replaceAll("/", "_"),
  );
  await as("admin-sub", "demandas.move", {
    id: demand.id,
    version,
    status: "Concluído",
  });
  assert.equal((await read("operador-sub")).demandas[0].status, "Concluído");
  await assert.rejects(
    as("operador-sub", "demandas.update", {
      id: demand.id,
      version,
      record: { observacoes: "rascunho" },
    }),
    { status: 409 },
  );
  assert.equal((await read()).demandas[0].observacoes, demand.observacoes);
});
test("repetição de criação, colisão e zeros à esquerda", async () => {
  const { create, as, read } = setup();
  await create();
  await as("operador-sub", "demandas.create", { record: demand });
  assert.deepEqual((await read()).demandas, [demand]);
  assert.deepEqual((await read()).clientes, [client]);
  await assert.rejects(
    as("operador-sub", "clientes.create", {
      record: { ...client, id: "other" },
    }),
    { status: 409 },
  );
  await assert.rejects(
    as("operador-sub", "demandas.create", { record: { ...demand, numero: 7 } }),
    { status: 400 },
  );
});
test("renomear e excluir clientes verifica vínculos por nome ou CNPJ", async () => {
  const { as, read, create } = setup();
  await create();
  const b = await read();
  const id = client.id,
    version = b.versions.clientes[id];
  await assert.rejects(
    as("admin-sub", "clientes.delete", { id, version }),
    /vinculadas/,
  );
  await as("operador-sub", "clientes.update", {
    id,
    version,
    record: { nome: "Novo nome teste" },
  });
  const novo = await read();
  assert.equal(novo.demandas[0].cliente, "Novo nome teste");
  assert.notEqual(
    novo.versions.demandas[demand.id],
    b.versions.demandas[demand.id],
  );
  await as("admin-sub", "demandas.delete", {
    id: demand.id,
    version: novo.versions.demandas[demand.id],
  });
  await as("admin-sub", "clientes.delete", {
    id,
    version: novo.versions.clientes[id],
  });
  assert.equal((await read()).clientes.length, 0);
});
test("consulta, rebaixamento e revogação valem na chamada seguinte", async () => {
  const { as, db } = setup();
  const users = async () =>
    (await as("admin-sub", "usuarios.list")) as UserRow[];
  const change = async (perfil: string, ativo: boolean) => {
    const u = (await users()).find((v) => v.id === "u-op")!;
    return as("admin-sub", "usuarios.update", {
      id: u.id,
      version: u.version,
      record: { perfil, ativo },
    });
  };
  await assert.rejects(
    as("consulta-sub", "clientes.create", { record: client }),
    { status: 403 },
  );
  await assert.rejects(as("operador-sub", "clientes.delete", {}), {
    status: 403,
  });
  await change("Consulta", true);
  await as("operador-sub", "board.read");
  await assert.rejects(
    as("operador-sub", "demandas.create", { record: demand }),
    { status: 403 },
  );
  await change("Consulta", false);
  await assert.rejects(as("operador-sub", "board.read"), { status: 403 });
  await assert.rejects(as("", "board.read"), { status: 401 });
  const admin = (await users()).find((u) => u.id === "u-adm")!;
  await assert.rejects(
    as("admin-sub", "usuarios.update", {
      id: admin.id,
      version: admin.version,
      record: { perfil: "Consulta", ativo: false },
    }),
    /administrador/,
  );
  assert.equal(db.raw({ action: "board.read", secret: "errado" }).ok, false);
});
test("listas propagam as referências e mantêm o significado de status finais", async () => {
  const { as, read, create } = setup();
  await create();
  const rename = (list: string, value: string, newValue: string) =>
    as("admin-sub", "listas.rename", { list, value, newValue });
  await as("admin-sub", "listas.period", {
    list: "obrigacoes",
    value: demand.obrigacao,
    period: "Trimestral",
  });
  await rename("obrigacoes", demand.obrigacao, "Processo teste");
  await rename("prioridades", "MÉDIA", "Normal");
  await rename("responsaveis", "Equipe teste", "Outra equipe");
  await as("operador-sub", "demandas.move", {
    id: demand.id,
    version: (await read()).versions.demandas[demand.id],
    status: "Concluído",
  });
  await rename("status", "Concluído", "Arquivado");
  const b = await read();
  const d = b.demandas[0];
  assert.equal(b.listas.periodicidades["Processo teste"], "Trimestral");
  assert.equal(d.obrigacao, "Processo teste");
  assert.equal(d.prioridade, "Normal");
  assert.equal(b.clientes[0].responsavel, d.responsavel);
  assert.equal(d.responsavel, "Outra equipe");
  assert.ok(statusIs(b, d.status, "Concluído"));
  assert.equal(deadline(b, d).days, null);
  await assert.rejects(
    as("admin-sub", "listas.remove", {
      list: "obrigacoes",
      value: "Processo teste",
    }),
    /em uso/,
  );
  await as("admin-sub", "listas.add", {
    list: "obrigacoes",
    value: "Livre",
    period: "Anual",
  });
  await as("admin-sub", "listas.remove", {
    list: "obrigacoes",
    value: "Livre",
  });
  assert.equal((await read()).listas.periodicidades.Livre, undefined);
});
test("prévia e aplicação preservam registros conflitantes e não exportam usuários", async () => {
  const { as, read, create, db } = setup();
  await create();
  const extra = {
    ...client,
    id: "00003",
    nome: "Cliente adicional teste",
    codigo: "000013",
    cnpj: "",
  };
  const backup = { clientes: [client, { ...client, nome: "Conflito" }, extra] };
  const before = db.writes();
  const plan = (await as("admin-sub", "backup.import", {
    backup,
    apply: false,
  })) as Report;
  assert.equal(db.writes(), before);
  assert.equal(plan.clientes?.duplicados.length, 1);
  assert.equal(plan.clientes?.conflitantes.length, 1);
  assert.equal(plan.clientes?.novos.length, 1);
  await as("admin-sub", "backup.import", {
    backup,
    apply: true,
    previewVersion: plan.previewVersion,
  });
  assert.deepEqual((await read()).clientes, [client, extra]);
  await assert.rejects(
    as("admin-sub", "backup.import", {
      backup,
      apply: true,
      previewVersion: plan.previewVersion,
    }),
    { status: 409 },
  );
  for (const action of ["board.read", "backup.export"]) {
    const out = await as("admin-sub", action);
    assert.doesNotMatch(
      JSON.stringify(out),
      /googleSub|consulta@example|admin@example\.test|admin-sub|usuarios|Administrador/i,
    );
  }
  await assert.rejects(as("consulta-sub", "backup.export"), { status: 403 });
});
test("campos e ações não autorizados são rejeitados antes de escrever", async () => {
  const { as, db } = setup();
  for (const [action, payload] of [
    ["usuarios.login", {}],
    ["board.read", { actorSub: "admin-sub" }],
    ["clientes.create", { record: { ...client, perfil: "Administrador" } }],
    ["config.save", { diasAlerta: 366 }],
    ["backup.import", { apply: true, backup: { clientes: [] } }],
  ] as const)
    await assert.rejects(as("admin-sub", action, payload), { status: 400 });
  assert.equal(db.writes(), 0);
});
test("API segue redirecionamento, trata HTML, falha de rede, campo ok e timeout", async () => {
  const call = (f: typeof fetch) =>
    postScript("https://example.test/exec", testSecret, "board.read", {}, f);
  await assert.rejects(
    call(async () => new Response("<html>Login</html>")),
    { status: 502 },
  );
  await assert.rejects(
    call(async () => Response.json({ ok: true })),
    { status: 502 },
  );
  await assert.rejects(
    call(async () => Response.json({ ok: false, error: "Registro alterado." })),
    { status: 409 },
  );
  await assert.rejects(
    call(async () => {
      throw new DOMException("timeout", "TimeoutError");
    }),
    { status: 503 },
  );
  assert.equal(
    await call(async (_, opt) => {
      assert.equal(opt?.redirect, "follow");
      assert.equal(opt?.method, "POST");
      assert.ok(opt?.signal);
      assert.equal(JSON.parse(String(opt?.body)).secret, testSecret);
      return Response.json({ ok: true, data: "ok" });
    }),
    "ok",
  );
});
test("avisos respeitam zero, data oficial, status finais e virada de ano da Agenda", async () => {
  const { create, as, read } = setup();
  await create();
  await as("admin-sub", "config.save", { diasAlerta: 0 });
  const b = await read();
  assert.equal(deadline(b, demand, "2026-12-31").style, "alerta2d");
  assert.equal(deadline(b, demand, "2026-12-30").style, "emdia");
  assert.equal(deadline(b, demand, "2027-01-01").style, "atrasado");
  assert.equal(deadline(b, { ...demand, vencimento: "" }).days, null);
  assert.equal(deadline(b, { ...demand, status: "Cancelado" }).days, null);
  const url = new URL(calendarLink(demand)!);
  assert.equal(url.searchParams.get("dates"), "20261231/20270101");
  assert.equal(url.searchParams.get("action"), "TEMPLATE");
});
