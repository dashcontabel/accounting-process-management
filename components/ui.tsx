"use client";
import {
  cloneElement,
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type ReactElement,
} from "react";
import { calendarLink, type Demanda } from "@/lib/model";

export function Brand() {
  return (
    <div className="erp-brand">
      <span className="erp-brand-icon" aria-hidden="true">
        B&amp;S
      </span>
      <div>
        <h1 className="erp-title">
          Barros e Sá — Gestão de Processos Contábeis e Fiscais
        </h1>
        <p className="erp-subtitle">
          Sistema Integrado de Controle Operacional e Conformidade Fiscal
        </p>
      </div>
    </div>
  );
}
const paths = {
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9 M10 21h4",
  down: "M12 3v12 m-5-5 5 5 5-5 M4 16v5h16v-5",
  up: "M12 16V4 m-5 5 5-5 5 5 M4 16v5h16v-5",
  print: "M7 8V3h10v5 M6 17H3V8h18v9h-3 M7 14h10v7H7z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21a8 8 0 0 1 16 0",
  edit: "m4 16-1 5 5-1L20 8l-4-4z M14 6l4 4",
  trash: "M3 6h18 M8 6V3h8v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7",
  calendar: "M3 6h18v15H3z M7 3v5 M17 3v5 M3 11h18",
  plus: "M12 5v14 M5 12h14",
  refresh: "M20 7v5h-5 M19 11a7 7 0 1 0-1 7",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3",
  chevron: "m6 9 6 6 6-6",
  dashboard: "M3 3h7v7H3z M14 3h7v4h-7z M14 11h7v10h-7z M3 14h7v7H3z",
  clipboard: "M9 4H5v17h14V4h-4 M9 3h6v3H9z M8 11h8 M8 15h8",
  columns: "M3 4h18v16H3z M9 4v16 M15 4v16",
  clients: "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 11a4 4 0 0 0 0-8 M20 21v-2a4 4 0 0 0-3-3.87",
  settings: "M4 7h16 M4 17h16 M8 4v6 M16 14v6",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  menu: "M4 6h16 M4 12h16 M4 18h16",
};
export function Icon({
  name,
  size = 16,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Agenda({
  d,
  compact = false,
}: {
  d: Demanda;
  compact?: boolean;
}) {
  const url = calendarLink(d);
  const label = "Adicionar demanda " + d.numero + " ao Google Agenda";
  return url ? (
    <a
      className={compact ? "btn-action-sm" : "btn-agenda"}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
    >
      <Icon name="calendar" size={14} />
      {!compact && " Agenda"}
    </a>
  ) : (
    <span className="muted">—</span>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      className="modal-window"
      ref={ref}
      aria-labelledby={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="modal-header">
        <h3 id={label}>{title}</h3>
        <button
          type="button"
          className="modal-close-btn"
          aria-label="Fechar"
          onClick={close}
        >
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactElement<{ id?: string }>;
}) {
  const id = useId();
  return (
    <div className="filter-item">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id })}
    </div>
  );
}
export function Select({
  id,
  options,
  value,
  onChange,
  empty,
  required = false,
  label,
  disabled = false,
}: {
  id?: string;
  options: readonly string[];
  value: string;
  onChange: (v: string) => void;
  empty?: string;
  required?: boolean;
  label?: string;
  disabled?: boolean;
}) {
  const items =
    value && !options.includes(value) ? [value, ...options] : options;
  return (
    <select
      id={id}
      aria-label={label}
      className="form-control"
      value={value}
      required={required}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      {empty !== undefined && <option value="">{empty}</option>}
      {items.map((x) => (
        <option key={x} value={x}>
          {x}
        </option>
      ))}
    </select>
  );
}
export function GridTable({
  headers,
  children,
  label,
}: {
  headers: ReactNode[];
  children: ReactNode;
  label: string;
}) {
  return (
    <div
      className="erp-table-container"
      role="region"
      tabIndex={0}
      aria-label={label}
    >
      <table className="erp-table">
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th scope="col" key={i}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function Empty({
  cols,
  children,
}: {
  cols: number;
  children: ReactNode;
}) {
  return (
    <tr>
      <td className="empty" colSpan={cols}>
        {children}
      </td>
    </tr>
  );
}
