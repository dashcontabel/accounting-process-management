"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { deadline, dateBR, type Board } from "@/lib/model";
import { Icon, Agenda } from "./ui";
export function Alerts({ board }: { board: Board }) {
  const [open, setOpen] = useState(false),
    [permission, setPermission] = useState<string>("default"),
    [note, setNote] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const alerts = board.demandas
    .map((d) => ({ d, alert: deadline(board, d) }))
    .filter((x) => ["atrasado", "alerta2d"].includes(x.alert.style))
    .sort((a, b) => a.alert.days! - b.alert.days!);
  const groups = Array.from(
    new Set(alerts.map((x) => x.d.responsavel || "Sem responsável")),
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const late = alerts.filter((x) => x.alert.style === "atrasado").length;
  const notify = useCallback(() => {
    if (
      !("Notification" in window) ||
      Notification.permission !== "granted" ||
      !alerts.length
    )
      return;
    try {
      new Notification("Alerta de Demandas Barros e Sá", {
        body:
          "Barros e Sá: " +
          late +
          " demandas atrasadas e " +
          (alerts.length - late) +
          " vencendo em até " +
          board.config.diasAlerta +
          " dias.",
      });
    } catch {
      setNote(
        "Este navegador não permitiu exibir a notificação na área de trabalho.",
      );
    }
  }, [alerts.length, late, board.config.diasAlerta]);
  const notifyRef = useRef(notify);
  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);
  useEffect(() => {
    if (!("Notification" in window)) {
      setPermission("unsupported");
      return;
    }
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    const original = Notification.permission;
    setPermission(original);
    async function start() {
      try {
        const p =
          original === "default"
            ? await Notification.requestPermission()
            : original;
        if (active) {
          setPermission(p);
          if (p === "granted")
            timer = setTimeout(
              () => notifyRef.current(),
              original === "granted" ? 1200 : 500,
            );
        }
      } catch {
        /* Alguns navegadores exigem o botão de ativação. */
      }
    }
    void start();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  async function request() {
    try {
      const p = await Notification.requestPermission();
      setPermission(p);
      if (p === "granted") notify();
      else {
        setNote(
          p === "denied"
            ? "Notificações bloqueadas nas permissões do navegador."
            : "Permita notificações nas configurações deste site.",
        );
        setOpen(true);
      }
    } catch {
      setNote("Este navegador não permite notificações.");
      setOpen(true);
    }
  }
  return (
    <>
      <button
        className="btn-header"
        disabled={permission === "unsupported"}
        onClick={request}
      >
        <Icon name="bell" size={14} />
        {permission === "granted"
          ? "Notificações Ativas"
          : permission === "unsupported"
            ? "Notificações indisponíveis"
            : "Ativar Notificações"}
      </button>
      <div className="bell-wrapper" ref={container}>
        <button
          className="btn-bell"
          aria-label="Central de Avisos"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon name="bell" />
          {!!alerts.length && (
            <span className="bell-badge">
              {alerts.length > 99 ? "99+" : alerts.length}
            </span>
          )}
        </button>
        {open && (
          <div className="notif-dropdown active">
            <div className="notif-header">
              <h4>
                <Icon name="bell" /> Central de Avisos por Responsável
              </h4>
              <span>{alerts.length} em alerta</span>
              <button
                className="modal-close-btn"
                aria-label="Fechar avisos"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="notif-body">
              {note && <p className="empty">{note}</p>}
              {!groups.length && (
                <p className="empty">Nenhuma demanda em alerta.</p>
              )}
              {groups.map((g) => (
                <div key={g} className="notif-group">
                  <div className="notif-group-header">{g}</div>
                  {alerts
                    .filter((x) => (x.d.responsavel || "Sem responsável") === g)
                    .map(({ d, alert }) => (
                      <div className="notif-item" key={d.id}>
                        <div className="notif-item-info">
                          <div className="notif-item-title">
                            {d.obrigacao} · {d.cliente}
                          </div>
                          <div className="notif-item-sub">
                            {dateBR(d.vencimento)}{" "}
                            <span className={"badge badge-" + alert.style}>
                              {alert.label}
                            </span>
                          </div>
                        </div>
                        <Agenda d={d} />
                      </div>
                    ))}
                </div>
              ))}
            </div>
            <div className="notif-footer-help">
              As notificações do navegador funcionam enquanto a página estiver
              aberta.
            </div>
          </div>
        )}
      </div>
    </>
  );
}
