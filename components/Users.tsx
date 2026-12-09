"use client";
import { useState, useCallback, useEffect } from "react";
import { roles, type UserRow, type Role } from "@/lib/model";
import { Field, Modal, Select, GridTable, Empty, Icon } from "./ui";
import { message, type Run } from "./api";
export function Users({ run }: { run: Run }) {
  const [rows, setRows] = useState<UserRow[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [editor, setEditor] = useState<{
    id: string;
    email: string;
    perfil: Role;
    ativo: boolean;
    version?: string;
    hasPassword?: boolean;
    password?: string;
    removePassword?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await run<UserRow[]>("usuarios.list"));
      setError("");
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [run]);
  useEffect(() => {
    void load();
  }, [load]);
  async function save() {
    if (!editor || busy) return;
    setBusy(true);
    try {
      const { id, email, perfil, ativo, version } = editor;
      const password = editor.removePassword ? null : editor.password || undefined;
      if (version)
        await run("usuarios.update", {
          id,
          version,
          record: { perfil, ativo, password },
        });
      else
        await run("usuarios.create", { record: { id, email, perfil, ativo, password: password ?? undefined } });
      setEditor(null);
      await load();
    } catch (e) {
      const msg = message(e);
      await load();
      setError(msg);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="section-line">
        <h2>Usuários autorizados</h2>
        <div className="row">
          <button className="btn-secondary" onClick={load}>
            Atualizar
          </button>
          <button
            className="btn-action-primary"
            onClick={() => {
              setError("");
              setEditor({
                id: crypto.randomUUID(),
                email: "",
                perfil: "Consulta",
                ativo: true,
              });
            }}
          >
            <Icon name="plus" />
            Novo Usuário
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <GridTable
        label="Usuários autorizados"
        headers={["E-mail", "Perfil", "Situação", "Conta Google", "Senha", "Ações"]}
      >
        {rows.map((row) => (
          <tr key={row.id}>
            <td>{row.email}</td>
            <td>{row.perfil}</td>
            <td>
              <span
                className={"badge badge-" + (row.ativo ? "ativo" : "inativo")}
              >
                {row.ativo ? "Ativo" : "Inativo"}
              </span>
            </td>
            <td>
              {row.googleSub ? "Vinculada" : "Aguardando primeiro acesso"}
            </td>
            <td>{row.hasPassword ? "Configurada" : "Sem senha"}</td>
            <td>
              <button
                className="btn-action-sm"
                aria-label={"Editar " + row.email}
                onClick={() => {
                  setEditor(row);
                  setError("");
                }}
              >
                <Icon name="edit" size={14} />
              </button>
            </td>
          </tr>
        ))}
        {!rows.length && (
          <Empty cols={6}>
            {loading ? "Carregando usuários…" : "Nenhum usuário listado."}
          </Empty>
        )}
      </GridTable>
      {editor && (
        <Modal
          title={editor.version ? "Editar Usuário" : "Autorizar Novo Usuário"}
          close={() => {
            if (!busy) setEditor(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="modal-body">
              {error && (
                <p role="alert" className="notice error">
                  {error} Feche e reabra o cadastro para revisar a versão atual.
                </p>
              )}
              <Field label="E-mail *">
                <input
                  required
                  type="email"
                  className="form-control"
                  value={editor.email}
                  readOnly={!!editor.version}
                  onChange={(e) =>
                    setEditor({ ...editor, email: e.target.value })
                  }
                />
              </Field>
              <div className="form-row modal-grid-2">
                <Field label="Perfil">
                  <Select
                    options={roles}
                    value={editor.perfil}
                    onChange={(v) =>
                      setEditor({ ...editor, perfil: v as Role })
                    }
                  />
                </Field>
                <Field label="Situação">
                  <Select
                    options={["Ativo", "Inativo"]}
                    value={editor.ativo ? "Ativo" : "Inativo"}
                    onChange={(v) =>
                      setEditor({ ...editor, ativo: v === "Ativo" })
                    }
                  />
                </Field>
              </div>
              <Field label={editor.hasPassword ? "Nova senha (opcional)" : "Senha inicial (opcional)"}>
                <input type="password" autoComplete="new-password" className="form-control"
                  minLength={12} maxLength={128} placeholder="Mínimo de 12 caracteres"
                  value={editor.password || ""} disabled={editor.removePassword}
                  onChange={(e) => setEditor({ ...editor, password: e.target.value })}
                />
              </Field>
              {editor.hasPassword && <label>
                <input type="checkbox" checked={!!editor.removePassword}
                  onChange={(e) => setEditor({ ...editor, removePassword: e.target.checked })}
                /> Remover acesso por senha
              </label>}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => setEditor(null)}
              >
                Cancelar
              </button>
              <button className="btn-action-primary" disabled={busy}>
                Salvar Usuário
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
