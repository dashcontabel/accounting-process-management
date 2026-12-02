import { postScript } from "../lib/gateway";
import { boardResponse } from "../lib/contracts";
async function main() {
  const raw = await postScript(
    process.env.BOARD_API_URL || "",
    process.env.BOARD_API_SECRET || "",
    "board.read",
    {},
  );
  const board = boardResponse.parse(raw);
  for (const group of ["clientes", "demandas"] as const) {
    const missing = board[group].some((row) => !board.versions[group][row.id]);
    if (missing)
      throw new Error("Há registros sem versão na tabela " + group + ".");
  }
  console.log(
    JSON.stringify(
      {
        clientes: board.clientes.length,
        demandas: board.demandas.length,
        diasAlerta: board.config.diasAlerta,
      },
      null,
      2,
    ),
  );
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : "Falha de leitura.");
  process.exitCode = 1;
});
