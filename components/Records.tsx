"use client";
import { useState } from "react";
import {
  type Board,
  type Group,
  type Role,
  type Cliente,
  type Demanda,
  deadline,
  dateBR,
  finished,
  sameClient,
} from "@/lib/model";
import { Editor } from "./Editor";
import { Field, Select, GridTable, Empty, Icon, Agenda } from "./ui";
import type { Run } from "./api";

export function Records({
  board,
  group,
  role,
  run,
}: {
  board: Board;
  group: Group;
  role: Role;
  run: Run;
}) {
  const clients = group === "clientes",
    edit = role !== "Consulta",
    admin = role === "Administrador";
  const [form, setForm] = useState<{
    record?: Cliente | Demanda;
    version?: string;
  } | null>(null);
  const [filter, setFilter] = useState<Record<string, string>>({});
  const [order, setOrder] = useState({ key: "numero", desc: true });
  const rows = clients ? board.clientes : board.demandas;
  const change = (key: string, v: string) =>
    setFilter((f) => ({ ...f, [key]: v }));
  const filters = clients
    ? ([
        ["status", "Status Cliente", ["Ativo", "Inativo"]],
        [
          "tipo",
          "Tipo",
          Array.from(
            new Set([
              "Empresa",
              "Condomínio",
              "Pessoa Física",
              "Outro",
              ...board.clientes.map((c) => c.tipo).filter(Boolean),
            ]),
          ),
        ],
      ] as const)
    : ([
        ["cliente", "Cliente", board.clientes.map((c) => c.nome).sort()],
        ["obrigacao", "Obrigação", board.listas.obrigacoes],
        ["status", "Status", board.listas.status],
        ["prioridade", "Prioridade", board.listas.prioridades],
        ["responsavel", "Responsável", board.listas.responsaveis],
      ] as const);
  const search = (v: string) =>
    v
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR");
  const visible = rows.filter((row: Record<string, string>) => {
    const term = search(filter.q || "");
    const keys = clients
      ? [
          "codigo",
          "nome",
          "cnpj",
          "email",
          "responsavel",
          "telefone",
          "observacoes",
        ]
      : [
          "numero",
          "cliente",
          "cnpj",
          "obrigacao",
          "competencia",
          "responsavel",
          "observacoes",
        ];
    return (
      search(keys.map((k) => row[k] || "").join(" ")).includes(term) &&
      filters.every(([key]) => !filter[key] || row[key] === filter[key])
    );
  });
  function sortValue(d: Demanda) {
    if (order.key === "dias") return deadline(board, d).days ?? Infinity;
    if (order.key === "alerta") return deadline(board, d).label;
    return d[order.key as keyof Demanda];
  }
  if (!clients)
    (visible as Demanda[]).sort((a, b) => {
      const x = sortValue(a),
        y = sortValue(b);
      return (
        (order.desc ? -1 : 1) *
        (typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), "pt-BR", { numeric: true }))
      );
    });
  const sort = (key: string, title: string) => (
    <button
      className="sort"
      onClick={() =>
        setOrder({ key, desc: key === order.key ? !order.desc : false })
      }
    >
      {title}
      {key === order.key ? (order.desc ? " ▾" : " ▴") : ""}
    </button>
  );
  const headers = clients
    ? [
        "Código",
        "Razão Social / Cliente",
        "CNPJ / CPF",
        "Tipo",
        "Regime Tributário",
        "Responsável",
        "E-mail",
        "Telefone",
        "Processos",
        "Pendentes",
        "Status",
        "Observações",
        ...(edit ? ["Ações"] : []),
      ]
    : [
        sort("numero", "Nº"),
        sort("cliente", "Cliente"),
        "CNPJ/CPF",
        sort("obrigacao", "Obrigação"),
        "Competência",
        sort("dtSolicitacao", "DT Solicitação"),
        sort("vencimento", "Vencimento"),
        sort("prazoEntrega", "Prazo Entrega"),
        sort("status", "Status"),
        sort("prioridade", "Prioridade"),
        "Responsável",
        sort("dias", "Dias p/ Vencer"),
        sort("alerta", "Alerta"),
        "Observações",
        "Ações",
      ];
  const controls = (r: Cliente | Demanda) => (
    <div className="actions">
      {!clients && <Agenda d={r as Demanda} compact />}
      {edit && (
        <button
          className="btn-action-sm"
          aria-label={
            "Editar " + (clients ? (r as Cliente).nome : (r as Demanda).numero)
          }
          title="Editar"
          onClick={() =>
            setForm({ record: r, version: board.versions[group][r.id] })
          }
        >
          <Icon name="edit" size={14} />
        </button>
      )}
      {admin && (
        <button
          className="btn-action-sm danger"
          title="Excluir"
          aria-label={
            "Excluir " + (clients ? (r as Cliente).nome : (r as Demanda).numero)
          }
          onClick={() => {
            if (
              confirm(
                "Excluir " +
                  (clients
                    ? (r as Cliente).nome
                    : "a demanda #" + (r as Demanda).numero) +
                  "?",
              )
            )
              void run(clients ? "clientes.delete" : "demandas.delete", {
                id: r.id,
                version: board.versions[group][r.id],
              }).catch(() => {});
          }}
        >
          <Icon name="trash" size={14} />
        </button>
      )}
    </div>
  );
  return (
    <>
      <div className="filters-bar">
        <Field label={clients ? "Buscar Cliente" : "Buscar Demanda"}>
          <input
            className="form-control"
            placeholder={clients ? "Código, nome, CNPJ…" : "Nº, cliente, obs…"}
            value={filter.q || ""}
            onChange={(e) => change("q", e.target.value)}
          />
        </Field>
        {filters.map(([key, label, options]) => (
          <Field key={key} label={label}>
            <Select
              value={filter[key] || ""}
              onChange={(v) => change(key, v)}
              options={options}
              empty="Todos"
            />
          </Field>
        ))}
        <div className="row">
          <button className="btn-secondary" onClick={() => setFilter({})}>
            Limpar
          </button>
          {edit && (
            <button className="btn-action-primary" onClick={() => setForm({})}>
              <Icon name="plus" />
              {clients ? "Novo Cliente" : "Nova Demanda"}
            </button>
          )}
        </div>
      </div>
      <GridTable
        label={clients ? "Cadastro de Clientes" : "Controle Operacional"}
        headers={headers}
      >
        {clients
          ? (visible as Cliente[]).map((c) => {
              const ds = board.demandas.filter((d) => sameClient(c, d));
              return (
                <tr key={c.id}>
                  <td className="code">{c.codigo}</td>
                  <td>
                    <strong>{c.nome}</strong>
                  </td>
                  {[
                    c.cnpj,
                    c.tipo,
                    c.regime,
                    c.responsavel,
                    c.email,
                    c.telefone,
                  ].map((v, i) => (
                    <td key={i}>{v || "—"}</td>
                  ))}
                  <td className="num">{ds.length}</td>
                  <td className="num">
                    {ds.filter((d) => !finished(board, d.status)).length}
                  </td>
                  <td>
                    <span
                      className={
                        "badge badge-" +
                        (c.status === "Ativo" ? "ativo" : "inativo")
                      }
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="notes">{c.observacoes || "—"}</td>
                  {edit && <td>{controls(c)}</td>}
                </tr>
              );
            })
          : (visible as Demanda[]).map((d) => {
              const due = deadline(board, d);
              return (
                <tr key={d.id}>
                  <td className="code">#{d.numero}</td>
                  <td>
                    <strong>{d.cliente}</strong>
                  </td>
                  <td>{d.cnpj || "—"}</td>
                  <td>
                    <strong>{d.obrigacao}</strong>
                  </td>
                  <td>{d.competencia || "—"}</td>
                  {[d.dtSolicitacao, d.vencimento, d.prazoEntrega].map(
                    (v, i) => (
                      <td key={i}>{dateBR(v)}</td>
                    ),
                  )}
                  <td>
                    {edit ? (
                      <Select
                        label={"Status da demanda " + d.numero}
                        options={board.listas.status}
                        value={d.status}
                        onChange={(status) =>
                          void run("demandas.move", {
                            id: d.id,
                            version: board.versions.demandas[d.id],
                            status,
                          }).catch(() => {})
                        }
                      />
                    ) : (
                      d.status
                    )}
                  </td>
                  <td>
                    <span
                      className={
                        "badge badge-prio-" +
                        (d.prioridade.toUpperCase() === "ALTA"
                          ? "alta"
                          : d.prioridade.toUpperCase() === "MÉDIA"
                            ? "media"
                            : "baixa")
                      }
                    >
                      {d.prioridade || "—"}
                    </span>
                  </td>
                  <td>{d.responsavel || "—"}</td>
                  <td className="num">{due.days ?? "—"}</td>
                  <td>
                    <span className={"badge badge-" + due.style}>
                      {due.label}
                    </span>
                  </td>
                  <td className="notes">{d.observacoes || "—"}</td>
                  <td>{controls(d)}</td>
                </tr>
              );
            })}
        {!visible.length && (
          <Empty cols={headers.length}>
            {clients
              ? "Nenhum cliente encontrado."
              : "Nenhuma demanda encontrada."}
          </Empty>
        )}
      </GridTable>
      <p className="count">
        Total de {visible.length}{" "}
        {clients ? "cliente(s) listado(s)." : "demanda(s) listada(s)."}
      </p>
      {form && edit && (
        <Editor
          group={group}
          record={form.record}
          initialVersion={form.version}
          board={board}
          run={run}
          close={() => setForm(null)}
        />
      )}
    </>
  );
}
