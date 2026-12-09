/** Adaptador em memória para executar o próprio .gs sem acessar o Google. */
import vm from "node:vm";
import fs from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { clientFields, demandFields } from "../lib/model";
import { postScript } from "../lib/gateway";
export const testSecret = "local-only-sheet-service-fixture-secret-0000";
type Cell = { userEnteredValue: { stringValue: string } };
type Batch = {
  appendDimension?: { sheetId: number; length: number };
  deleteDimension?: {
    range: { sheetId: number; startIndex: number; endIndex: number };
  };
  updateCells?: {
    start: { sheetId: number; rowIndex: number; columnIndex: number };
    rows: { values: Cell[] }[];
  };
};
type Envelope = { ok: boolean; data?: unknown; error?: string; code?: string };
export function fixture() {
  const matrices: Record<string, string[][]> = {
    Clientes: [[...clientFields]],
    Demandas: [[...demandFields]],
    Listas: [
      ["Lista", "Chave ou ordem", "Valor"],
      ["obrigacoes", "1", "Apuração teste"],
      ["periodicidades", "Apuração teste", "Mensal"],
      ...[
        "Pendente",
        "Em Andamento",
        "Aguardando Cliente",
        "Concluído",
        "Cancelado",
      ].map((v, i) => ["status", String(i + 1), v]),
      ["prioridades", "1", "MÉDIA"],
      ["responsaveis", "1", "Equipe teste"],
    ],
    Configuração: [
      ["Campo", "Valor"],
      ["diasAlerta", "5"],
    ],
    Usuários: [
      ["id", "email", "googleSub", "perfil", "ativo"],
      ["u-adm", "admin@example.test", "admin-sub", "Administrador", "true"],
      ["u-op", "operador@example.test", "operador-sub", "Operador", "true"],
      ["u-le", "consulta@example.test", "consulta-sub", "Consulta", "true"],
    ],
    "Kanban Etapas": [
      ["id", "nome"],
      ["a-fazer", "Pendente"],
      ["em-andamento", "Em Andamento"],
      ["aguardando", "Aguardando Cliente"],
      ["concluido", "Concluído"],
      ["cancelado", "Cancelado"],
    ],
    "Kanban Tarefas": [["id", "titulo", "descricao", "etapa", "responsavel"]],
    "Kanban Registros": [["id", "cardType", "cardId", "tipo", "descricao", "autor", "criadoEm"]],
  };
  const sheets = Object.keys(matrices);
  const properties: Record<string, string> = { BOARD_API_SECRET: testSecret, BOARD_SPREADSHEET_ID: "local-test" };
  const calls: Record<string, number> = {};
  const cache = new Map<string, string>();
  const triggers: { handler: string; source: string; event: string }[] = [];
  let failInvalidation = false;
  const limits = sheets.map(() => 1000);
  let writes = 0;
  function batch({ requests }: { requests: Batch[] }) {
    const next = structuredClone(matrices);
    for (const req of requests) {
      if (req.appendDimension) {
        limits[req.appendDimension.sheetId] += req.appendDimension.length;
        continue;
      }
      if (req.deleteDimension) {
        const r = req.deleteDimension.range;
        next[sheets[r.sheetId]].splice(r.startIndex, r.endIndex - r.startIndex);
        continue;
      }
      const op = req.updateCells!;
      const { sheetId, rowIndex, columnIndex } = op.start;
      op.rows.forEach((r, i) => {
        const sheet = next[sheets[sheetId]];
        const row = (sheet[rowIndex + i] ||= []);
        r.values.forEach((cell, j) => {
          row[columnIndex + j] = cell.userEnteredValue.stringValue;
        });
      });
    }
    Object.assign(matrices, next);
    writes++;
  }
  function sheet(name: string) {
    const sheetId = sheets.indexOf(name);
    if (sheetId < 0) return null;
    return {
      getSheetId: () => sheetId,
      getLastRow: () => matrices[name].length,
      getMaxRows: () => limits[sheetId],
      getDataRange: () => ({
        getDisplayValues: () => structuredClone(matrices[name]),
      }),
    };
  }
  const book = { getSheetByName: sheet, getId: () => "local-test" };
  const ctx = vm.createContext({
    CacheService: { getScriptCache: () => ({
      get: (key: string) => cache.get(key) ?? null,
      put: (key: string, value: string) => cache.set(key, value),
    }) },
    SpreadsheetApp: { openById: () => book },
    Sheets: { Spreadsheets: { batchUpdate: batch } },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key: string) => properties[key] || null,
        setProperty: (key: string, value: string) => {
          if (failInvalidation && key === "BOARD_CACHE_REVISION") {
            failInvalidation = false;
            throw new Error("Falha na propriedade de revisão");
          }
          properties[key] = value;
        },
      }),
    },
    ScriptApp: {
      EventType: { ON_EDIT: "edit", ON_CHANGE: "change" },
      getProjectTriggers: () => triggers.map((t) => ({
        getHandlerFunction: () => t.handler,
        getTriggerSourceId: () => t.source,
        getEventType: () => t.event,
      })),
      newTrigger: (handler: string) => ({
        forSpreadsheet: (source: { getId: () => string }) => ({
          onEdit: () => ({ create: () => triggers.push({ handler, source: source.getId(), event: "edit" }) }),
          onChange: () => ({ create: () => triggers.push({ handler, source: source.getId(), event: "change" }) }),
        }),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        waitLock: () => {},
        hasLock: () => true,
        releaseLock: () => {},
      }),
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (s: string) => ({ setMimeType: () => s }),
    },
    Utilities: {
      getUuid: randomUUID,
      DigestAlgorithm: { SHA_256: "sha256" },
      Charset: { UTF_8: "utf8" },
      computeDigest: (_: string, s: string) =>
        createHash("sha256").update(s).digest(),
      base64EncodeWebSafe: (b: Buffer) =>
        b.toString("base64").replaceAll("+", "-").replaceAll("/", "_"),
    },
  });
  vm.runInContext(
    fs.readFileSync("apps-script/Barros-e-Sa-Apps-Script.gs", "utf8"),
    ctx,
  );
  function raw(body: object): Envelope {
    if ("action" in body && typeof body.action === "string")
      calls[body.action] = (calls[body.action] || 0) + 1;
    return JSON.parse(
      ctx.doPost({ postData: { contents: JSON.stringify(body) } }),
    );
  }
  return {
    raw,
    prepararKanban: () => ctx.prepararKanban(),
    prepararCache: () => ctx.prepararCache(),
    invalidarCachePlanilha: () => ctx.invalidarCachePlanilha(),
    failNextInvalidation: () => { failInvalidation = true; },
    triggers,
    calls,
    matrices,
    writes: () => writes,
    call: (action: string, data: object) =>
      postScript(
        "http://fixture.invalid/exec",
        testSecret,
        action,
        data,
        async (_url, opt) => Response.json(raw(JSON.parse(String(opt?.body)))),
      ),
  };
}
export const client = {
  id: "00001",
  codigo: "000012",
  nome: "Empresa de Teste",
  cnpj: "00123456000178",
  tipo: "Empresa",
  regime: "",
  responsavel: "Equipe teste",
  email: "",
  telefone: "008511111111",
  status: "Ativo",
  observacoes: "=texto literal",
};
export const demand = {
  id: "00002",
  numero: "0007",
  cliente: client.nome,
  cnpj: client.cnpj,
  obrigacao: "Apuração teste",
  competencia: "01/2026",
  dtSolicitacao: "2026-01-01",
  vencimento: "2026-12-31",
  prazoEntrega: "",
  status: "Pendente",
  prioridade: "MÉDIA",
  responsavel: "Equipe teste",
  observacoes: "Teste de integração",
};
