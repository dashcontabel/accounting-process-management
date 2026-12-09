/**
 * API do Board Barros e Sá. Configuração e atualização da implantação no README.
 * Preserva os nomes de ações, campos, versões SHA-256 e envelopes da API original.
 */
const TABELAS = {
  clientes: [
    "Clientes",
    "id codigo nome cnpj tipo regime responsavel email telefone status observacoes",
  ],
  demandas: [
    "Demandas",
    "id numero cliente cnpj obrigacao competencia dtSolicitacao vencimento prazoEntrega status prioridade responsavel observacoes",
  ],
};
const USUARIOS = ["Usuários", "id email googleSub perfil ativo"];
const PASSWORD_FIELD = "passwordHash";
const KANBAN = {
  etapas: ["Kanban Etapas", "id nome"],
  tarefas: ["Kanban Tarefas", "id titulo descricao etapa responsavel"],
  registros: ["Kanban Registros", "id cardType cardId tipo descricao autor criadoEm"],
};
const PERFIS = ["Administrador", "Operador", "Consulta"];
const LISTAS = ["obrigacoes", "status", "prioridades", "responsaveis"];
const PERIODOS = ["Mensal", "Trimestral", "Semestral", "Anual"];
const STATUS_BASE = [
  "Pendente",
  "Em Andamento",
  "Aguardando Cliente",
  "Concluído",
  "Cancelado",
];
const REVISAO_CACHE = "BOARD_CACHE_REVISION";

function revisao_() {
  const props = PropertiesService.getScriptProperties();
  let revisao = props.getProperty(REVISAO_CACHE);
  if (!revisao) {
    revisao = Utilities.getUuid();
    props.setProperty(REVISAO_CACHE, revisao);
  }
  return revisao;
}
function invalidarCache_() {
  const revisao = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty(REVISAO_CACHE, revisao);
  return revisao;
}
function invalidarCachePlanilha() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    invalidarCache_();
  } finally {
    lock.releaseLock();
  }
}
function prepararCache() {
  const p = planilha_();
  const existentes = ScriptApp.getProjectTriggers().filter((t) =>
    t.getHandlerFunction() === "invalidarCachePlanilha" &&
    t.getTriggerSourceId() === p.getId());
  if (!existentes.some((t) => t.getEventType() === ScriptApp.EventType.ON_EDIT))
    ScriptApp.newTrigger("invalidarCachePlanilha").forSpreadsheet(p).onEdit().create();
  if (!existentes.some((t) => t.getEventType() === ScriptApp.EventType.ON_CHANGE))
    ScriptApp.newTrigger("invalidarCachePlanilha").forSpreadsheet(p).onChange().create();
  invalidarCachePlanilha();
}

