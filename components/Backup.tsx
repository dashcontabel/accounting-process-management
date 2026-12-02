"use client";
import { useState } from "react";
import { Modal, Empty, GridTable } from "./ui";
import { ApiError, message, type Run } from "./api";
import type { Board, Group, Report } from "@/lib/model";
type Backup = Partial<Pick<Board, "clientes" | "demandas">>;
export function download(value: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], {
      type: "application/json;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function BackupDialog({ run, close }: { run: Run; close: () => void }) {
  const [backup, setBackup] = useState<Backup>({}),
    [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [fileName, setFileName] = useState("");
  async function preview(file: File) {
    setError("");
    setReport(null);
    setBusy(true);
    setFileName(file.name);
    try {
      if (file.size > 1950000)
        throw new Error("O limite do arquivo é 1,95 MB.");
      const raw = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
      if (
        !raw ||
        typeof raw !== "object" ||
        (!Array.isArray(raw.clientes) && !Array.isArray(raw.demandas))
      )
        throw new Error("O arquivo deve conter clientes ou demandas.");
      const data: Backup = {};
      if (raw.clientes !== undefined) data.clientes = raw.clientes;
      if (raw.demandas !== undefined) data.demandas = raw.demandas;
      setBackup(data);
      setReport(
        await run<Report>("backup.import", { backup: data, apply: false }),
      );
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!report || busy) return;
    setBusy(true);
    try {
      setReport(
        await run<Report>("backup.import", {
          backup,
          apply: true,
          previewVersion: report.previewVersion,
        }),
      );
      setError("");
    } catch (e) {
      setError(message(e));
      if (e instanceof ApiError && e.status === 409) {
        try {
          setReport(
            await run<Report>("backup.import", { backup, apply: false }),
          );
        } catch (f) {
          setReport(null);
          setError(message(f));
        }
      }
    } finally {
      setBusy(false);
    }
  }
  const groups = (["clientes", "demandas"] as const).filter((g) => report?.[g]);
  const count = (kind: "novos" | "duplicados" | "conflitantes") =>
    groups.reduce((n, g) => n + (report?.[g]?.[kind].length || 0), 0);
  const incoming = (g: Group, line: number) => backup[g]?.[line - 1];
  return (
    <Modal
      title="Importar Backup JSON"
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="modal-body">
        <p>
          A importação insere clientes e demandas novos. Listas e configuração
          do arquivo servem para consulta. Registros conflitantes ficam
          disponíveis para revisão.
        </p>
        <label className="file-input">
          Arquivo JSON{" "}
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void preview(file);
              e.target.value = "";
            }}
          />
        </label>
        {busy && <p role="status">Consultando a planilha…</p>}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        {report && (
          <>
            <h3>
              {report.aplicado
                ? "Resultado da importação"
                : "Prévia da importação"}{" "}
              · {fileName}
            </h3>
            <p>
              {count("novos")} novos · {count("duplicados")} duplicados ·{" "}
              {count("conflitantes")} conflitantes
            </p>
            <GridTable
              label="Itens do backup"
              headers={["Tabela", "Linha", "ID", "Resultado"]}
            >
              {groups.flatMap((g) =>
                (["novos", "duplicados", "conflitantes"] as const).flatMap(
                  (kind) =>
                    report[g]![kind].map((d) => (
                      <tr key={g + "-" + d.linha}>
                        <td>{g}</td>
                        <td>{d.linha}</td>
                        <td>{d.id || "—"}</td>
                        <td>
                          {kind === "novos"
                            ? report.aplicado
                              ? "Inserido"
                              : "Novo"
                            : kind === "duplicados"
                              ? "Duplicado"
                              : "Conflito"}
                          {d.motivo && (
                            <details>
                              <summary>{d.motivo}</summary>
                              <pre>
                                {JSON.stringify(incoming(g, d.linha), null, 2)}
                              </pre>
                            </details>
                          )}
                        </td>
                      </tr>
                    )),
                ),
              )}
              {!groups.some(
                (g) =>
                  report[g]!.novos.length +
                  report[g]!.duplicados.length +
                  report[g]!.conflitantes.length,
              ) && <Empty cols={4}>Arquivo sem registros.</Empty>}
            </GridTable>
            {count("conflitantes") > 0 && (
              <button
                className="btn-secondary"
                onClick={() =>
                  download(
                    Object.fromEntries(
                      groups.map((g) => [
                        g,
                        report[g]!.conflitantes.map((d) => ({
                          linha: d.linha,
                          motivo: d.motivo,
                          registro: incoming(g, d.linha),
                        })),
                      ]),
                    ),
                    "conflitos-backup.json",
                  )
                }
              >
                Baixar conflitos para revisão
              </button>
            )}
          </>
        )}
      </div>
      <div className="modal-footer">
        <button className="btn-secondary" disabled={busy} onClick={close}>
          Fechar
        </button>
        {report && !report.aplicado && (
          <button
            className="btn-action-primary"
            disabled={busy || !count("novos")}
            onClick={apply}
          >
            Confirmar importação de {count("novos")} novo(s)
          </button>
        )}
      </div>
    </Modal>
  );
}
