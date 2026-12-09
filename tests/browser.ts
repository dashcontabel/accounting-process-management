/** Teste de sistema local. Sobe dois servidores exclusivos em loopback e usa cookies de teste assinados. */
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { encode } from "next-auth/jwt";
import { chromium, type Browser, type Page } from "playwright";
import { fixture, client, demand, testSecret } from "./sheets";
import { operate } from "../lib/access";
import { demandFields, todayISO } from "../lib/model";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  return addr.port;
}
async function main() {
  const db = fixture();
  const [head, ...users] = db.matrices["Usuários"];
  head.push("passwordHash");
  for (const user of users) user.push("");
  await operate("admin-sub", {action:"usuarios.create", record:{
    id:"cred-test",email:"login@example.test",perfil:"Consulta",ativo:true,password:"senha local de teste",
  }}, db.call);
  await db.call("clientes.create", { record: client });
  const mock = createServer(async (req, res) => {
    let data = "";
    for await (const part of req) data += part;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(db.raw(JSON.parse(data))));
  });
  const backend = await listen(mock);
  const reserved = createServer();
  const port = await listen(reserved);
  await new Promise<void>((resolve) => reserved.close(() => resolve()));
  const base = "http://127.0.0.1:" + port;
  const secret = randomBytes(32).toString("hex");
  const app = spawn(
    process.execPath,
    [
      require.resolve("next/dist/bin/next"),
      process.env.BOARD_E2E_DEV === "1" ? "dev" : "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    {
      windowsHide: true,
      stdio: "pipe",
      env: {
        ...process.env,
        NEXTAUTH_URL: base,
        NEXTAUTH_SECRET: secret,
        GOOGLE_CLIENT_ID: "test-only",
        GOOGLE_CLIENT_SECRET: "test-only",
        BOARD_API_URL: "http://127.0.0.1:" + backend + "/exec",
        BOARD_API_SECRET: testSecret,
      },
    },
  );
  let serverLog = "";
  app.stderr?.on("data", (buf) => {
    serverLog += String(buf);
  });
  app.stdout?.resume();
  let browser: Browser | undefined;
  const hydrationErrors: string[] = [];
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(base + "/login")).ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(200);
    }
    assert.ok(ready, "Next não iniciou. " + serverLog);
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_PATH || undefined,
      args: ["--disable-notifications"],
    });
    async function open(sub?: string, width = 1440, injectedAttribute?: "html" | "body") {
      const ctx = await browser!.newContext({
        viewport: { width, height: width < 500 ? 844 : 900 },
        locale: "pt-BR",
        timezoneId: "America/Fortaleza",
      });
      if (sub) {
        const value = await encode({ token: { sub, googleSub: sub }, secret });
        await ctx.addCookies([
          {
            name: "next-auth.session-token",
            value,
            url: base,
            httpOnly: true,
            sameSite: "Lax",
          },
        ]);
      }
      const page = await ctx.newPage();
      if (injectedAttribute) {
        await page.addInitScript((target: "html" | "body") => {
          const observer = new MutationObserver(() => {
            const element = target === "html" ? document.documentElement : document.body;
            if (element) {
              element.setAttribute(target === "html" ? "data-scribe-recorder-ready" : "data-test-mismatch", "true");
              observer.disconnect();
            }
          });
          observer.observe(document, { childList: true, subtree: true });
        }, injectedAttribute);
      }
      page.on("console", (event) => {
        if (event.type() === "error" && /hydrat|invariant #418|invariant #423/i.test(event.text()))
          hydrationErrors.push(event.text());
      });
      page.on("pageerror", (error) => {
        if (/hydrat|invariant #418|invariant #423/i.test(error.message))
          hydrationErrors.push(error.message);
      });
      page.setDefaultTimeout(10000);
      await page.goto(injectedAttribute ? base + "/login" : base);
      return page;
    }
    async function capture(p: Page, name: string) {
      const dir = process.env.BOARD_QA_IMAGES;
      if (dir) {
        await mkdir(dir, { recursive: true });
        await p.screenshot({
          path: join(dir, name + ".png"),
          animations: "disabled",
        });
      }
    }
    const anonymous = await open(undefined, 1440, "html");
    await anonymous
      .getByRole("button", { name: "Entrar com o Google" })
      .waitFor();
    assert.equal(await anonymous.locator("html").getAttribute("data-scribe-recorder-ready"), "true");
    await anonymous.waitForFunction(() => {
      const button = document.querySelector(".google-button");
      return button && Object.keys(button).some((key) => key.startsWith("__reactProps"));
    });
    await anonymous.waitForTimeout(500);
    assert.equal(hydrationErrors.length, 0);
    if (process.env.BOARD_E2E_DEV === "1") {
      const mismatch = await open(undefined, 1440, "body");
      await mismatch.waitForFunction(() => {
        const button = document.querySelector(".google-button");
        return button && Object.keys(button).some((key) => key.startsWith("__reactProps"));
      });
      await mismatch.waitForTimeout(500);
      assert.ok(hydrationErrors.some((error) => error.includes("data-test-mismatch")));
      hydrationErrors.length = 0;
      await mismatch.context().close();
    }
    await capture(anonymous, "login");
    assert.equal(
      (
        await anonymous.request.post(base + "/api/board", {
          data: { action: "board.read" },
        })
      ).status(),
      401,
    );
    const credentials = await open();
    await credentials.getByLabel("E-mail", { exact: true }).fill("LOGIN@example.test");
    await credentials.getByLabel("Senha", { exact: true }).fill("senha incorreta");
    await credentials.getByRole("button", {name:"Entrar com e-mail e senha"}).click();
    await credentials.getByText(/E-mail ou senha inválidos/).waitFor();
    await credentials.getByLabel("Senha", { exact: true }).fill("senha local de teste");
    await credentials.getByRole("button", {name:"Entrar com e-mail e senha"}).click();
    await credentials.waitForURL(base + "/");
    const credentialRead = await credentials.request.post(base + "/api/board", {data:{action:"session.read"}});
    assert.equal(credentialRead.status(), 200);
    assert.equal((await credentialRead.json()).data.email, "login@example.test");
    const op = await open("operador-sub"),
      admin = await open("admin-sub");
    await admin.getByRole("heading", { name: "Resumo por Status Operacional" }).waitFor();
    const snapshotRequest = () => admin.request.post(base + "/api/board", { data: { action: "snapshot.read" } });
    const beforeReads = db.calls["board.read"] || 0;
    const beforeSessions = db.calls["usuarios.session"] || 0;
    assert.equal((await snapshotRequest()).status(), 200);
    const afterFirst = db.calls["board.read"] || 0;
    assert.equal((await snapshotRequest()).status(), 200);
    assert.equal(db.calls["board.read"] || 0, afterFirst);
    assert.ok(afterFirst - beforeReads <= 1);
    assert.ok(db.calls["usuarios.session"] - beforeSessions >= 2);
    const navigate = async (p: Page, name: string | RegExp) => {
      const nav = p.getByRole("navigation", { name: "Navegação do Sistema" });
      await nav.waitFor();
      const toggle = nav.getByRole("button", { name: "Menu de navegação" });
      if (await toggle.isVisible()) await toggle.click();
      await nav.getByRole("button", { name }).click();
    };
    const control = async (p: Page) => navigate(p, /Controle Operacional/);
    await control(op);
    await op.getByRole("button", { name: "Nova Demanda" }).click();
    const dialog = op.getByRole("dialog");
    await dialog
      .getByRole("combobox", { name: "Cliente *", exact: true })
      .selectOption(client.nome);
    assert.equal(
      await dialog.getByLabel("CNPJ / CPF").inputValue(),
      client.cnpj,
    );
    await dialog
      .getByRole("combobox", { name: "Obrigação *", exact: true })
      .selectOption("Apuração teste");
    await dialog
      .getByLabel("Vencimento Oficial *", { exact: true })
      .fill(todayISO());
    await dialog
      .getByRole("combobox", { name: "Responsável", exact: true })
      .selectOption("Equipe teste");
    await dialog.getByLabel("Competência", { exact: true }).fill("01/2026");
    await dialog
      .getByRole("button", { name: "Salvar Demanda", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    await admin.getByRole("button", { name: /Controle Operacional 1/ }).waitFor({ timeout: 15000 });
    await control(admin);
    await admin
      .getByLabel("Status da demanda 0001")
      .selectOption("Em Andamento");
    await admin.getByText("Alterações salvas na planilha.").waitFor();
    await op.reload();
    await control(op);
    assert.equal(
      await op.getByLabel("Status da demanda 0001").inputValue(),
      "Em Andamento",
    );
    await op.getByRole("button", { name: "Editar 0001" }).click();
    await dialog
      .getByLabel("Observações", { exact: true })
      .fill("Rascunho preservado");
    await admin.getByRole("button", { name: "Editar 0001" }).click();
    await admin
      .getByRole("dialog")
      .getByLabel("Competência", { exact: true })
      .fill("02/2026");
    await admin
      .getByRole("button", { name: "Salvar Demanda", exact: true })
      .click();
    await admin.getByRole("dialog").waitFor({ state: "hidden" });
    await dialog
      .getByRole("button", { name: "Salvar Demanda", exact: true })
      .click();
    await dialog
      .getByRole("heading", { name: "Revisar versão atual" })
      .waitFor();
    await dialog
      .getByRole("button", { name: "Continuar a partir da versão atual" })
      .click();
    assert.equal(
      await dialog.getByLabel("Competência", { exact: true }).inputValue(),
      "02/2026",
    );
    assert.equal(
      await dialog.getByLabel("Observações", { exact: true }).inputValue(),
      "Rascunho preservado",
    );
    await dialog
      .getByRole("button", { name: "Salvar Demanda", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    await admin
      .getByRole("button", { name: "Importar Backup", exact: true })
      .click();
    const before = db.writes();
    await admin.locator('input[type="file"]').setInputFiles({
      name: "backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          clientes: [client, { ...client, observacoes: "Conflito teste" }],
        }),
      ),
    });
    await admin.getByText("0 novos · 1 duplicados · 1 conflitantes").waitFor();
    assert.equal(db.writes(), before);
    await admin
      .getByRole("dialog")
      .getByRole("button", { name: "Fechar", exact: true })
      .last()
      .click();
    await admin.getByRole("button", { name: "Painel Geral" }).click();
    await admin
      .getByRole("heading", { name: "Demandas por Responsável" })
      .waitFor();
    assert.ok(await admin.locator(".owner-stats small").evaluateAll((labels) =>
      labels.every((label) => label.scrollWidth <= label.clientWidth)));
    await capture(admin, "desktop");
    await admin.emulateMedia({ media: "print" });
    assert.equal(await admin.getByRole("navigation").count(), 0);
    assert.ok((await admin.pdf()).subarray(0, 5).equals(Buffer.from("%PDF-")));
    await admin.emulateMedia({ media: "screen" });
    await admin.setViewportSize({ width: 390, height: 844 });
    const adminMenu = admin.getByRole("button", { name: "Menu de navegação" });
    await adminMenu.click();
    assert.ok(await admin.getByRole("navigation").getByRole("button", { name: "Usuários" }).isVisible());
    await adminMenu.click();
    await admin.setViewportSize({ width: 1440, height: 900 });
    assert.ok(await admin.getByRole("navigation").getByRole("button", { name: "Kanban" }).isVisible());
    const reader = await open("consulta-sub", 390);
    await reader
      .getByRole("heading", { name: "Resumo por Obrigação / Processo" })
      .waitFor();
    const mobileMenu = reader.getByRole("button", { name: "Menu de navegação" });
    const mobileNav = reader.getByRole("navigation", { name: "Navegação do Sistema" });
    assert.equal(await mobileMenu.getAttribute("aria-expanded"), "false");
    assert.equal(await mobileNav.getByRole("button", { name: "Kanban" }).count(), 0);
    await mobileMenu.click();
    assert.equal(await mobileMenu.getAttribute("aria-expanded"), "true");
    assert.equal(await mobileNav.getByRole("button", { name: "Usuários" }).count(), 0);
    await reader.keyboard.press("Escape");
    assert.equal(await mobileMenu.getAttribute("aria-expanded"), "false");
    assert.ok(await mobileMenu.evaluate((element) => document.activeElement === element));
    await reader.setViewportSize({ width: 768, height: 844 });
    assert.ok(await mobileMenu.isVisible());
    await reader.setViewportSize({ width: 769, height: 844 });
    assert.equal(await mobileMenu.isVisible(), false);
    assert.ok(await mobileNav.getByRole("button", { name: "Kanban" }).isVisible());
    await reader.setViewportSize({ width: 320, height: 844 });
    await mobileMenu.click();
    assert.ok(await mobileNav.getByRole("button", { name: "Kanban" }).isVisible());
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(reader, "menu-mobile");
    await mobileMenu.click();
    await reader.setViewportSize({ width: 390, height: 844 });
    await capture(reader, "mobile");
    assert.ok(
      await reader.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await reader
      .getByRole("button", { name: "Central de Avisos", exact: true })
      .click();
    await reader
      .getByRole("heading", { name: /Central de Avisos por Responsável/ })
      .waitFor();
    await reader.keyboard.press("Escape");
    await control(reader);
    assert.equal(await mobileMenu.getAttribute("aria-expanded"), "false");
    assert.ok(await mobileMenu.evaluate((element) => document.activeElement === element));
    assert.equal(
      await reader.getByRole("button", { name: "Nova Demanda" }).count(),
      0,
    );
    assert.equal(
      (
        await reader.request.post(base + "/api/board", {
          data: { action: "demandas.delete", id: "0", version: "0" },
        })
      ).status(),
      403,
    );
    await navigate(reader, "Kanban");
    assert.equal(await reader.getByRole("region", { name: "Pendente", exact: true }).getAttribute("data-tone"), "backlog");
    assert.equal(await reader.getByRole("region", { name: "Em Andamento", exact: true }).getAttribute("data-tone"), "progress");
    assert.equal(await reader.getByRole("region", { name: "Aguardando Cliente", exact: true }).getAttribute("data-tone"), "waiting");
    const demandCard = reader.getByRole("region", { name: "Em Andamento" }).getByText("Demanda #0001 · Apuração teste");
    await demandCard.waitFor();
    const demandArticle = reader.locator("article").filter({ hasText: "Demanda #0001 · Apuração teste" });
    await demandArticle.getByText("Mais detalhes da demanda").click();
    assert.ok(await demandArticle.locator("details").getByText("00123456000178").isVisible());
    await demandArticle.getByText("Mais detalhes da demanda").click();
    await demandArticle.getByRole("button", { name: "Erros e apontamentos", exact: true }).click();
    const entries = reader.getByRole("dialog");
    await entries.getByLabel("Tipo de registro").selectOption("Erro");
    await entries.getByLabel("Descrição do registro").fill("Arquivo inconsistente no teste.");
    await entries.getByRole("button", { name: "Salvar registro" }).click();
    await entries.getByText("Arquivo inconsistente no teste.", { exact: true }).waitFor();
    await entries.getByRole("button", { name: "Fechar" }).click();
    await reader.getByLabel("Status da demanda 0001 no Kanban").selectOption("Pendente");
    await reader.getByRole("region", { name: "Pendente" }).getByText("Demanda #0001 · Apuração teste").waitFor();
    await admin.reload();
    await control(admin);
    assert.equal(await admin.getByLabel("Status da demanda 0001").inputValue(), "Pendente");
    await admin.getByLabel("Status da demanda 0001").selectOption("Aguardando Cliente");
    await admin.getByText("Alterações salvas na planilha.").waitFor();
    await reader.reload();
    await navigate(reader, "Kanban");
    await reader.getByRole("region", { name: "Aguardando Cliente" }).getByText("Demanda #0001 · Apuração teste").waitFor();
    await reader.getByRole("button", { name: "Nova tarefa" }).click();
    const taskDialog = reader.getByRole("dialog");
    await taskDialog.getByLabel("Título").fill("Tarefa compartilhada");
    await taskDialog.getByLabel("Descrição").fill("Descrição de teste");
    await taskDialog.getByLabel("Responsável").selectOption("u-op");
    await taskDialog.getByRole("button", { name: "Salvar tarefa" }).click();
    await taskDialog.waitFor({ state: "hidden" });
    await reader.getByLabel("Responsável da tarefa Tarefa compartilhada").selectOption("");
    const savedOwner = () => db.matrices["Kanban Tarefas"].find((row) => row[1] === "Tarefa compartilhada")?.[4];
    for (let attempt = 0; attempt < 50 && savedOwner() !== ""; attempt++) await delay(100);
    assert.equal(savedOwner(), "");
    await reader.getByLabel("Responsável da tarefa Tarefa compartilhada").selectOption("u-op");
    for (let attempt = 0; attempt < 50 && savedOwner() !== "u-op"; attempt++) await delay(100);
    assert.equal(savedOwner(), "u-op");
    await reader.getByLabel("Etapa da tarefa Tarefa compartilhada").selectOption("em-andamento");
    await reader.getByRole("region", { name: "Etapas do Kanban" }).getByRole("region", { name: "Em Andamento" }).getByText("Tarefa compartilhada").waitFor();
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(reader, "kanban-mobile");
    await admin.reload();
    await admin.getByRole("heading", { name: "Resumo por Status Operacional" }).waitFor();
    let browserKanbanReads = 0;
    admin.on("request", (request) => {
      if (request.url().endsWith("/api/board") && request.postDataJSON()?.action === "kanban.read")
        browserKanbanReads++;
    });
    await admin.getByRole("button", { name: "Kanban", exact: true }).click();
    await admin.getByText("Tarefa compartilhada").waitFor();
    const firstKanbanReads = browserKanbanReads;
    assert.equal(firstKanbanReads, 1);
    await admin.getByRole("button", { name: "Painel Geral", exact: true }).click();
    await admin.getByRole("button", { name: "Kanban", exact: true }).click();
    await admin.getByText("Tarefa compartilhada").waitFor();
    assert.equal(browserKanbanReads, firstKanbanReads);
    const retryPage = await open("admin-sub");
    await retryPage.getByRole("heading", { name: "Resumo por Status Operacional" }).waitFor();
    let failKanbanRead = true;
    await retryPage.route("**/api/board", async (route) => {
      if (failKanbanRead && route.request().postDataJSON()?.action === "kanban.read") {
        failKanbanRead = false;
        await route.abort();
      } else {
        await route.continue();
      }
    });
    await retryPage.getByRole("button", { name: "Kanban", exact: true }).click();
    await retryPage.getByRole("heading", { name: "Kanban indisponível" }).waitFor();
    await retryPage.getByRole("button", { name: "Tentar novamente" }).click();
    await retryPage.getByText("Tarefa compartilhada").waitFor();
    await retryPage.context().close();
    const kanbanRequest = () => admin.request.post(base + "/api/board", { data: { action: "kanban.read" } });
    assert.equal((await kanbanRequest()).status(), 200);
    const kanbanReads = db.calls["kanban.read"];
    assert.equal((await kanbanRequest()).status(), 200);
    assert.equal(db.calls["kanban.read"], kanbanReads);
    assert.equal(await admin.getByLabel("Responsável da tarefa Tarefa compartilhada").inputValue(), "u-op");
    await admin.getByLabel("Nova etapa").fill("Revisão");
    const readsBeforeStage = browserKanbanReads;
    await admin.getByRole("button", { name: "Adicionar etapa" }).click();
    await admin.getByRole("region", { name: "Revisão" }).waitFor();
    await admin.waitForTimeout(300);
    assert.equal(browserKanbanReads, readsBeforeStage + 1);
    await admin.getByLabel("Gerenciar etapa Revisão").click();
    assert.ok(await admin.getByRole("button", { name: "Renomear etapa Revisão" }).isVisible());
    await admin.getByLabel("Gerenciar etapa Revisão").click();
    await capture(admin, "kanban-desktop");
    await admin.getByText("Tarefa compartilhada").dragTo(admin.getByRole("region", { name: "Aguardando Cliente" }));
    await admin.getByRole("region", { name: "Aguardando Cliente" }).getByText("Tarefa compartilhada").waitFor();
    const taskRow = db.matrices["Kanban Tarefas"].find((row) => row[1] === "Tarefa compartilhada");
    assert.ok(taskRow);
    taskRow[1] = "Tarefa alterada manualmente";
    db.invalidarCachePlanilha();
    await admin.getByText("Tarefa alterada manualmente").waitFor({ timeout: 15000 });
    const orphan = { ...demand, id: "orphan", numero: "9999", status: "Status antigo" };
    db.matrices.Demandas.push(demandFields.map((field) => orphan[field]));
    db.invalidarCachePlanilha();
    await admin.getByRole("heading", { name: "Demandas com status não cadastrado" }).waitFor({ timeout: 15000 });
    assert.equal(await admin.getByRole("heading", { name: "Demandas com status não cadastrado" }).count(), 1);
    assert.equal(await admin.getByText("Demanda #9999 · Apuração teste").count(), 1);
    db.matrices.Demandas.splice(db.matrices.Demandas.findIndex((row) => row[0] === orphan.id), 1);
    db.invalidarCachePlanilha();
    await admin.getByRole("heading", { name: "Demandas com status não cadastrado" }).waitFor({ state: "hidden", timeout: 15000 });
    db.matrices.Demandas.push(demandFields.map((field) => orphan[field]));
    taskRow[1] = "Tarefa alterada sem gatilho";
    await admin.getByRole("heading", { name: "Demandas com status não cadastrado" }).waitFor({ timeout: 40000 });
    await admin.getByText("Tarefa alterada sem gatilho").waitFor();
    db.matrices.Demandas.splice(db.matrices.Demandas.findIndex((row) => row[0] === orphan.id), 1);
    taskRow[1] = "Tarefa atualizada manualmente";
    await admin.getByRole("button", { name: "Menu da conta" }).click();
    await admin.getByRole("button", { name: "Atualizar board" }).click();
    await admin.getByRole("heading", { name: "Demandas com status não cadastrado" }).waitFor({ state: "hidden" });
    await admin.getByText("Tarefa atualizada manualmente").waitFor();
    await admin.getByRole("button", { name: "Usuários", exact: true }).click();
    await admin
      .getByRole("button", { name: "Editar operador@example.test" })
      .click();
    await admin
      .getByRole("dialog")
      .getByRole("combobox", { name: "Situação", exact: true })
      .selectOption("Inativo");
    await admin
      .getByRole("button", { name: "Salvar Usuário", exact: true })
      .click();
    await admin.getByRole("dialog").waitFor({ state: "hidden" });
    const readsBeforeRevocationCheck = db.calls["board.read"];
    assert.equal((await op.request.post(base + "/api/board", { data: { action: "snapshot.read" } })).status(), 403);
    assert.equal(db.calls["board.read"], readsBeforeRevocationCheck);
    await op.reload();
    await op.getByRole("heading", { name: "Board indisponível" }).waitFor();
    assert.equal(
      (
        await op.request.post(base + "/api/board", {
          data: { action: "board.read" },
        })
      ).status(),
      403,
    );
    assert.deepEqual(hydrationErrors, []);
    console.log(
      "Chrome: login, duas sessões, criação, mudança de status, conflito com revisão, backup, consulta, revogação e layout em 1440/390 px passaram.",
    );
  } catch (err) {
    for (const context of browser?.contexts() || [])
      for (const p of context.pages()) {
        console.error((await p.locator("body").ariaSnapshot()).slice(-3500));
      }
    throw err;
  } finally {
    await browser?.close();
    app.kill();
    mock.closeAllConnections();
    mock.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