function exigir_(condicao, mensagem, codigo) {
  if (condicao) return;
  const err = new Error(mensagem);
  err.name = "ErroBoard";
  err.code = codigo || "INVALID";
  throw err;
}
function planilha_() {
  const id = PropertiesService.getScriptProperties().getProperty(
    "BOARD_SPREADSHEET_ID",
  );
  exigir_(id, "Configure BOARD_SPREADSHEET_ID.", "CONFIG");
  return SpreadsheetApp.openById(id);
}
function verificarInstalacao() {
  const p = planilha_();
  const dados = lerBoard_(p);
  tabela_(p, "usuarios");
  console.log(
    JSON.stringify({
      clientes: dados.clientes.length,
      demandas: dados.demandas.length,
      segredoConfigurado:
        (
          PropertiesService.getScriptProperties().getProperty(
            "BOARD_API_SECRET",
          ) || ""
        ).length >= 32,
    }),
  );
}
function prepararUsuarios() {
  const p = planilha_();
  if (!p.getSheetByName("Usuários")) {
    const s = p.insertSheet("Usuários");
    s.getRange(1, 1, 1, 5).setValues([USUARIOS[1].split(" ")]);
    s.getRange("A:E").setNumberFormat("@");
    s.setFrozenRows(1);
  }
  const usuarios = tabela_(p, "usuarios");
  if (!usuarios.head.includes(PASSWORD_FIELD)) {
    const coluna = usuarios.head.length + 1;
    usuarios.aba.getRange(1, coluna).setValue(PASSWORD_FIELD);
    usuarios.aba.getRange("F:F").setNumberFormat("@");
  }
}
function prepararKanban() {
  const lock = LockService.getScriptLock();
  exigir_(lock.tryLock(10000), "Planilha ocupada. Tente novamente.", "BUSY");
  try {
    const p = planilha_();
    for (const [nome, schema] of Object.values(KANBAN)) {
      if (!p.getSheetByName(nome)) {
        const s = p.insertSheet(nome);
        const fields = schema.split(" ");
        s.getRange(1, 1, 1, fields.length).setValues([fields]);
        s.getRange(1, 1, s.getMaxRows(), fields.length).setNumberFormat("@");
        s.setFrozenRows(1);
      }
    }
    const etapas = tabela_(p, "etapas");
    const tarefas = tabela_(p, "tarefas");
    const listas = listas_(p);
    const status = listas.status.slice();
    const canon = (s) => s.trim().toLocaleLowerCase("pt-BR");
    exigir_(status.length > 0 && status.every((s) => s.trim() === s && s.length > 0 && s.length <= 250) &&
      new Set(status.map(canon)).size === status.length, "Revise os status operacionais duplicados ou inválidos.", "CONFIG");
    exigir_(tarefas.itens.every((x) => etapas.itens.some((e) => e.value.id === x.value.etapa)),
      "Há tarefas com etapas inexistentes. Corrija a planilha antes de migrar.", "CONFIG");
    const writes = [];
    const novosStatus = [];
    const pending = listas.statusBase.Pendente || "Pendente";
    if (!status.includes(pending)) {
      exigir_(!listas.statusBase.Pendente && !status.some((s) => canon(s) === canon(pending)),
        "O status de backlog está inconsistente. Corrija a lista de status.", "CONFIG");
      status.push(pending);
      novosStatus.push(["status", String(status.length), pending]);
    }
    const nomes = new Set();
    for (const item of etapas.itens) {
      const nome = item.value.nome;
      exigir_(nome && nome.trim() === nome && nome.length <= 250, "Nome de etapa inválido.", "CONFIG");
      const base = item.value.id === "a-fazer" && nome === "A fazer" ? "Pendente" : nome;
      const baseOriginal = STATUS_BASE.find((s) => canon(s) === canon(base)) || base;
      const alias = listas.statusBase[baseOriginal] || base;
      let destino = status.find((s) => canon(s) === canon(alias));
      if (!destino) {
        destino = nome;
        status.push(destino);
        novosStatus.push(["status", String(status.length), destino]);
      }
      exigir_(!nomes.has(destino), "Duas etapas correspondem ao mesmo status. Corrija antes de migrar.", "CONFIG");
      nomes.add(destino);
      if (destino !== nome) gravar_(writes, etapas, item.row, [{ ...item.value, nome: destino }]);
    }
    const novasEtapas = status.filter((s) => !nomes.has(s))
      .map((nome) => ({ id: Utilities.getUuid(), nome }));
    gravar_(writes, etapas, etapas.aba.getLastRow() + 1, novasEtapas);
    const lista = linhas_(p, "Listas", ["Lista", "Chave ou ordem", "Valor"]);
    escrever_(writes, lista.aba, lista.aba.getLastRow() + 1, 1, novosStatus);
    if (writes.length) {
      invalidarCache_();
      Sheets.Spreadsheets.batchUpdate({ requests: writes }, p.getId());
    }
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
function doGet() {
  return json_({ ok: true, service: "Barros e Sá" });
}
function segredoIgual_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function doPost(e) {
  let lock;
  try {
    const body = e && e.postData && e.postData.contents;
    exigir_(body && body.length <= 2000000, "Requisição inválida.");
    const req = JSON.parse(body);
    const expected =
      PropertiesService.getScriptProperties().getProperty("BOARD_API_SECRET") ||
      "";
    exigir_(
      expected.length >= 32 &&
        req &&
        typeof req.secret === "string" &&
        segredoIgual_(expected, req.secret),
      "Acesso negado.",
      "DENIED",
    );
    lock = LockService.getScriptLock();
    exigir_(lock.tryLock(10000), "Planilha ocupada. Tente novamente.", "BUSY");
    const p = planilha_();
    const writes = [];
    const data = executar_(p, req, writes);
    // Um único batch atômico para registros, referências e importação entre abas.
    if (writes.length) {
      invalidarCache_();
      Sheets.Spreadsheets.batchUpdate({ requests: writes }, p.getId());
    }
    return json_({ ok: true, data });
  } catch (err) {
    return json_({
      ok: false,
      error:
        err.name === "ErroBoard"
          ? err.message
          : "Falha ao processar a operação.",
      code: err.code || "CONFIG",
    });
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}
function aba_(p, nome) {
  const aba = p.getSheetByName(nome);
  exigir_(aba, "Aba ausente: " + nome, "CONFIG");
  return aba;
}
function tabela_(p, grupo) {
  const [nome, schema] = grupo === "usuarios" ? USUARIOS : (KANBAN[grupo] || TABELAS[grupo]);
  const aba = aba_(p, nome);
  const [head, ...rows] = aba.getDataRange().getDisplayValues();
  const fields = schema.split(" ");
  if (grupo === "usuarios" && head.includes(PASSWORD_FIELD)) fields.push(PASSWORD_FIELD);
  exigir_(
    head.length === fields.length && fields.every((f) => head.includes(f)),
    "Cabeçalhos incompatíveis em " + nome + ".",
    "CONFIG",
  );
  const itens = rows
    .map((row, i) => ({
      row: i + 2,
      value: Object.fromEntries(head.map((f, j) => [f, row[j]])),
    }))
    .filter((x) => Object.values(x.value).some(Boolean));
  exigir_(
    itens.every((x) => x.value.id) &&
      new Set(itens.map((x) => x.value.id)).size === itens.length,
    "Há linhas sem ID ou IDs repetidos em " + nome + ".",
    "CONFIG",
  );
  return { aba, head, itens };
}
function versao_(r) {
  const canonico = JSON.stringify(
    Object.keys(r)
      .sort()
      .map((k) => [k, r[k]]),
  );
  return Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      canonico,
      Utilities.Charset.UTF_8,
    ),
  );
}
function saida_(record) {
  return { record, version: versao_(record) };
}
function registro_(t, entrada) {
  exigir_(
    entrada && typeof entrada === "object" && !Array.isArray(entrada),
    "Registro inválido.",
  );
  return Object.fromEntries(
    t.head.map((k) => {
      const v = entrada[k];
      exigir_(
        v == null || ["string", "boolean", "number"].includes(typeof v),
        "Campo inválido: " + k,
      );
      const s = v == null ? "" : String(v);
      exigir_(s.length <= 10000, "Campo muito longo: " + k);
      return [k, s];
    }),
  );
}
function validar_(grupo, r) {
  exigir_(
    r.id.trim() && r.id === r.id.trim(),
    "Informe um ID sem espaços nas extremidades.",
  );
  const campos =
    grupo === "clientes" ? ["nome"] : ["cliente", "obrigacao", "status"];
  exigir_(
    campos.every((k) => r[k].trim()),
    "Campos obrigatórios: " + campos.join(", ") + ".",
  );
}
function chaveCnpj_(s) {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
function colisao_(grupo, itens, r) {
  const campos = grupo === "clientes" ? ["codigo", "cnpj"] : ["numero"];
  return itens.some(
    ({ value }) =>
      value.id !== r.id &&
      campos.some((k) => {
        const norm = k === "cnpj" ? chaveCnpj_ : (s) => s.trim().toUpperCase();
        return norm(r[k]) && norm(r[k]) === norm(value[k]);
      }),
  );
}
// stringValue preserva o conteúdo literal, inclusive 0001, +55 e textos iniciados por "=".
function escrever_(writes, aba, inicio, col, linhas) {
  if (!linhas.length) return;
  const sheetId = aba.getSheetId();
  const falta = inicio + linhas.length - 1 - aba.getMaxRows();
  if (falta > 0)
    writes.push({
      appendDimension: { sheetId, dimension: "ROWS", length: falta },
    });
  writes.push({
    updateCells: {
      start: { sheetId, rowIndex: inicio - 1, columnIndex: col - 1 },
      fields: "userEnteredValue",
      rows: linhas.map((row) => ({
        values: row.map((v) => ({
          userEnteredValue: { stringValue: String(v) },
        })),
      })),
    },
  });
}
function gravar_(writes, t, inicio, registros) {
  escrever_(
    writes,
    t.aba,
    inicio,
    1,
    registros.map((r) => t.head.map((k) => r[k])),
  );
}
function remover_(writes, aba, row) {
  writes.push({
    deleteDimension: {
      range: {
        sheetId: aba.getSheetId(),
        dimension: "ROWS",
        startIndex: row - 1,
        endIndex: row,
      },
    },
  });
}
function linhas_(p, nome, esperado) {
  const aba = aba_(p, nome);
  const [head, ...rows] = aba.getDataRange().getDisplayValues();
  exigir_(
    esperado.every((k, i) => head[i] === k),
    "Cabeçalhos incompatíveis em " + nome + ".",
    "CONFIG",
  );
  return { aba, rows };
}
function listas_(p) {
  const data = {
    obrigacoes: [],
    periodicidades: Object.create(null),
    statusBase: Object.create(null),
    status: [],
    prioridades: [],
    responsaveis: [],
    tipos: [],
    regimes: [],
  };
  for (const [grupo, key, val] of linhas_(p, "Listas", [
    "Lista",
    "Chave ou ordem",
    "Valor",
  ]).rows) {
    if (!val) continue;
    if (grupo === "periodicidades" || grupo === "statusBase")
      data[grupo][key] = val;
    else if (
      Object.prototype.hasOwnProperty.call(data, grupo) &&
      Array.isArray(data[grupo])
    )
      data[grupo].push(val);
  }
  return data;
}
function lerBoard_(p) {
  const data = { listas: listas_(p), config: {}, versions: {} };
  for (const grupo of Object.keys(TABELAS)) {
    data[grupo] = tabela_(p, grupo).itens.map((x) => x.value);
    data.versions[grupo] = Object.fromEntries(
      data[grupo].map((r) => [r.id, versao_(r)]),
    );
  }
  const alerta = linhas_(p, "Configuração", ["Campo", "Valor"]).rows.find(
    (r) => r[0] === "diasAlerta",
  );
  exigir_(
    alerta &&
      alerta[1] !== "" &&
      Number.isInteger(Number(alerta[1])) &&
      Number(alerta[1]) >= 0 &&
      Number(alerta[1]) <= 365,
    "Configuração diasAlerta inválida.",
    "CONFIG",
  );
  data.config.diasAlerta = Number(alerta[1]);
  return data;
}
function ativo_(v) {
  return ["true", "verdadeiro", "sim", "1"].includes(
    String(v).trim().toLowerCase(),
  );
}
function membro_(v) {
  const { passwordHash, ...publico } = v;
  return { ...publico, ativo: ativo_(v.ativo) };
}
function atorSenha_(v) {
  return v.passwordHash ? "password:" + versao_({ id: v.id, passwordHash: v.passwordHash }) : "";
}
function sessao_(t, sub) {
  const porSenha = typeof sub === "string" && sub.startsWith("password:");
  const matches = t.itens.filter((x) => (porSenha ? atorSenha_(x.value) : x.value.googleSub) === sub);
  exigir_(
    typeof sub === "string" &&
      sub &&
      matches.length === 1 &&
      ativo_(matches[0].value.ativo) &&
      PERFIS.includes(matches[0].value.perfil),
    "Acesso não autorizado.",
    "DENIED",
  );
  return membro_(matches[0].value);
}
function buscarSenha_(t, req) {
  exigir_(t.head.includes(PASSWORD_FIELD), "Coluna passwordHash ausente em Usuários.", "CONFIG");
  exigir_(typeof req.email === "string" && req.email.length <= 254, "Conta inválida.");
  const email = req.email.trim().toLowerCase();
  const items = t.itens.filter((x) => x.value.email.trim().toLowerCase() === email);
  if (items.length !== 1) return null;
  const v = items[0].value;
  if (!v.passwordHash || !ativo_(v.ativo) || !PERFIS.includes(v.perfil)) return null;

  // doPost mantém o lock do script durante a atualização do contador.
  const janela = Math.floor(Date.now() / 300000);
  const cache = CacheService.getScriptCache();
  const key = "senha:" + versao_({ id: v.id }) + ":" + janela;
  const tentativas = Number(cache.get(key) || 0);
  if (tentativas >= 12) return null;
  cache.put(key, String(tentativas + 1), 300);
  return { id: v.id, email, actor: atorSenha_(v), passwordHash: v.passwordHash };
}
function login_(t, req, writes) {
  exigir_(
    typeof req.email === "string" &&
      typeof req.sub === "string" &&
      req.sub.length > 0 &&
      req.sub.length <= 255,
    "Conta inválida.",
    "DENIED",
  );
  if (t.itens.some((x) => x.value.googleSub === req.sub)) {
    return sessao_(t, req.sub);
  }
  const email = req.email.trim().toLowerCase();
  const found = t.itens.filter(
    (x) => x.value.email.trim().toLowerCase() === email,
  );
  exigir_(found.length === 1, "Conta sem autorização.", "DENIED");
  const { row, value } = found[0];
  exigir_(
    ativo_(value.ativo) && PERFIS.includes(value.perfil) && !value.googleSub,
    "Conta sem autorização.",
    "DENIED",
  );
  value.googleSub = req.sub;
  gravar_(writes, t, row, [value]);
  return membro_(value);
}
function permitido_(perfil, op) {
  return (
    perfil === "Administrador" ||
    op === "board.read" ||
    op === "cache.refresh" ||
    ["kanban.read", "kanban.tarefa.create", "kanban.tarefa.update", "kanban.tarefa.move", "kanban.demanda.move", "kanban.registro.create"].includes(op) ||
    (perfil === "Operador" &&
      [
        "clientes.create",
        "clientes.update",
        "demandas.create",
        "demandas.update",
        "demandas.move",
      ].includes(op))
  );
}
function kanban_(p, req, writes, actor) {
  const etapas = tabela_(p, "etapas");
  const tarefas = tabela_(p, "tarefas");
  const usuarios = tabela_(p, "usuarios");
  const status = listas_(p).status;
  const op = req.action;
  const etapaExiste = (id) => etapas.itens.some((x) => x.value.id === id);
  const responsavelAtivo = (id) =>
    usuarios.itens.some((x) => x.value.id === id && ativo_(x.value.ativo));
  const nomeValido = (s) => typeof s === "string" && s.trim() === s && s.length > 0 && s.length <= 250;
  const idValido = (s) => typeof s === "string" && s.trim() === s && s.length > 0 && s.length <= 10000;
  exigir_(status.length > 0 && etapas.itens.length === status.length &&
    status.every((s) => etapas.itens.filter((e) => e.value.nome === s).length === 1),
    "Etapas do Kanban desatualizadas. Execute prepararKanban no Apps Script.", "CONFIG");
  if (op === "kanban.read") {
    exigir_(etapas.itens.length > 0 && tarefas.itens.every((x) => etapaExiste(x.value.etapa)),
      "Etapas ou tarefas do Kanban inconsistentes.", "CONFIG");
    return {
      etapas: status.map((nome) => {
        const x = etapas.itens.find((e) => e.value.nome === nome);
        return { ...x.value, version: versao_(x.value) };
      }),
      tarefas: tarefas.itens.map((x) => ({ ...x.value, version: versao_(x.value) })),
      ...(p.getSheetByName("Kanban Registros") ? {
        registros: tabela_(p, "registros").itens.map((x) => x.value),
      } : {}),
      responsaveis: usuarios.itens.filter((x) => ativo_(x.value.ativo))
        .map((x) => ({ id: x.value.id, email: x.value.email })),
    };
  }
  if (op === "kanban.registro.create") {
    exigir_(p.getSheetByName("Kanban Registros"), "Execute prepararKanban para habilitar os registros.", "CONFIG");
    const registros = tabela_(p, "registros");
    const { id, cardType, cardId, tipo, descricao } = req;
    exigir_(actor && idValido(id) && idValido(cardId) && ["tarefa", "demanda"].includes(cardType) &&
      ["Erro", "Apontamento"].includes(tipo) && typeof descricao === "string" &&
      descricao.trim() && descricao.length <= 3000, "Registro inválido.");
    const campos = { id, cardType, cardId, tipo, descricao: descricao.trim(), autor: actor.email };
    const anterior = registros.itens.find((x) => x.value.id === id);
    if (anterior) {
      exigir_(Object.keys(campos).every((key) => anterior.value[key] === campos[key]),
        "Já existe um registro com este ID.", "CONFLICT");
      return { id };
    }
    const cards = cardType === "tarefa" ? tarefas : tabela_(p, "demandas");
    exigir_(cards.itens.some((x) => x.value.id === cardId), "Cartão não encontrado.", "CONFLICT");
    gravar_(writes, registros, registros.aba.getLastRow() + 1, [{ ...campos, criadoEm: new Date().toISOString() }]);
    return { id };
  }
  if (op === "kanban.demanda.move") {
    const t = tabela_(p, "demandas");
    const item = itemVersionado_(t, req);
    exigir_(status.includes(req.status), "Status indisponível. Recarregue o Kanban.", "CONFLICT");
    const r = { ...item.value, status: req.status };
    gravar_(writes, t, item.row, [r]);
    return saida_(r);
  }
  if (op === "kanban.etapa.create") {
    exigir_(idValido(req.id) && nomeValido(req.nome), "Etapa inválida.");
    const r = { id: req.id, nome: req.nome };
    const previous = etapas.itens.find((x) => x.value.id === req.id);
    if (previous && versao_(previous.value) === versao_(r)) return saida_(r);
    exigir_(!previous && !etapas.itens.some((x) => x.value.nome.toLowerCase() === req.nome.toLowerCase()),
      "Etapa já cadastrada.", "CONFLICT");
    alterarLista_(p, { action: "listas.add", list: "status", value: req.nome, stageId: req.id }, writes);
    return saida_(r);
  }
  if (op.startsWith("kanban.etapa.")) {
    const item = itemVersionado_(etapas, req);
    if (op === "kanban.etapa.rename") {
      exigir_(nomeValido(req.nome) && !etapas.itens.some((x) => x.value.id !== req.id && x.value.nome.toLowerCase() === req.nome.toLowerCase()),
        "Nome inválido ou já cadastrado.");
      const r = { ...item.value, nome: req.nome };
      alterarLista_(p, { action: "listas.rename", list: "status", value: item.value.nome, newValue: req.nome }, writes);
      return saida_(r);
    }
    if (op === "kanban.etapa.delete") {
      exigir_(etapas.itens.length > 1, "Mantenha pelo menos uma etapa.");
      exigir_(!tarefas.itens.some((x) => x.value.etapa === req.id),
        "Etapa em uso. Movimente as tarefas antes de removê-la.");
      alterarLista_(p, { action: "listas.remove", list: "status", value: item.value.nome }, writes);
      return { id: req.id };
    }
    if (op === "kanban.etapa.move") {
      exigir_(req.direction === "up" || req.direction === "down", "Direção inválida.");
      const index = status.indexOf(item.value.nome);
      const neighbor = etapas.itens.find((x) => x.value.nome === status[index + (req.direction === "up" ? -1 : 1)]);
      exigir_(neighbor && neighbor.value.id === req.neighborId && versao_(neighbor.value) === req.neighborVersion,
        "Etapas alteradas. Recarregue o Kanban.", "CONFLICT");
      const list = linhas_(p, "Listas", ["Lista", "Chave ou ordem", "Valor"]);
      const a = list.rows.findIndex((r) => r[0] === "status" && r[2] === item.value.nome);
      const b = list.rows.findIndex((r) => r[0] === "status" && r[2] === neighbor.value.nome);
      escrever_(writes, list.aba, a + 2, 3, [[neighbor.value.nome]]);
      escrever_(writes, list.aba, b + 2, 3, [[item.value.nome]]);
      return { id: req.id };
    }
    exigir_(false, "Ação inválida.");
  }
  if (op === "kanban.tarefa.create") {
    const r = registro_(tarefas, req.record);
    exigir_(idValido(r.id) && nomeValido(r.titulo), "Tarefa inválida.");
    const previous = tarefas.itens.find((x) => x.value.id === r.id);
    if (previous && versao_(previous.value) === versao_(r)) return saida_(r);
    exigir_(!previous, "Tarefa já cadastrada.", "CONFLICT");
    exigir_(etapaExiste(r.etapa), "Etapa indisponível. Recarregue o Kanban.", "CONFLICT");
    exigir_(!r.responsavel || responsavelAtivo(r.responsavel), "Responsável indisponível. Recarregue o Kanban.", "CONFLICT");
    gravar_(writes, tarefas, tarefas.aba.getLastRow() + 1, [r]);
    return saida_(r);
  }
  if (op.startsWith("kanban.tarefa.")) {
    const item = itemVersionado_(tarefas, req);
    if (op === "kanban.tarefa.delete") {
      remover_(writes, tarefas.aba, item.row);
      return { id: req.id };
    }
    let r;
    if (op === "kanban.tarefa.move") {
      exigir_(etapaExiste(req.etapa), "Etapa indisponível. Recarregue o Kanban.", "CONFLICT");
      r = { ...item.value, etapa: req.etapa };
    } else {
      exigir_(op === "kanban.tarefa.update" && req.record && nomeValido(req.record.titulo) &&
        typeof req.record.descricao === "string" && req.record.descricao.length <= 10000 &&
        typeof req.record.responsavel === "string", "Tarefa inválida.");
      exigir_(!req.record.responsavel || req.record.responsavel === item.value.responsavel ||
        responsavelAtivo(req.record.responsavel), "Responsável indisponível. Recarregue o Kanban.", "CONFLICT");
      r = { ...item.value, titulo: req.record.titulo, descricao: req.record.descricao, responsavel: req.record.responsavel };
    }
    gravar_(writes, tarefas, item.row, [r]);
    return saida_(r);
  }
  exigir_(false, "Ação inválida.");
}
function itemVersionado_(t, req) {
  const item = t.itens.find((x) => x.value.id === req.id);
  exigir_(item, "Registro não encontrado. Recarregue o board.", "CONFLICT");
  exigir_(
    req.version === versao_(item.value),
    "Registro alterado. Recarregue o board.",
    "CONFLICT",
  );
  return item;
}
function gerenciarUsuarios_(t, req, writes) {
  if (req.action === "usuarios.list")
    return t.itens.map((x) => ({
      ...membro_(x.value),
      hasPassword: Boolean(x.value.passwordHash),
      version: versao_(x.value),
    }));
  const r = req.record;
  exigir_(
    r && PERFIS.includes(r.perfil) && typeof r.ativo === "boolean",
    "Perfil ou situação inválida.",
  );
  if (r.passwordHash !== undefined) {
    exigir_(t.head.includes(PASSWORD_FIELD), "Execute prepararUsuarios para adicionar a coluna de senha.", "CONFIG");
    exigir_(r.passwordHash === "" || /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(r.passwordHash), "Hash de senha inválido.");
  }
  if (req.action === "usuarios.create") {
    exigir_(
      typeof r.id === "string" &&
        r.id.trim() &&
        typeof r.email === "string" &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email),
      "Cadastro inválido.",
    );
    const row = {
      id: r.id,
      email: r.email.trim().toLowerCase(),
      googleSub: "",
      perfil: r.perfil,
      ativo: String(r.ativo),
      ...(t.head.includes(PASSWORD_FIELD) ? { passwordHash: r.passwordHash || "" } : {}),
    };
    const previous = t.itens.find((x) => x.value.id === r.id);
    if (previous && versao_(previous.value) === versao_(row))
      return { id: r.id };
    exigir_(
      !previous &&
        !t.itens.some((x) => x.value.email.trim().toLowerCase() === row.email),
      "Usuário já cadastrado.",
      "CONFLICT",
    );
    gravar_(writes, t, t.aba.getLastRow() + 1, [row]);
  } else {
    exigir_(req.action === "usuarios.update", "Ação inválida.");
    const item = itemVersionado_(t, req);
    const row = { ...item.value, perfil: r.perfil, ativo: String(r.ativo) };
    if (r.passwordHash !== undefined) row.passwordHash = r.passwordHash;
    exigir_(
      t.itens.some((x) => {
        const v = x.row === item.row ? row : x.value;
        return ativo_(v.ativo) && v.perfil === "Administrador";
      }),
      "Mantenha pelo menos um administrador ativo.",
    );
    gravar_(writes, t, item.row, [row]);
  }
  return { salvo: true };
}
function executar_(p, req, writes) {
  const op = req.action;
  if (op === "usuarios.login")
    return login_(tabela_(p, "usuarios"), req, writes);
  if (op === "usuarios.passwordLookup")
    return buscarSenha_(tabela_(p, "usuarios"), req);
  if (op === "usuarios.session")
    return { ...sessao_(tabela_(p, "usuarios"), req.sub), revision: revisao_() };
  // O servidor inclui actorSub. Revalida o perfil dentro do lock da gravação.
  // Chamadas operacionais do backend legado continuam usando seu segredo privado.
  let actor;
  if ("actorSub" in req || /^(usuarios|listas|kanban)\./.test(op)) {
    actor = sessao_(tabela_(p, "usuarios"), req.actorSub);
    exigir_(
      permitido_(actor.perfil, op) &&
        (!req.requestedAction || permitido_(actor.perfil, req.requestedAction)),
      "Seu perfil não permite esta operação.",
      "DENIED",
    );
  }
  if (op === "board.read") return lerBoard_(p);
  if (op === "cache.refresh") return { revision: invalidarCache_() };
  if (op.startsWith("kanban.")) return kanban_(p, req, writes, actor);
  if (op === "backup.import") return importar_(p, req, writes);
  if (/^usuarios\.(list|create|update)$/.test(op))
    return gerenciarUsuarios_(tabela_(p, "usuarios"), req, writes);
  if (/^listas\.(add|rename|remove|period)$/.test(op))
    return alterarLista_(p, req, writes);
  if (op === "config.save") {
    exigir_(
      Number.isInteger(req.diasAlerta) &&
        req.diasAlerta >= 0 &&
        req.diasAlerta <= 365,
      "Dias de alerta inválidos.",
    );
    const { aba, rows } = linhas_(p, "Configuração", ["Campo", "Valor"]);
    const i = rows.findIndex((r) => r[0] === "diasAlerta");
    exigir_(i >= 0, "Configuração diasAlerta ausente.");
    escrever_(writes, aba, i + 2, 2, [[req.diasAlerta]]);
    return { diasAlerta: req.diasAlerta };
  }
  const match = /^(clientes|demandas)\.(create|update|delete|move)$/.exec(op);
  exigir_(
    match && (match[2] !== "move" || match[1] === "demandas"),
    "Ação inválida.",
  );
  const [, grupo, cmd] = match;
  const t = tabela_(p, grupo);
  if (cmd === "create") {
    const r = registro_(t, req.record);
    validar_(grupo, r);
    const prev = t.itens.find((x) => x.value.id === r.id);
    if (prev && versao_(prev.value) === versao_(r)) return saida_(r);
    if (grupo === "demandas" && req.actorSub) {
      const listas = listas_(p);
      const pendente = listas.statusBase.Pendente || "Pendente";
      exigir_(listas.status.includes(pendente), "Status de backlog indisponível. Configure Pendente nos parâmetros.", "CONFIG");
      exigir_(r.status === pendente, "Novas demandas devem começar no backlog.");
    }
    exigir_(
      !prev && !colisao_(grupo, t.itens, r),
      "Registro já existe ou tem chave em conflito.",
      "CONFLICT",
    );
    if (req.actorSub) validarReferencias_(p, grupo, r, {});
    gravar_(writes, t, t.aba.getLastRow() + 1, [r]);
    return saida_(r);
  }
  const item = itemVersionado_(t, req);
  if (cmd === "delete") {
    if (grupo === "clientes") {
      const c = item.value;
      exigir_(
        !tabela_(p, "demandas").itens.some(
          ({ value: d }) =>
            d.cliente === c.nome ||
            (chaveCnpj_(c.cnpj) && chaveCnpj_(c.cnpj) === chaveCnpj_(d.cnpj)),
        ),
        "Há demandas vinculadas a este cliente.",
      );
    }
    remover_(writes, t.aba, item.row);
    return { id: req.id };
  }
  if (cmd === "move")
    exigir_(listas_(p).status.includes(req.status), "Status inválido.");
  const patch = cmd === "move" ? { status: req.status } : req.record;
  exigir_(
    patch && typeof patch === "object" && !Array.isArray(patch),
    "Dados inválidos.",
  );
  const r = registro_(t, { ...item.value, ...patch, id: req.id });
  validar_(grupo, r);
  exigir_(!colisao_(grupo, t.itens, r), "Chave em conflito.", "CONFLICT");
  if (req.actorSub) validarReferencias_(p, grupo, r, item.value);
  if (grupo === "clientes" && r.nome !== item.value.nome) {
    const dt = tabela_(p, "demandas");
    for (const d of dt.itens.filter((x) => x.value.cliente === item.value.nome))
      gravar_(writes, dt, d.row, [{ ...d.value, cliente: r.nome }]);
  }
  gravar_(writes, t, item.row, [r]);
  return saida_(r);
}
function validarReferencias_(p, grupo, r, antigo) {
  const listas = listas_(p);
  const campos =
    grupo === "clientes"
      ? { responsavel: "responsaveis" }
      : {
          obrigacao: "obrigacoes",
          status: "status",
          prioridade: "prioridades",
          responsavel: "responsaveis",
        };
  for (const [k, lista] of Object.entries(campos)) {
    if (r[k] && r[k] !== antigo[k])
      exigir_(
        listas[lista].includes(r[k]),
        "Opção de lista indisponível. Recarregue o board.",
        "CONFLICT",
      );
  }
  if (grupo === "demandas" && r.cliente !== antigo.cliente)
    exigir_(
      tabela_(p, "clientes").itens.some((x) => x.value.nome === r.cliente),
      "Cliente indisponível. Recarregue o board.",
      "CONFLICT",
    );
  if (grupo === "clientes" && r.nome !== antigo.nome)
    exigir_(
      !tabela_(p, "clientes").itens.some(
        (x) => x.value.id !== r.id && x.value.nome === r.nome,
      ),
      "Nome de cliente já cadastrado.",
      "CONFLICT",
    );
}
function alterarLista_(p, req, writes) {
  const { aba, rows } = linhas_(p, "Listas", [
    "Lista",
    "Chave ou ordem",
    "Valor",
  ]);
  const { list, value, period, newValue } = req;
  exigir_(
    LISTAS.includes(list) &&
      typeof value === "string" &&
      value.trim() === value &&
      value.length > 0 &&
      value.length <= 250,
    "Item inválido.",
  );
  const index = rows.findIndex((r) => r[0] === list && r[2] === value);
  const pr = rows.findIndex((r) => r[0] === "periodicidades" && r[1] === value);
  const etapas = list === "status" && p.getSheetByName(KANBAN.etapas[0])
    ? tabela_(p, "etapas") : null;
  const additions = [];
  const removals = [];
  const put = (index, data) => {
    if (index < 0) additions.push(data);
    else escrever_(writes, aba, index + 2, 1, [data]);
  };
  if (req.action === "listas.add") {
    exigir_(index < 0, "Este item já existe na lista.", "CONFLICT");
    if (etapas) {
      exigir_(!etapas.itens.some((x) => x.value.nome.toLowerCase() === value.toLowerCase()), "Etapa já cadastrada.", "CONFLICT");
      const id = req.stageId || Utilities.getUuid();
      exigir_(!etapas.itens.some((x) => x.value.id === id), "ID de etapa já cadastrado.", "CONFLICT");
      gravar_(writes, etapas, etapas.aba.getLastRow() + 1, [{ id, nome: value }]);
    }
    put(-1, [
      list,
      String(rows.filter((r) => r[0] === list).length + 1),
      value,
    ]);
    if (list === "obrigacoes") {
      exigir_(PERIODOS.includes(period || "Mensal"), "Periodicidade inválida.");
      put(pr, ["periodicidades", value, period || "Mensal"]);
    }
  } else {
    exigir_(index >= 0, "Item alterado. Recarregue o board.", "CONFLICT");
    if (req.action === "listas.period") {
      exigir_(
        list === "obrigacoes" && PERIODOS.includes(period),
        "Periodicidade inválida.",
      );
      put(pr, ["periodicidades", value, period]);
    } else {
      const rename = req.action === "listas.rename";
      if (list === "status" && !rename) {
        const pending = listas_(p).statusBase.Pendente || "Pendente";
        exigir_(value !== pending, "A etapa de backlog não pode ser removida.");
        exigir_(rows.filter((r) => r[0] === "status" && r[2]).length > 1, "Mantenha pelo menos um status.");
      }
      if (rename) {
        exigir_(
          typeof newValue === "string" &&
            newValue.trim() === newValue &&
            newValue.length > 0 &&
            newValue.length <= 250 &&
            !rows.some((r) => r[0] === list && r[2] === newValue),
          "Novo nome inválido ou já cadastrado.",
        );
        put(index, [list, rows[index][1], newValue]);
      } else removals.push(index);
      if (etapas) {
        const stage = etapas.itens.find((x) => x.value.nome === value);
        exigir_(stage, "Etapas do Kanban desatualizadas. Execute prepararKanban no Apps Script.", "CONFIG");
        if (rename) {
          exigir_(!etapas.itens.some((x) => x.value.id !== stage.value.id && x.value.nome.toLowerCase() === newValue.toLowerCase()),
            "Nome de etapa já cadastrado.");
          gravar_(writes, etapas, stage.row, [{ ...stage.value, nome: newValue }]);
        } else {
          const tarefas = tabela_(p, "tarefas");
          exigir_(!tarefas.itens.some((x) => x.value.etapa === stage.value.id),
            "Este status está em uso no Kanban. Movimente as tarefas antes de remover.");
          remover_(writes, etapas.aba, stage.row);
        }
      }
      const field = {
        obrigacoes: "obrigacao",
        prioridades: "prioridade",
        responsaveis: "responsavel",
        status: "status",
      }[list];
      for (const group of list === "responsaveis"
        ? ["clientes", "demandas"]
        : ["demandas"]) {
        const t = tabela_(p, group);
        const matches = t.itens.filter((x) => x.value[field] === value);
        exigir_(
          rename || !matches.length,
          "Este item está em uso. Reatribua os registros antes de remover.",
        );
        for (const item of matches)
          gravar_(writes, t, item.row, [{ ...item.value, [field]: newValue }]);
      }
      if (list === "obrigacoes") {
        const dest = rows.findIndex(
          (r) => r[0] === "periodicidades" && r[1] === newValue,
        );
        if (rename) {
          put(dest >= 0 ? dest : pr, [
            "periodicidades",
            newValue,
            pr >= 0 ? rows[pr][2] : "Mensal",
          ]);
          if (dest >= 0 && pr >= 0 && dest !== pr) removals.push(pr);
        } else if (pr >= 0) removals.push(pr);
      }
      if (list === "status") {
        const alias = rows.findIndex(
          (r) => r[0] === "statusBase" && r[2] === value,
        );
        if (rename && (alias >= 0 || STATUS_BASE.includes(value)))
          put(alias, [
            "statusBase",
            alias >= 0 ? rows[alias][1] : value,
            newValue,
          ]);
        if (!rename && alias >= 0) removals.push(alias);
      }
    }
  }
  escrever_(writes, aba, aba.getLastRow() + 1, 1, additions);
  removals.sort((a, b) => b - a).forEach((i) => remover_(writes, aba, i + 2));
  return { salvo: true };
}
function importar_(p, req, writes) {
  exigir_(req.backup && typeof req.backup === "object", "Backup inválido.");
  const grupos = Object.keys(TABELAS).filter((g) =>
    Object.prototype.hasOwnProperty.call(req.backup, g),
  );
  exigir_(grupos.length, "O backup deve conter clientes ou demandas.");
  const resumo = {};
  const planos = [];
  for (const grupo of grupos) {
    const t = tabela_(p, grupo);
    const lote = req.backup[grupo];
    exigir_(
      Array.isArray(lote) && lote.length <= 1000,
      "Lote inválido ou acima de 1.000 registros.",
    );
    const vistos = t.itens.slice(),
      novos = [];
    const report = { novos: [], duplicados: [], conflitantes: [] };
    lote.forEach((entrada, i) => {
      try {
        const value = registro_(t, entrada);
        validar_(grupo, value);
        const anterior = vistos.find((x) => x.value.id === value.id);
        const detalhe = { linha: i + 1, id: value.id };
        if (anterior && versao_(anterior.value) === versao_(value))
          report.duplicados.push(detalhe);
        else if (anterior || colisao_(grupo, vistos, value))
          report.conflitantes.push({
            ...detalhe,
            motivo: "Chave existente com dados diferentes.",
          });
        else {
          vistos.push({ value });
          novos.push(value);
          report.novos.push(detalhe);
        }
      } catch (err) {
        if (err.name !== "ErroBoard") throw err;
        report.conflitantes.push({ linha: i + 1, motivo: err.message });
      }
    });
    resumo[grupo] = report;
    planos.push({ t, novos });
  }
  const previewVersion = versao_({ backup: req.backup, resumo });
  if (req.apply === true) {
    if (req.previewVersion)
      exigir_(
        req.previewVersion === previewVersion,
        "A prévia mudou. Revise o backup novamente.",
        "CONFLICT",
      );
    for (const { t, novos } of planos)
      gravar_(writes, t, t.aba.getLastRow() + 1, novos);
  }
  return { aplicado: req.apply === true, ...resumo, previewVersion };
}
