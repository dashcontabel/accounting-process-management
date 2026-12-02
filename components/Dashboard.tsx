"use client";
import { useState } from "react";
import {
  type Board,
  deadline,
  finished,
  statusIs,
  dateBR,
  calendarLink,
} from "@/lib/model";
import { Select, GridTable, Empty, Agenda, Icon } from "./ui";
export function Dashboard({ board }: { board: Board }) {
  const [owner, setOwner] = useState("");
  const { demandas, clientes, listas, config } = board;
  const counts = (base: string) =>
    demandas.filter((d) => statusIs(board, d.status, base)).length;
  const kpis = [
    ["Total de Demandas", demandas.length, "primary"],
    ...[
      ["Pendentes", "Pendente", "info"],
      ["Em Andamento", "Em Andamento", "purple"],
      ["Aguardando Cliente", "Aguardando Cliente", ""],
      ["Concluídas", "Concluído", "success"],
    ].map(([label, status, color]) => [
      listas.statusBase?.[status] || label,
      counts(status),
      color,
    ]),
    [
      "Atrasadas",
      demandas.filter((d) => deadline(board, d).style === "atrasado").length,
      "danger",
    ],
    [
      "Vencem em até " + config.diasAlerta + " dias",
      demandas.filter((d) => deadline(board, d).style === "alerta2d").length,
      "warning",
    ],
    [
      "Clientes Ativos",
      clientes.filter((c) => c.status === "Ativo").length,
      "primary",
    ],
  ];
  const owners = listas.responsaveis
    .map((nome) => ({
      nome,
      items: demandas.filter((d) => d.responsavel === nome),
    }))
    .sort(
      (a, b) =>
        b.items.length - a.items.length ||
        a.nome.localeCompare(b.nome, "pt-BR"),
    );
  const selected = demandas
    .filter((d) => d.responsavel === owner)
    .sort((a, b) =>
      (a.vencimento || "9999").localeCompare(b.vencimento || "9999"),
    );
  const eventLinks = selected
    .filter((d) => !finished(board, d.status))
    .map(calendarLink)
    .filter((v): v is string => !!v);
  const obligations = listas.obrigacoes
    .map((name) => ({
      name,
      items: demandas.filter((d) => d.obrigacao === name),
    }))
    .sort((a, b) => b.items.length - a.items.length);
  return (
    <>
      <div className="kpi-grid">
        {kpis.map(([label, value, color], i) => (
          <div key={i} className={"kpi-card kpi-" + color}>
            <div className="kpi-title">{label}</div>
            <div className="kpi-number">{value}</div>
          </div>
        ))}
      </div>
      <section>
        <div className="section-line">
          <h2>Demandas por Responsável</h2>
          <label className="owner-filter">
            Filtrar demandas por responsável{" "}
            <Select
              value={owner}
              options={listas.responsaveis}
              onChange={setOwner}
              empty="Todos"
            />
          </label>
        </div>
        <div className="kpi-grid owners">
          {owners.map(({ nome, items }) => (
            <div key={nome} className="kpi-card kpi-primary">
              <h3>
                <Icon name="user" /> {nome}
              </h3>
              <div className="owner-stats">
                {[
                  ["Total", items.length],
                  [
                    "Pendentes",
                    items.filter((d) => !finished(board, d.status)).length,
                  ],
                  [
                    "Atrasadas",
                    items.filter((d) => deadline(board, d).style === "atrasado")
                      .length,
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <b
                      className={
                        label === "Atrasadas" && Number(value) > 0 ? "late" : ""
                      }
                    >
                      {value}
                    </b>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {!owners.length && (
            <p className="empty">
              Nenhum responsável cadastrado na aba Listas.
            </p>
          )}
        </div>
        {owner && (
          <>
            <div className="section-line">
              <h3>Demandas atribuídas a {owner}</h3>
              <div className="row">
                <button
                  className="btn-action-primary agenda-button"
                  disabled={!eventLinks.length}
                  onClick={() => {
                    if (
                      eventLinks.length <= 5 ||
                      confirm(
                        "Abrir " +
                          eventLinks.length +
                          " abas no Google Agenda?",
                      )
                    )
                      eventLinks.forEach((u) =>
                        window.open(u, "_blank", "noopener,noreferrer"),
                      );
                  }}
                >
                  <Icon name="calendar" />
                  Adicionar todas ao Google Agenda
                </button>
                <small>{selected.length} demanda(s)</small>
              </div>
            </div>
            <GridTable
              label="Demandas atribuídas"
              headers={[
                "Cliente",
                "Obrigação",
                "Vencimento",
                "Status",
                "Alerta",
                "Agenda",
              ]}
            >
              {selected.map((d) => (
                <tr key={d.id}>
                  <td>{d.cliente}</td>
                  <td>{d.obrigacao}</td>
                  <td>{dateBR(d.vencimento)}</td>
                  <td>{d.status}</td>
                  <td>
                    <span className={"badge badge-" + deadline(board, d).style}>
                      {deadline(board, d).label}
                    </span>
                  </td>
                  <td>
                    <Agenda d={d} />
                  </td>
                </tr>
              ))}
              {!selected.length && (
                <Empty cols={6}>Nenhuma demanda atribuída.</Empty>
              )}
            </GridTable>
          </>
        )}
      </section>
      <div className="summaries">
        <section>
          <h2>Resumo por Obrigação / Processo</h2>
          <GridTable
            label="Resumo por obrigação"
            headers={[
              "Obrigação",
              "Periodicidade",
              "Total Demandas",
              "Demandas Pendentes",
              "Concluídas",
            ]}
          >
            {obligations.map(({ name, items }) => (
              <tr key={name}>
                <td>
                  <strong>{name}</strong>
                </td>
                <td>
                  <span className="badge neutral">
                    {listas.periodicidades[name] || "—"}
                  </span>
                </td>
                <td className="num">{items.length}</td>
                <td className="num">
                  {items.filter((d) => !finished(board, d.status)).length}
                </td>
                <td className="num done">
                  {
                    items.filter((d) => statusIs(board, d.status, "Concluído"))
                      .length
                  }
                </td>
              </tr>
            ))}
            {!obligations.length && (
              <Empty cols={5}>Nenhuma obrigação cadastrada.</Empty>
            )}
          </GridTable>
        </section>
        <section>
          <h2>Resumo por Status Operacional</h2>
          <GridTable
            label="Resumo por status"
            headers={["Status", "Quantidade", "% do Total"]}
          >
            {listas.status.map((s) => {
              const n = demandas.filter((d) => d.status === s).length;
              return (
                <tr key={s}>
                  <td>
                    <strong>{s}</strong>
                  </td>
                  <td className="num">{n}</td>
                  <td className="num">
                    {(demandas.length
                      ? (100 * n) / demandas.length
                      : 0
                    ).toFixed(1)}
                    %
                  </td>
                </tr>
              );
            })}
            {!listas.status.length && (
              <Empty cols={3}>Nenhum status cadastrado.</Empty>
            )}
          </GridTable>
        </section>
      </div>
    </>
  );
}
