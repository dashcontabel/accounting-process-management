import { z } from "zod";
import {
  clientFields,
  demandFields,
  roles,
  periods,
  listNames,
  type Action,
} from "./model";

const text = z.string().max(10000);
const required = text.refine((s) => !!s.trim(), "Campo obrigatório.");
const id = required.refine((s) => s === s.trim(), "ID inválido.");
const version = z.string().min(1).max(256);
const name = z.string().trim().min(1).max(250);
const date = z.iso.date();
const client = z.strictObject({
  ...fields(clientFields),
  id,
  nome: required,
  codigo: required,
  status: z.enum(["Ativo", "Inativo"]),
  email: z.union([z.email(), z.literal("")]).optional(),
});
const demand = z.strictObject({
  ...fields(demandFields),
  id,
  numero: required,
  cliente: required,
  obrigacao: required,
  dtSolicitacao: date,
  vencimento: date,
  prazoEntrega: z.union([date, z.literal("")]).optional(),
  status: required,
  prioridade: required,
});
function fields<K extends string>(keys: readonly K[]) {
  return Object.fromEntries(keys.map((k) => [k, text.optional()])) as Record<
    K,
    z.ZodOptional<typeof text>
  >;
}
function subject<T extends z.ZodRawShape>(shape: T) {
  return z.strictObject({ id, version, ...shape });
}
const change = (obj: object) => Object.keys(obj).length > 0;
const list = z.enum(listNames);
const backupData = z
  .strictObject({
    clientes: z
      .array(z.strictObject(fields(clientFields)))
      .max(1000)
      .optional(),
    demandas: z
      .array(z.strictObject(fields(demandFields)))
      .max(1000)
      .optional(),
  })
  .refine((x) => !!x.clientes || !!x.demandas, "Informe clientes ou demandas.");
const memberFields = {
  email: z.email().trim().toLowerCase(),
  perfil: z.enum(roles),
  ativo: z.boolean(),
};
const inspect = z.strictObject({});
export const payloads = {
  "session.read": inspect,
  "snapshot.read": inspect,
  "cache.refresh": inspect,
  "board.read": inspect,
  "backup.export": inspect,
  "usuarios.list": inspect,
  "clientes.create": z.strictObject({ record: client }),
  "demandas.create": z.strictObject({ record: demand }),
  "clientes.update": subject({
    record: client.omit({ id: true }).partial().refine(change),
  }),
  "demandas.update": subject({
    record: demand.omit({ id: true }).partial().refine(change),
  }),
  "clientes.delete": subject({}),
  "demandas.delete": subject({}),
  "demandas.move": subject({ status: name }),
  "config.save": z.strictObject({
    diasAlerta: z.number().int().min(0).max(365),
  }),
  "listas.add": z.strictObject({
    list,
    value: name,
    period: z.enum(periods).optional(),
  }),
  "listas.rename": z.strictObject({ list, value: name, newValue: name }),
  "listas.remove": z.strictObject({ list, value: name }),
  "listas.period": z.strictObject({
    list: z.literal("obrigacoes"),
    value: name,
    period: z.enum(periods),
  }),
  "backup.import": z
    .strictObject({
      backup: backupData,
      apply: z.boolean(),
      previewVersion: version.optional(),
    })
    .refine(
      (x) => !x.apply || !!x.previewVersion,
      "Faça a prévia antes da confirmação.",
    ),
  "usuarios.create": z.strictObject({
    record: z.strictObject({ id, ...memberFields, password: z.string().min(12).max(128).optional() }),
  }),
  "usuarios.update": subject({
    record: z.strictObject({ perfil: z.enum(roles), ativo: z.boolean(), password: z.union([z.string().min(12).max(128), z.null()]).optional() }),
  }),
  "kanban.read": inspect,
  "kanban.registro.create": z.strictObject({
    id,
    cardType: z.enum(["tarefa", "demanda"]),
    cardId: id,
    tipo: z.enum(["Erro", "Apontamento"]),
    descricao: z.string().trim().min(1).max(3000),
  }),
  "kanban.tarefa.create": z.strictObject({
    record: z.strictObject({ id, titulo: name, descricao: text, etapa: id, responsavel: text }),
  }),
  "kanban.tarefa.update": subject({
    record: z.strictObject({ titulo: name, descricao: text, responsavel: text }),
  }),
  "kanban.tarefa.move": subject({ etapa: id }),
  "kanban.tarefa.delete": subject({}),
  "kanban.demanda.move": subject({ status: name }),
  "kanban.etapa.create": z.strictObject({ id, nome: name }),
  "kanban.etapa.rename": subject({ nome: name }),
  "kanban.etapa.delete": subject({}),
  "kanban.etapa.move": subject({ direction: z.enum(["up", "down"]), neighborId: id, neighborVersion: version }),
} satisfies Record<Action, z.ZodType>;
const stringMap = z.record(z.string(), z.string());
const keys = (names: readonly string[]) =>
  Object.fromEntries(names.map((k) => [k, text])) as Record<
    string,
    typeof text
  >;
export const boardResponse = z.object({
  clientes: z.array(z.object(keys(clientFields))),
  demandas: z.array(z.object(keys(demandFields))),
  listas: z.object({
    obrigacoes: z.array(text),
    status: z.array(text),
    prioridades: z.array(text),
    responsaveis: z.array(text),
    periodicidades: stringMap,
    statusBase: stringMap.optional(),
    tipos: z.array(text).optional(),
    regimes: z.array(text).optional(),
  }),
  config: z.object({ diasAlerta: z.number().int().min(0).max(365) }),
  versions: z.object({ clientes: stringMap, demandas: stringMap }),
});
export const memberResponse = z.object({
  id,
  email: z.email(),
  googleSub: text,
  perfil: z.enum(roles),
  ativo: z.boolean(),
});
export const sessionMemberResponse = memberResponse.extend({ revision: z.string().min(1).max(256) });
export const membersResponse = z.array(memberResponse.extend({ version, hasPassword: z.boolean().optional() }));
export const kanbanResponse = z.object({
  registros: z.array(z.object({
    id, cardType: z.enum(["tarefa", "demanda"]), cardId: id,
    tipo: z.enum(["Erro", "Apontamento"]), descricao: text, autor: z.email(), criadoEm: z.iso.datetime(),
  })).optional(),
  etapas: z.array(z.object({ id, nome: name, version })),
  tarefas: z.array(z.object({ id, titulo: name, descricao: text, etapa: id, responsavel: text, version })),
  responsaveis: z.array(z.object({ id, email: z.email() })),
});
