"use client";
import { useState } from "react";
import { type Board, listNames, periods, type ListName } from "@/lib/model";
import { Field, Select, Icon } from "./ui";
import type { Run } from "./api";
const titles = {
  obrigacoes: "Obrigações e Processos",
  status: "Status Operacionais",
  prioridades: "Prioridades",
  responsaveis: "Responsáveis Internos",
};
export function Settings({
  board,
  admin,
  run,
}: {
  board: Board;
  admin: boolean;
  run: Run;
}) {
  const [days, setDays] = useState(String(board.config.diasAlerta));
  return (
    <>
      <section className="settings-card">
        <h2>Regra de Alerta de Vencimento</h2>
        <p>
          Antecedência em dias corridos para destacar obrigações próximas do
          vencimento.
        </p>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            void run("config.save", { diasAlerta: Number(days) }).catch(
              () => {},
            );
          }}
        >
          <Field label="Dias de antecedência">
            <input
              className="form-control days"
              type="number"
              required
              min={0}
              max={365}
              value={days}
              readOnly={!admin}
              onChange={(e) => setDays(e.target.value)}
            />
          </Field>
          {admin && (
            <button className="btn-action-primary">Salvar Regra</button>
          )}
        </form>
      </section>
      <div className="lists-layout">
        {listNames.map((list) => (
          <ListCard
            key={list}
            board={board}
            list={list}
            admin={admin}
            run={run}
          />
        ))}
      </div>
    </>
  );
}
function ListCard({
  list,
  board,
  admin,
  run,
}: {
  list: ListName;
  board: Board;
  admin: boolean;
  run: Run;
}) {
  const [item, setItem] = useState(""),
    [period, setPeriod] = useState("Mensal");
  const values = board.listas[list];
  return (
    <section className="list-card">
      <h2 className="list-card-title">
        {titles[list]} <span className="tab-badge">{values.length}</span>
      </h2>
      <div className="list-items-box">
        {values.map((value) => (
          <div className="list-item-row" key={value}>
            <strong>{value}</strong>
            <div className="actions">
              {list === "obrigacoes" &&
                (admin ? (
                  <Select
                    label={"Periodicidade de " + value}
                    value={
                      board.listas.periodicidades[value] ||
                      (value === "Declarações" ? "Anual" : "Mensal")
                    }
                    options={periods}
                    onChange={(v) =>
                      void run("listas.period", {
                        list,
                        value,
                        period: v,
                      }).catch(() => {})
                    }
                  />
                ) : (
                  <span className="badge neutral">
                    {board.listas.periodicidades[value] || "—"}
                  </span>
                ))}
              {admin && (
                <>
                  <button
                    className="btn-action-sm"
                    aria-label={"Renomear " + value}
                    title="Renomear"
                    onClick={() => {
                      const newValue = prompt(
                        "Novo nome para " + value,
                        value,
                      )?.trim();
                      if (newValue && newValue !== value)
                        void run("listas.rename", {
                          list,
                          value,
                          newValue,
                        }).catch(() => {});
                    }}
                  >
                    <Icon name="edit" size={14} />
                  </button>
                  <button
                    className="btn-action-sm danger"
                    aria-label={"Remover " + value}
                    title="Remover"
                    onClick={() => {
                      if (confirm("Remover " + value + " desta lista?"))
                        void run("listas.remove", { list, value }).catch(
                          () => {},
                        );
                    }}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
        {!values.length && <p className="empty">Lista vazia</p>}
      </div>
      {admin && (
        <form
          className="list-add-box"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await run("listas.add", {
                list,
                value: item.trim(),
                ...(list === "obrigacoes" ? { period } : {}),
              });
              setItem("");
            } catch {}
          }}
        >
          <input
            aria-label={"Novo item em " + titles[list]}
            className="form-control"
            placeholder="Novo item…"
            required
            maxLength={250}
            value={item}
            onChange={(e) => setItem(e.target.value)}
          />
          {list === "obrigacoes" && (
            <Select
              label="Periodicidade da nova obrigação"
              options={periods}
              value={period}
              onChange={setPeriod}
            />
          )}
          <button className="btn-action-primary">Adicionar</button>
        </form>
      )}
    </section>
  );
}
