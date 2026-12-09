"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import { Brand, Icon } from "./ui";
import { api, ApiError, message, type Run, type Snapshot } from "./api";
import { type Action, type KanbanBoard, todayISO } from "@/lib/model";
import { Dashboard } from "./Dashboard";
import { Records } from "./Records";
import { Settings } from "./Settings";
import { Users } from "./Users";
import { BackupDialog, download } from "./Backup";
import { Alerts } from "./Alerts";
import { Kanban } from "./Kanban";

const tabs = {
  painel: "Painel Geral",
  demandas: "Controle Operacional",
  kanban: "Kanban",
  clientes: "Cadastro de Clientes",
  listas: "Parâmetros e Listas",
  usuarios: "Usuários",
};
type Tab = keyof typeof tabs;
const tabDetails: Record<Tab, { description: string; icon: "dashboard" | "clipboard" | "columns" | "clients" | "settings" | "user" }> = {
  painel: { description: "Acompanhe os principais indicadores e o andamento da equipe.", icon: "dashboard" },
  demandas: { description: "Consulte e acompanhe as demandas operacionais.", icon: "clipboard" },
  kanban: { description: "Organize demandas e tarefas por etapa.", icon: "columns" },
  clientes: { description: "Consulte e gerencie os clientes cadastrados.", icon: "clients" },
  listas: { description: "Gerencie as opções e regras utilizadas no sistema.", icon: "settings" },
  usuarios: { description: "Gerencie o acesso e os perfis da equipe.", icon: "user" },
};
export function BoardApp() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [tab, setTab] = useState<Tab>("painel"),
    [backup, setBackup] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(
      null,
    ),
    [syncError, setSyncError] = useState(""),
    [pending, setPending] = useState(false),
    [account, setAccount] = useState(false),
    [menuOpen, setMenuOpen] = useState(false);
  const locked = useRef(false),
    sequence = useRef(0),
    lastReload = useRef(0),
    menuToggle = useRef<HTMLButtonElement>(null),
    kanbanCache = useRef<{ data?: KanbanBoard; pending?: Promise<KanbanBoard> } | null>(null);
  const reload = useCallback(async (background = false) => {
    const n = ++sequence.current;
    try {
      const session = await api<Snapshot>("snapshot.read");
      if (n !== sequence.current) return;
      kanbanCache.current = null;
      setSnapshot(session);
      lastReload.current = Date.now();
      setSyncError("");
      if (session.perfil !== "Administrador") {
        setBackup(false);
        setTab((t) => (t === "usuarios" ? "painel" : t));
      }
    } catch (e) {
      if (n === sequence.current && (!background || (e instanceof ApiError && [401, 403].includes(e.status)))) {
        setSnapshot(null);
        kanbanCache.current = null;
        setBackup(false);
        setNotice({ text: message(e), error: true });
      }
      throw e;
    }
  }, []);
  useEffect(() => {
    void reload().catch(() => {});
  }, [reload]);
  useEffect(() => {
    if (!snapshot || pending) return;
    let active = true;
    let checking = false;
    async function check() {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const session = await api<Omit<Snapshot, "board">>("session.read");
        if (!active) return;
        setSyncError("");
        if (
          session.revision !== snapshot?.revision ||
          session.perfil !== snapshot?.perfil ||
          session.email !== snapshot?.email ||
          Date.now() - lastReload.current >= 30000
        ) await reload(true);
      } catch (e) {
        if (!active) return;
        if (e instanceof ApiError && [401, 403].includes(e.status)) {
          sequence.current++;
          setSnapshot(null);
          kanbanCache.current = null;
          setBackup(false);
          setNotice({ text: message(e), error: true });
        } else {
          setSyncError("Não foi possível verificar atualizações: " + message(e));
        }
      } finally {
        checking = false;
      }
    }
    const timer = window.setInterval(() => void check(), 5000);
    const onVisibilityChange = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [snapshot?.revision, snapshot?.perfil, snapshot?.email, pending, reload]);
  const run: Run = useCallback(
    async <T,>(action: Action, payload: object = {}) => {
      const write =
        ![
          "board.read",
          "session.read",
          "snapshot.read",
          "cache.refresh",
          "usuarios.list",
          "kanban.read",
          "backup.export",
        ].includes(action) &&
        !(
          action === "backup.import" &&
          "apply" in payload &&
          payload.apply === false
        );
      if (write && locked.current)
        throw new ApiError(429, "Aguarde a gravação em andamento.");
      if (write) {
        locked.current = true;
        setPending(true);
      }
      try {
        const result = await api<T>(action, payload);
        if (write) {
          kanbanCache.current = null;
          try {
            await reload();
            setNotice({ text: "Alterações salvas na planilha.", error: false });
          } catch {
            setNotice({
              text: "Gravação confirmada. Atualize o board para consultar os dados.",
              error: true,
            });
          }
        }
        return result;
      } catch (e) {
        setNotice({ text: message(e), error: true });
        if (e instanceof ApiError && [401, 403, 409].includes(e.status))
          await reload().catch(() => {});
        throw e;
      } finally {
        if (write) {
          locked.current = false;
          setPending(false);
        }
      }
    },
    [reload],
  );
  const loadKanban = useCallback(async () => {
    const existing = kanbanCache.current;
    if (existing?.data) return existing.data;
    if (existing?.pending) return existing.pending;
    const entry: { data?: KanbanBoard; pending?: Promise<KanbanBoard> } = {};
    const pending = run<KanbanBoard>("kanban.read");
    entry.pending = pending;
    kanbanCache.current = entry;
    try {
      const data = await pending;
      if (kanbanCache.current === entry) {
        entry.data = data;
        entry.pending = undefined;
      }
      return data;
    } catch (e) {
      if (kanbanCache.current === entry) kanbanCache.current = null;
      throw e;
    }
  }, [run]);
  async function refresh() {
    setAccount(false);
    setNotice(null);
    try {
      await api("cache.refresh");
      await reload();
    } catch (e) {
      setNotice({ text: message(e), error: true });
    }
  }
  const admin = snapshot?.perfil === "Administrador";
  return (
    <>
      <a className="skip-link" href="#conteudo">Ir para o conteúdo</a>
      <header className="erp-header">
        <Brand />
        <div className="header-actions">
          {snapshot && (
            <>
              <Alerts board={snapshot.board} />
              {admin && (
                <>
                  <button
                    className="btn-header"
                    onClick={async () => {
                      try {
                        download(
                          await run("backup.export"),
                          "barros_sa_backup_" + todayISO() + ".json",
                        );
                      } catch {}
                    }}
                  >
                    <Icon name="down" size={14} />
                    Exportar Backup
                  </button>
                  <button
                    className="btn-header"
                    onClick={() => setBackup(true)}
                  >
                    <Icon name="up" size={14} />
                    Importar Backup
                  </button>
                </>
              )}
              <button className="btn-header" onClick={() => window.print()}>
                <Icon name="print" size={14} />
                Imprimir
              </button>
            </>
          )}
          <div className="account">
            <button
              className="btn-header"
              aria-label="Menu da conta"
              aria-expanded={account}
              onClick={() => setAccount(!account)}
            >
              <Icon name="user" />
              <Icon name="chevron" size={12} />
            </button>
            {account && (
              <div className="account-menu">
                {snapshot && (
                  <>
                    <strong>{snapshot.email}</strong>
                    <small>{snapshot.perfil}</small>
                    <button onClick={refresh}>Atualizar board</button>
                  </>
                )}
                <button onClick={() => void signOut({ callbackUrl: "/login" })}>
                  Sair da conta
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      {snapshot && (
        <nav
          className="erp-nav"
          aria-label="Navegação do Sistema"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setMenuOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && menuOpen) {
              setMenuOpen(false);
              menuToggle.current?.focus();
            }
          }}
        >
          <button
            ref={menuToggle}
            type="button"
            className="nav-toggle"
            aria-label="Menu de navegação"
            aria-expanded={menuOpen}
            aria-controls="nav-links"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Icon name="menu" size={20} />
            <span>Menu</span>
            <span className="nav-current" aria-hidden="true">{tabs[tab]}</span>
            <Icon name="chevron" />
          </button>
          <div id="nav-links" className="nav-links" data-open={menuOpen}>
          {(Object.entries(tabs) as [Tab, string][])
            .filter(([k]) => k !== "usuarios" || admin)
            .map(([k, label]) => (
              <button
                className={"tab-btn" + (k === tab ? " active" : "")}
                aria-current={k === tab ? "page" : undefined}
                key={k}
                onClick={() => {
                  setTab(k);
                  setNotice(null);
                  setAccount(false);
                  if (menuOpen) menuToggle.current?.focus();
                  setMenuOpen(false);
                }}
              >
                <Icon name={tabDetails[k].icon} size={16} />
                {label}
                {(k === "clientes" || k === "demandas") && (
                  <span className="tab-badge">{snapshot.board[k].length}</span>
                )}
              </button>
            ))}
          </div>
        </nav>
      )}
      <main id="conteudo" className="main-content" aria-busy={pending}>
        {snapshot && syncError && <div className="notice error" role="alert">{syncError}</div>}
        {notice && (
          <div
            className={"notice " + (notice.error ? "error" : "success")}
            role={notice.error ? "alert" : "status"}
          >
            {notice.text}
            <button
              aria-label="Dispensar mensagem"
              onClick={() => setNotice(null)}
            >
              ×
            </button>
          </div>
        )}
        {!snapshot ? (
          <div className="settings-card">
            <h2>{notice ? "Board indisponível" : "Carregando board…"}</h2>
            {notice && (
              <div className="row">
                <button className="btn-action-primary" onClick={refresh}>
                  Tentar novamente
                </button>
                <button
                  className="btn-secondary"
                  onClick={() => void signOut({ callbackUrl: "/login" })}
                >
                  Trocar de conta
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="tab-panel active" key={tab}>
            <h2 className="print-title">{tabs[tab]}</h2>
            {tab !== "kanban" && (
              <div className="page-heading">
                <div>
                  <span className="page-eyebrow">Barros e Sá / Gestão operacional</span>
                  <h2>{tabs[tab]}</h2>
                  <p>{tabDetails[tab].description}</p>
                </div>
              </div>
            )}
            {tab === "painel" && <Dashboard board={snapshot.board} />}
            {tab === "kanban" && <Kanban role={snapshot.perfil} run={run} load={loadKanban} operational={snapshot.board} />}
            {(tab === "clientes" || tab === "demandas") && (
              <Records
                board={snapshot.board}
                group={tab}
                role={snapshot.perfil}
                run={run}
              />
            )}
            {tab === "listas" && (
              <Settings board={snapshot.board} admin={admin} run={run} />
            )}
            {tab === "usuarios" && admin && <Users run={run} />}
          </div>
        )}
      </main>
      {backup && admin && (
        <BackupDialog run={run} close={() => setBackup(false)} />
      )}
    </>
  );
}
