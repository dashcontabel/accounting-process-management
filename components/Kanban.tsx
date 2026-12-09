"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dateBR, permitted, statusIs, type Action, type Board, type Demanda, type KanbanBoard, type KanbanEntry, type KanbanTask, type Role } from "@/lib/model";
import { ApiError, message, type Run } from "./api";
import { Field, Icon, Modal } from "./ui";

export function Kanban({ role, run, load, operational }: { role: Role; run: Run; load: () => Promise<KanbanBoard>; operational: Board }) {
  const admin = role === "Administrador";
  const [board, setBoard] = useState<KanbanBoard | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<KanbanTask | null>(null);
  const [entry, setEntry] = useState<(Pick<KanbanEntry, "id" | "cardType" | "cardId" | "tipo" | "descricao"> & { title: string }) | null>(null);
  const [stageName, setStageName] = useState("");
  const [stageId, setStageId] = useState(() => crypto.randomUUID());
  const sequence = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const data = await load();
      if (request === sequence.current) {
        setBoard(data);
        setError("");
      }
    } catch (e) {
      if (request === sequence.current) setError(message(e));
      throw e;
    }
  }, [load]);
  useEffect(() => {
    void refresh().catch(() => {});
    return () => { sequence.current++; };
  }, [refresh, operational]);

  async function change(action: Action, payload: object) {
    setBusy(true);
    setActionError("");
    try {
      await run(action, payload);
      await refresh();
      return true;
    } catch (e) {
      setActionError(message(e));
      if (e instanceof ApiError && e.status === 409)
        await refresh().catch(() => {});
      return false;
    } finally {
      setBusy(false);
    }
  }
  function move(task: KanbanTask, etapa: string) {
    if (busy || task.etapa === etapa) return;
    void change("kanban.tarefa.move", { id: task.id, version: task.version, etapa });
  }
  function moveDemand(demand: Demanda, status: string) {
    if (busy || demand.status === status) return;
    void change("kanban.demanda.move", {
      id: demand.id, version: operational.versions.demandas[demand.id], status,
    });
  }

  if (!board)
    return (
      <section className="settings-card">
        <h2>{error ? "Kanban indisponível" : "Carregando Kanban…"}</h2>
        {error && <><p role="alert">{error}</p><button className="btn-secondary" onClick={() => void refresh().catch(() => {})}>Tentar novamente</button></>}
      </section>
    );

  return (
    <section aria-label="Quadro Kanban" aria-busy={busy}>
      <div className="section-line">
        <div className="page-heading kanban-heading">
          <span className="page-eyebrow">Barros e Sá / Gestão operacional</span>
          <h2>Quadro Kanban</h2>
          <p>{operational.demandas.length} demanda(s) da aba Demandas · {board.tarefas.length} tarefa(s) criadas no Kanban</p>
        </div>
        <button className="btn-action-primary" disabled={busy} onClick={() => {
          setActionError("");
          const backlog = operational.listas.statusBase?.Pendente || "Pendente";
          setDraft({ id: crypto.randomUUID(), titulo: "", descricao: "", etapa: board.etapas.find((stage) => stage.nome === backlog)?.id || board.etapas[0].id, responsavel: "", version: "" });
        }}><Icon name="plus" /> Nova tarefa</button>
      </div>
      {error && <p role="alert" className="notice error">{error}</p>}
      {actionError && !draft && !entry && <p className="notice error" role="alert">{actionError}</p>}
      {board.registros === undefined && (
        <p className="muted">Para habilitar erros e apontamentos, atualize o Apps Script e execute prepararKanban.</p>
      )}
      {admin && (
        <form className="kanban-stage-form" onSubmit={async (e) => {
          e.preventDefault();
          if (await change("kanban.etapa.create", { id: stageId, nome: stageName.trim() })) {
            setStageName("");
            setStageId(crypto.randomUUID());
          }
        }}>
          <Field label="Nova etapa">
            <input className="form-control" value={stageName} onChange={(e) => setStageName(e.target.value)} required maxLength={250} />
          </Field>
          <button className="btn-secondary" disabled={busy}>Adicionar etapa</button>
        </form>
      )}
      <p className="kanban-hint">Arraste os cartões entre etapas ou use a seleção em cada cartão para movimentá-los.</p>
      <div className="kanban-board" role="region" aria-label="Etapas do Kanban" tabIndex={0}>
        {board.etapas.map((stage, index) => {
          const tasks = board.tarefas.filter((task) => task.etapa === stage.id);
          const demands = operational.demandas.filter((demand) => demand.status === stage.nome);
          const tone = statusIs(operational, stage.nome, "Pendente") ? "backlog"
            : statusIs(operational, stage.nome, "Em Andamento") ? "progress"
            : statusIs(operational, stage.nome, "Aguardando Cliente") ? "waiting"
            : statusIs(operational, stage.nome, "Concluído") ? "done"
            : statusIs(operational, stage.nome, "Cancelado") ? "cancelled" : "custom";
          return (
            <section className="kanban-column" data-tone={tone} key={stage.id} aria-label={stage.nome}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const data = e.dataTransfer.getData("text/plain");
                if (data.startsWith("tarefa:")) {
                  const task = board.tarefas.find((t) => t.id === data.slice(7));
                  if (task) move(task, stage.id);
                } else if (data.startsWith("demanda:")) {
                  const demand = operational.demandas.find((d) => d.id === data.slice(8));
                  if (demand) moveDemand(demand, stage.nome);
                }
              }}>
              <div className="kanban-column-header">
                <h3>{stage.nome}{stage.nome === (operational.listas.statusBase?.Pendente || "Pendente") && " · Backlog"} <span className="tab-badge">{tasks.length + demands.length}</span></h3>
                {admin && <details className="kanban-stage-menu">
                  <summary aria-label={"Gerenciar etapa " + stage.nome} title={"Gerenciar etapa " + stage.nome}><Icon name="more" size={18} /></summary>
                  <div className="kanban-stage-actions">
                  {(["up", "down"] as const).map((direction) => {
                    const neighbor = board.etapas[index + (direction === "up" ? -1 : 1)];
                    return <button type="button" className="btn-action-sm" key={direction} disabled={!neighbor || busy}
                      aria-label={(direction === "up" ? "Mover etapa para a esquerda: " : "Mover etapa para a direita: ") + stage.nome}
                      onClick={() => neighbor && void change("kanban.etapa.move", {
                        id: stage.id, version: stage.version, direction, neighborId: neighbor.id, neighborVersion: neighbor.version,
                      })}>{direction === "up" ? "←" : "→"}</button>;
                  })}
                  <button type="button" className="btn-action-sm" disabled={busy} aria-label={"Renomear etapa " + stage.nome} onClick={() => {
                    const nome = prompt("Novo nome da etapa", stage.nome)?.trim();
                    if (nome && nome !== stage.nome) void change("kanban.etapa.rename", { id: stage.id, version: stage.version, nome });
                  }}><Icon name="edit" size={14} /></button>
                  <button type="button" className="btn-action-sm danger" disabled={busy} aria-label={"Remover etapa " + stage.nome} onClick={() => {
                    if (confirm("Remover a etapa " + stage.nome + "?")) void change("kanban.etapa.delete", { id: stage.id, version: stage.version });
                  }}><Icon name="trash" size={14} /></button>
                  </div>
                </details>}
              </div>
              <div className="kanban-cards">
                {demands.map((demand) => demandCard(demand))}
                {tasks.map((task) => (
                  <article className="kanban-card kanban-task" key={task.id} draggable={!busy}
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", "tarefa:" + task.id)}>
                    <span className="kanban-card-type">Tarefa</span>
                    <div className="kanban-card-header">
                      <strong>{task.titulo}</strong>
                      <div className="actions">
                        <button type="button" className="btn-action-sm" disabled={busy} aria-label={"Editar tarefa " + task.titulo} onClick={() => { setActionError(""); setDraft(task); }}><Icon name="edit" size={14} /></button>
                        {admin && <button type="button" className="btn-action-sm danger" disabled={busy} aria-label={"Excluir tarefa " + task.titulo} onClick={() => {
                          if (confirm("Excluir a tarefa " + task.titulo + "?")) void change("kanban.tarefa.delete", { id: task.id, version: task.version });
                        }}><Icon name="trash" size={14} /></button>}
                      </div>
                    </div>
                    {task.descricao && <p className="kanban-description">{task.descricao}</p>}
                    <label className="kanban-move">Responsável da tarefa
                      <select className="form-control" aria-label={"Responsável da tarefa " + task.titulo}
                        value={task.responsavel} disabled={busy} onChange={(event) => {
                          void change("kanban.tarefa.update", {
                            id: task.id, version: task.version,
                            record: { titulo: task.titulo, descricao: task.descricao, responsavel: event.target.value },
                          });
                        }}>
                        {taskOwners(task.responsavel)}
                      </select>
                    </label>
                    {entryButton("tarefa", task.id, task.titulo)}
                    <label className="kanban-move">Mover para
                      <select className="form-control" aria-label={"Etapa da tarefa " + task.titulo} disabled={busy} value={task.etapa} onChange={(e) => move(task, e.target.value)}>
                        {board.etapas.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
                      </select>
                    </label>
                  </article>
                ))}
                {!tasks.length && !demands.length && <p className="empty">Nenhum cartão nesta etapa.</p>}
              </div>
            </section>
          );
        })}
      </div>
      {operational.demandas.some((d) => !board.etapas.some((s) => s.nome === d.status)) && (
        <section className="settings-card">
          <h2>Demandas com status não cadastrado</h2>
          <p>Movimente estas demandas para um status disponível ou ajuste os parâmetros.</p>
          <div className="kanban-cards">
            {operational.demandas.filter((d) => !board.etapas.some((s) => s.nome === d.status)).map((d) => demandCard(d))}
          </div>
        </section>
      )}
      {draft && <Modal title={draft.version ? "Editar tarefa" : "Nova tarefa"} close={() => setDraft(null)}>
        <form className="kanban-editor" onSubmit={async (e) => {
          e.preventDefault();
          const record = { titulo: draft.titulo.trim(), descricao: draft.descricao, responsavel: draft.responsavel };
          const ok = draft.version
            ? await change("kanban.tarefa.update", { id: draft.id, version: draft.version, record })
            : await change("kanban.tarefa.create", { record: { id: draft.id, ...record, etapa: draft.etapa } });
          if (ok) setDraft(null);
        }}>
          {actionError && <p className="notice error" role="alert">{actionError}</p>}
          {draft.version && board.tarefas.find((task) => task.id === draft.id)?.version !== draft.version && (
            <div className="notice error" role="alert">
              A tarefa mudou ou foi excluída. O rascunho foi preservado; revise os dados atuais antes de continuar.
              {board.tarefas.find((task) => task.id === draft.id) && <>
                <p>Dados atuais: {board.tarefas.find((task) => task.id === draft.id)?.titulo} · {board.tarefas.find((task) => task.id === draft.id)?.descricao || "Sem descrição"} · {board.responsaveis.find((user) => user.id === board.tarefas.find((task) => task.id === draft.id)?.responsavel)?.email || "Não atribuído ou usuário inativo"}</p>
                <button type="button" className="btn-secondary" onClick={() => {
                  const current = board.tarefas.find((task) => task.id === draft.id);
                  if (current) setDraft({ ...draft, version: current.version });
                }}>Continuar com meu rascunho</button>
              </>}
            </div>
          )}
          <Field label="Título"><input className="form-control" required maxLength={250} value={draft.titulo} onChange={(e) => setDraft({ ...draft, titulo: e.target.value })} /></Field>
          <Field label="Descrição"><textarea className="form-control" maxLength={10000} rows={4} value={draft.descricao} onChange={(e) => setDraft({ ...draft, descricao: e.target.value })} /></Field>
          <Field label="Responsável">
            <select className="form-control" value={draft.responsavel} onChange={(e) => setDraft({ ...draft, responsavel: e.target.value })}>
              {taskOwners(draft.responsavel)}
            </select>
          </Field>
          {!draft.version && <Field label="Etapa"><select className="form-control" value={draft.etapa} onChange={(e) => setDraft({ ...draft, etapa: e.target.value })}>
            {board.etapas.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select></Field>}
          <div className="row"><button className="btn-action-primary" disabled={busy}>Salvar tarefa</button><button type="button" className="btn-secondary" onClick={() => setDraft(null)}>Cancelar</button></div>
        </form>
      </Modal>}
      {entry && <Modal title={"Erros e apontamentos · " + entry.title} close={() => { if (!busy) setEntry(null); }}>
        <form className="kanban-editor" onSubmit={async (event) => {
          event.preventDefault();
          const { id, cardType, cardId, tipo, descricao } = entry;
          if (busy || !descricao.trim()) return;
          if (await change("kanban.registro.create", { id, cardType, cardId, tipo, descricao })) {
            setEntry({ ...entry, id: crypto.randomUUID(), descricao: "" });
          }
        }}>
          {actionError && <p className="notice error" role="alert">{actionError}</p>}
          <Field label="Tipo de registro">
            <select className="form-control" value={entry.tipo}
              onChange={(event) => setEntry({ ...entry, tipo: event.target.value as KanbanEntry["tipo"] })}>
              <option>Apontamento</option><option>Erro</option>
            </select>
          </Field>
          <Field label="Descrição do registro">
            <textarea className="form-control" required maxLength={3000} rows={3} value={entry.descricao}
              onChange={(event) => setEntry({ ...entry, descricao: event.target.value })} />
          </Field>
          <button className="btn-action-primary" disabled={busy || !entry.descricao.trim()}>Salvar registro</button>
          <h3>Histórico de registros</h3>
          {entriesFor(entry.cardType, entry.cardId).slice().reverse().map((item) => (
            <article key={item.id} className="kanban-card">
              <strong>{item.tipo}</strong>
              <small>{item.autor} · {new Date(item.criadoEm).toLocaleString("pt-BR", { timeZone: "America/Fortaleza" })}</small>
              <p className="kanban-description">{item.descricao}</p>
            </article>
          ))}
          {!entriesFor(entry.cardType, entry.cardId).length && <p className="muted">Nenhum registro neste cartão.</p>}
        </form>
      </Modal>}
    </section>
  );

  function entriesFor(cardType: KanbanEntry["cardType"], cardId: string) {
    return board?.registros?.filter((item) => item.cardType === cardType && item.cardId === cardId) ?? [];
  }

  function taskOwners(selected: string) {
    const users = board?.responsaveis ?? [];
    return <>
      <option value="">Não atribuído</option>
      {selected && !users.some((user) => user.id === selected) && <option value={selected}>Usuário inativo ou ausente</option>}
      {users.map((user) => <option key={user.id} value={user.id}>{user.email}</option>)}
    </>;
  }

  function entryButton(cardType: KanbanEntry["cardType"], cardId: string, title: string) {
    if (!board?.registros) return null;
    const count = entriesFor(cardType, cardId).length;
    return <button type="button" className="btn-secondary" disabled={busy} onClick={() => {
      setActionError("");
      setEntry({ id: crypto.randomUUID(), cardType, cardId, title, tipo: "Apontamento", descricao: "" });
    }}>Erros e apontamentos{count > 0 && " (" + count + ")"}</button>;
  }

  function demandCard(demand: Demanda) {
    return (
      <article className="kanban-card kanban-demand" key={"demanda:" + demand.id} draggable={!busy}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", "demanda:" + demand.id)}>
        <span className="kanban-card-type">Demanda #{demand.numero}</span>
        <div className="kanban-card-header"><strong>Demanda #{demand.numero} · {demand.obrigacao}</strong></div>
        <p><strong>Cliente:</strong> {demand.cliente}</p>
        <p><strong>Vencimento:</strong> {dateBR(demand.vencimento)}</p>
        <p><strong>Prioridade:</strong> {demand.prioridade || "—"}</p>
        {permitted(role, "demandas.update") ? (
          <label className="kanban-move">Responsável da demanda
            <select className="form-control" aria-label={"Responsável da demanda " + demand.numero}
              value={demand.responsavel} disabled={busy} onChange={(event) => {
                void change("demandas.update", {
                  id: demand.id, version: operational.versions.demandas[demand.id],
                  record: { responsavel: event.target.value },
                });
              }}>
              <option value="">Não atribuído</option>
              {demand.responsavel && !operational.listas.responsaveis.includes(demand.responsavel) &&
                <option value={demand.responsavel}>{demand.responsavel} (fora da lista)</option>}
              {operational.listas.responsaveis.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        ) : <p><strong>Responsável:</strong> {demand.responsavel || "Não atribuído"}</p>}
        {entryButton("demanda", demand.id, "Demanda #" + demand.numero + " · " + demand.obrigacao)}
        <details className="kanban-details">
          <summary>Mais detalhes da demanda</summary>
          <p><strong>CNPJ/CPF:</strong> {demand.cnpj || "—"}</p>
          <p><strong>Competência:</strong> {demand.competencia || "—"}</p>
          <p><strong>Solicitação:</strong> {dateBR(demand.dtSolicitacao)}</p>
          <p><strong>Prazo de entrega:</strong> {dateBR(demand.prazoEntrega)}</p>
          {demand.observacoes && <p className="kanban-description"><strong>Observações:</strong> {demand.observacoes}</p>}
        </details>
        <div className="kanban-print-details">
          <p><strong>CNPJ/CPF:</strong> {demand.cnpj || "—"}</p>
          <p><strong>Competência:</strong> {demand.competencia || "—"}</p>
          <p><strong>Solicitação:</strong> {dateBR(demand.dtSolicitacao)}</p>
          <p><strong>Prazo de entrega:</strong> {dateBR(demand.prazoEntrega)}</p>
          {demand.observacoes && <p className="kanban-description"><strong>Observações:</strong> {demand.observacoes}</p>}
        </div>
        <label className="kanban-move">Mover para
          <select className="form-control" aria-label={"Status da demanda " + demand.numero + " no Kanban"} disabled={busy} value={demand.status} onChange={(e) => moveDemand(demand, e.target.value)}>
            {!board!.etapas.some((s) => s.nome === demand.status) && <option value={demand.status}>{demand.status || "Status não informado"}</option>}
            {board!.etapas.map((s) => <option key={s.id} value={s.nome}>{s.nome}</option>)}
          </select>
        </label>
      </article>
    );
  }
}
