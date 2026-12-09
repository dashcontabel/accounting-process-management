export const clientFields = [
  "id",
  "codigo",
  "nome",
  "cnpj",
  "tipo",
  "regime",
  "responsavel",
  "email",
  "telefone",
  "status",
  "observacoes",
] as const;
export const demandFields = [
  "id",
  "numero",
  "cliente",
  "cnpj",
  "obrigacao",
  "competencia",
  "dtSolicitacao",
  "vencimento",
  "prazoEntrega",
  "status",
  "prioridade",
  "responsavel",
  "observacoes",
] as const;
export type Cliente = Record<(typeof clientFields)[number], string>;
export type Demanda = Record<(typeof demandFields)[number], string>;
export type Group = "clientes" | "demandas";
export const listNames = [
  "obrigacoes",
  "status",
  "prioridades",
  "responsaveis",
] as const;
export type ListName = (typeof listNames)[number];
export const periods = ["Mensal", "Trimestral", "Semestral", "Anual"] as const;
export const roles = ["Administrador", "Operador", "Consulta"] as const;
export type Role = (typeof roles)[number];
export interface Member {
  id: string;
  email: string;
  googleSub: string;
  perfil: Role;
  ativo: boolean;
}
export interface UserRow extends Member {
  hasPassword?: boolean;
  version: string;
}
export interface KanbanTask {
  id: string;
  titulo: string;
  descricao: string;
  etapa: string;
  responsavel: string;
  version: string;
}
export interface KanbanStage {
  id: string;
  nome: string;
  version: string;
}
export interface KanbanBoard {
  etapas: KanbanStage[];
  tarefas: KanbanTask[];
  responsaveis: { id: string; email: string }[];
  registros?: KanbanEntry[];
}
export interface KanbanEntry {
  id: string;
  cardType: "tarefa" | "demanda";
  cardId: string;
  tipo: "Erro" | "Apontamento";
  descricao: string;
  autor: string;
  criadoEm: string;
}
export interface Board {
  clientes: Cliente[];
  demandas: Demanda[];
  listas: Record<ListName, string[]> & {
    periodicidades: Record<string, string>;
    statusBase?: Record<string, string>;
    tipos?: string[];
    regimes?: string[];
  };
  config: { diasAlerta: number };
  versions: Record<Group, Record<string, string>>;
}
export type Detail = { linha: number; id?: string; motivo?: string };
export type Report = { aplicado: boolean; previewVersion?: string } & Partial<
  Record<Group, Record<"novos" | "duplicados" | "conflitantes", Detail[]>>
>;
export const actions = [
  "session.read",
  "snapshot.read",
  "cache.refresh",
  "board.read",
  "clientes.create",
  "clientes.update",
  "clientes.delete",
  "demandas.create",
  "demandas.update",
  "demandas.delete",
  "demandas.move",
  "config.save",
  "listas.add",
  "listas.rename",
  "listas.remove",
  "listas.period",
  "backup.import",
  "backup.export",
  "usuarios.list",
  "usuarios.create",
  "usuarios.update",
  "kanban.read",
  "kanban.registro.create",
  "kanban.tarefa.create",
  "kanban.tarefa.update",
  "kanban.tarefa.move",
  "kanban.tarefa.delete",
  "kanban.demanda.move",
  "kanban.etapa.create",
  "kanban.etapa.rename",
  "kanban.etapa.delete",
  "kanban.etapa.move",
] as const;
export type Action = (typeof actions)[number];
export function permitted(role: Role, action: Action) {
  return (
    role === "Administrador" ||
    action === "session.read" ||
    action === "snapshot.read" ||
    action === "cache.refresh" ||
    action === "board.read" ||
    [
      "kanban.read",
      "kanban.registro.create",
      "kanban.tarefa.create",
      "kanban.tarefa.update",
      "kanban.tarefa.move",
      "kanban.demanda.move",
    ].includes(action) ||
    (role === "Operador" &&
      [
        "clientes.create",
        "clientes.update",
        "demandas.create",
        "demandas.update",
        "demandas.move",
      ].includes(action))
  );
}
export function dateBR(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value.split("-").reverse().join("/")
    : value || "—";
}
export function todayISO(now = new Date()) {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}
export function statusIs(board: Board, status: string, base: string) {
  return status === (board.listas.statusBase?.[base] ?? base);
}
export function finished(board: Board, status: string) {
  return (
    statusIs(board, status, "Concluído") || statusIs(board, status, "Cancelado")
  );
}
export function deadline(board: Board, d: Demanda, today = todayISO()) {
  const days = Math.round(
    (Date.parse(d.vencimento) - Date.parse(today)) / 86400000,
  );
  if (finished(board, d.status))
    return {
      days: null,
      label: d.status.toLocaleUpperCase("pt-BR"),
      style: statusIs(board, d.status, "Concluído") ? "concluido" : "cancelado",
    };
  if (!Number.isFinite(days))
    return { days: null, label: "SEM VENCIMENTO", style: "cancelado" };
  if (days < 0) return { days, label: "ATRASADO", style: "atrasado" };
  if (days <= board.config.diasAlerta)
    return {
      days,
      label: "VENCE EM ATÉ " + board.config.diasAlerta + " DIAS",
      style: "alerta2d",
    };
  return { days, label: "EM DIA", style: "emdia" };
}
export function calendarLink(d: Demanda) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.vencimento)) return null;
  const end = new Date(d.vencimento + "T00:00:00Z");
  if (!Number.isFinite(+end)) return null;
  end.setUTCDate(end.getUTCDate() + 1);
  const dates = (
    d.vencimento +
    "/" +
    end.toISOString().slice(0, 10)
  ).replaceAll("-", "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: "[" + d.obrigacao + "] - [" + d.cliente + "]",
    dates,
    details:
      "Demanda: " +
      d.obrigacao +
      " | Cliente: " +
      d.cliente +
      " | Responsável: " +
      (d.responsavel || "-") +
      " | Vencimento: " +
      dateBR(d.vencimento) +
      " | Status: " +
      d.status +
      " | Sistema de Gestão Barros e Sá",
  });
  return "https://calendar.google.com/calendar/render?" + params;
}
export function sameClient(c: Cliente, d: Demanda) {
  const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (
    c.nome === d.cliente ||
    Boolean(norm(c.cnpj) && norm(c.cnpj) === norm(d.cnpj))
  );
}
