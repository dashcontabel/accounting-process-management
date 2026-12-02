"use client";
import { useState, type FormEvent } from "react";
import {
  clientFields,
  demandFields,
  calendarLink,
  todayISO,
  type Board,
  type Group,
  type Demanda,
} from "@/lib/model";
import { Modal, Field, Select, Icon } from "./ui";
import { ApiError, message, type Run } from "./api";

type Draft = Record<string, string>;
export const labels: Record<string, string> = {
  numero: "Nº",
  codigo: "Código",
  nome: "Razão Social / Nome do Cliente",
  cnpj: "CNPJ / CPF",
  tipo: "Tipo de Entidade",
  regime: "Regime Tributário",
  responsavel: "Responsável",
  email: "E-mail",
  telefone: "Telefone / WhatsApp",
  status: "Status",
  observacoes: "Observações",
  cliente: "Cliente",
  obrigacao: "Obrigação",
  competencia: "Competência",
  dtSolicitacao: "DT Solicitação",
  vencimento: "Vencimento Oficial",
  prazoEntrega: "Prazo de Entrega",
  prioridade: "Prioridade",
};
function initial(board: Board, group: Group): Draft {
  const id = crypto.randomUUID();
  const next = (nums: number[]) =>
    Math.max(0, ...nums.filter(Number.isFinite)) + 1;
  if (group === "clientes")
    return {
      ...Object.fromEntries(clientFields.map((k) => [k, ""])),
      id,
      codigo:
        "CLI-" +
        String(
          next(
            board.clientes.map((c) => Number(c.codigo.replace(/^CLI-/i, ""))),
          ),
        ).padStart(3, "0"),
      status: "Ativo",
    };
  return {
    ...Object.fromEntries(demandFields.map((k) => [k, ""])),
    id,
    numero: String(next(board.demandas.map((d) => Number(d.numero)))).padStart(
      4,
      "0",
    ),
    dtSolicitacao: todayISO(),
    status: board.listas.statusBase?.Pendente || "Pendente",
    prioridade:
      board.listas.prioridades.find(
        (v) => v.toLocaleLowerCase("pt-BR") === "média",
      ) ||
      board.listas.prioridades[0] ||
      "",
  };
}
export function Editor({
  board,
  group,
  record,
  initialVersion,
  run,
  close,
}: {
  board: Board;
  group: Group;
  record?: Draft;
  initialVersion?: string;
  run: Run;
  close: () => void;
}) {
  const [base, setBase] = useState(record);
  const [version, setVersion] = useState(initialVersion);
  const [savedEvent, setSavedEvent] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(
    () => record || initial(board, group),
  );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [conflict, setConflict] = useState(false);
  const isClient = group === "clientes";
  const title = record
    ? isClient
      ? "Editar Cliente · " + draft.codigo
      : "Editar Demanda #" + draft.numero
    : isClient
      ? "Cadastrar Novo Cliente"
      : "Cadastrar Nova Demanda";
  const latest: Draft | undefined = board[group].find((r) => r.id === draft.id);
  const fields = isClient
    ? [
        ["codigo", "nome"],
        ["cnpj", "tipo"],
        ["regime", "responsavel"],
        ["email", "telefone"],
        ["status", "observacoes"],
      ]
    : [
        ["cliente", "cnpj"],
        ["obrigacao", "competencia"],
        ["dtSolicitacao", "vencimento", "prazoEntrega"],
        ["status", "prioridade", "responsavel"],
        ["observacoes"],
      ];
  const required = isClient
    ? ["codigo", "nome", "status"]
    : [
        "cliente",
        "obrigacao",
        "dtSolicitacao",
        "vencimento",
        "status",
        "prioridade",
      ];
  const lists: Record<string, string[]> = {
    cliente: board.clientes
      .map((c) => c.nome)
      .sort((a, b) => a.localeCompare(b, "pt-BR")),
    obrigacao: board.listas.obrigacoes,
    status: isClient ? ["Ativo", "Inativo"] : board.listas.status,
    prioridade: board.listas.prioridades,
    responsavel: board.listas.responsaveis,
    tipo: [
      ...new Set([
        ...(board.listas.tipos || []),
        "Empresa",
        "Condomínio",
        "Pessoa Física",
        "Outro",
      ]),
    ],
    regime: [
      ...new Set([
        ...(board.listas.regimes || []),
        "Simples Nacional",
        "Lucro Presumido",
        "Lucro Real",
        "Condomínio",
        "Isento",
        "Outro",
      ]),
    ],
  };
  const patch = () =>
    Object.fromEntries(
      Object.entries(draft).filter(([k, v]) => k !== "id" && v !== base?.[k]),
    );
  function field(k: string) {
    const set = (value: string) =>
      setDraft((v) => ({
        ...v,
        [k]: value,
        ...(k === "cliente"
          ? { cnpj: board.clientes.find((c) => c.nome === value)?.cnpj || "" }
          : {}),
      }));
    return (
      <Field key={k} label={labels[k] + (required.includes(k) ? " *" : "")}>
        {lists[k] ? (
          <Select
            options={lists[k]}
            value={draft[k]}
            onChange={set}
            required={required.includes(k)}
            disabled={!record && !isClient && k === "status"}
            empty="Selecione…"
          />
        ) : k === "observacoes" && !isClient ? (
          <textarea
            rows={3}
            className="form-control"
            maxLength={10000}
            value={draft[k]}
            onChange={(e) => set(e.target.value)}
          />
        ) : (
          <input
            className="form-control"
            required={required.includes(k)}
            type={
              ["dtSolicitacao", "vencimento", "prazoEntrega"].includes(k)
                ? "date"
                : k === "email"
                  ? "email"
                  : "text"
            }
            maxLength={10000}
            placeholder={k === "competencia" ? "MM/AAAA" : undefined}
            value={draft[k]}
            onChange={(e) => set(e.target.value)}
          />
        )}
      </Field>
    );
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || conflict) return;
    const agenda =
      (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
      "agenda";
    const link = agenda ? calendarLink(draft as Demanda) : null;
    let tab: Window | null = null;
    if (link) {
      tab = window.open("about:blank", "_blank");
      if (tab) tab.opener = null;
    }
    setBusy(true);
    setError("");
    try {
      if (!record || Object.keys(patch()).length)
        await run(
          record
            ? isClient
              ? "clientes.update"
              : "demandas.update"
            : isClient
              ? "clientes.create"
              : "demandas.create",
          record
            ? { id: draft.id, version, record: patch() }
            : { record: draft },
        );
      if (link && tab) tab.location.replace(link);
      if (link && !tab) {
        setSavedEvent(link);
        return;
      }
      close();
    } catch (e) {
      tab?.close();
      setError(message(e));
      if (e instanceof ApiError && e.status === 409 && record)
        setConflict(true);
    } finally {
      setBusy(false);
    }
  }
  function review() {
    if (!latest) return;
    setDraft({ ...latest, ...patch() });
    setBase(latest);
    setVersion(board.versions[group][draft.id]);
    setConflict(false);
    setError("");
  }
  if (savedEvent) {
    return (
      <Modal title="Demanda salva" close={close}>
        <div className="modal-body">
          <p>
            O navegador bloqueou a nova aba. Abra o evento para confirmar no
            Google Agenda.
          </p>
          <a
            className="btn-agenda"
            href={savedEvent}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir no Google Agenda
          </a>
        </div>
        <div className="modal-footer">
          <button className="btn-secondary" onClick={close}>
            Fechar
          </button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal
      title={title}
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <div className="modal-body">
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          {conflict && (
            <section className="conflict">
              <h3>Revisar versão atual</h3>
              {latest ? (
                <>
                  <p>Compare sua edição com os dados da planilha.</p>
                  <dl>
                    {Object.keys(draft)
                      .filter(
                        (k) =>
                          k !== "id" &&
                          (latest[k] !== base?.[k] || draft[k] !== base?.[k]),
                      )
                      .map((k) => (
                        <div key={k}>
                          <dt>{labels[k]}</dt>
                          <dd>
                            Planilha · {latest[k] || "—"}
                            <br />
                            Sua edição · {draft[k] || "—"}
                          </dd>
                        </div>
                      ))}
                  </dl>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={review}
                  >
                    Continuar a partir da versão atual
                  </button>
                </>
              ) : (
                <p>O registro foi excluído.</p>
              )}
            </section>
          )}
          {!isClient &&
            !record &&
            error &&
            board.demandas.some(
              (d) => d.numero === draft.numero && d.id !== draft.id,
            ) && (
              <div className="conflict">
                <p>Outra demanda já usa o número {draft.numero}.</p>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    const numero = initial(board, "demandas").numero;
                    setDraft({ ...draft, numero });
                    setError("");
                  }}
                >
                  Usar próximo número disponível
                </button>
              </div>
            )}
          {fields.map((row, i) => (
            <div key={i} className={"form-row modal-grid-" + row.length}>
              {row.map(field)}
            </div>
          ))}
        </div>
        <div className="modal-footer">
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={close}
          >
            Cancelar
          </button>
          {!isClient && (
            <button
              className="btn-action-primary agenda-button"
              value="agenda"
              disabled={busy || conflict}
            >
              <Icon name="calendar" />
              Salvar e adicionar ao Google Agenda
            </button>
          )}
          <button className="btn-action-primary" disabled={busy || conflict}>
            {busy
              ? "Salvando…"
              : isClient
                ? "Salvar Cliente"
                : "Salvar Demanda"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
