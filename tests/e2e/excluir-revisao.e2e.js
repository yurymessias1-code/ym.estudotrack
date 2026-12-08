// Excluir uma revisão da fila: ela some de Revisão e de Hoje e não volta (nem ao redesenhar, nem ao recarregar).
// Também cobre o "Desfazer" e o limite de revisões manuais, que saem de vez.
const { launchBrowser } = require("./helpers");
const assert = require("assert");
const BASE = process.env.BASE_URL;

(async () => {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text())) errors.push("console: " + m.text()); });
  const dialogs = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); return d.accept(); });
  await context.route("**/supabase-config.js*", (r) => r.fulfill({ contentType: "text/javascript", body: "" }));
  await context.route(/cdn\.jsdelivr|unpkg|cdnjs/, (r) => r.abort());
  await page.goto(BASE);

  async function entrar() {
    await page.fill("#profileName", "teste");
    await page.fill("#profilePin", "1234");
  }
  await entrar();
  await page.click("#profileSignupBtn");
  await page.waitForTimeout(400);

  // matéria, assunto e um estudo de hoje: gera uma revisão automática
  await page.click('.nav-button[data-view="plano"]');
  await page.fill("#subjectName", "Direito Constitucional");
  await page.click("#subjectSubmitBtn");
  await page.fill("#topicName", "Direitos fundamentais");
  await page.click("#topicSubmitBtn");
  await page.click('.nav-button[data-view="pomodoro"]');
  await page.fill("#studyMinutes", "30");
  await page.evaluate(() => { document.querySelector("#studyDate").value = new Date().toISOString().slice(0, 10); });
  await page.selectOption("#studySubject", { index: 0 });
  await page.waitForTimeout(100);
  const studyForm = await page.evaluate(() => document.querySelector("#studyMinutes").closest("form").id);
  await page.evaluate((id) => document.getElementById(id).requestSubmit(), studyForm);
  await page.waitForTimeout(300);
  assert.strictEqual(await page.evaluate(() => state.revisions.length), 1, "deveria ter 1 revisão automática");

  // vence hoje: aparece na aba Revisão e na fila de Hoje
  await page.evaluate(() => { state.revisions[0].dueDate = new Date().toISOString().slice(0, 10); saveState(); render(); });
  await page.click('.nav-button[data-view="revisao"]');
  await page.waitForTimeout(200);
  assert.strictEqual(await page.locator("#revisionQueue .revision-row").count(), 1, "a revisão deveria estar na fila");
  assert.strictEqual(await page.evaluate(() => cycleTodayQueue().revisions.length), 1, "e na fila de Hoje");

  // exclui pelo botão
  await page.click('[data-cycle-action="deleteRevision"]');
  await page.waitForTimeout(200);
  assert.strictEqual(dialogs.length, 1, "pede confirmação uma vez");
  assert(/n[ãa]o a recria/i.test(dialogs[0]), "a confirmação diz a verdade sobre o que acontece: " + dialogs[0]);
  assert.strictEqual(await page.locator("#revisionQueue .revision-row").count(), 0, "saiu da fila de Revisão");
  assert.strictEqual(await page.evaluate(() => cycleTodayQueue().revisions.length), 0, "saiu da fila de Hoje");
  assert.strictEqual(await page.locator('#revisionQueue [data-cycle-action="undoDismiss"]').count(), 1, "aviso com Desfazer aparece");

  // redesenhar e navegar não recria (era o defeito)
  await page.evaluate(() => { render(); render(); render(); });
  await page.click('.nav-button[data-view="hoje"]');
  await page.waitForTimeout(200);
  await page.click('.nav-button[data-view="revisao"]');
  await page.waitForTimeout(200);
  let st = await page.evaluate(() => ({ n: state.revisions.length, pend: state.revisions.filter((r) => r.status === "pending").length, status: state.revisions[0].status }));
  assert.deepStrictEqual(st, { n: 1, pend: 0, status: "dismissed" }, "não recriou: " + JSON.stringify(st));
  assert.strictEqual(await page.locator("#revisionQueue .revision-row").count(), 0, "continua fora da fila depois de redesenhar");

  // recarregar a página (e o login) também não recria
  await page.reload();
  await entrar();
  await page.click("#profileAccessBtn");
  await page.waitForTimeout(500);
  await page.click('.nav-button[data-view="revisao"]');
  await page.waitForTimeout(200);
  st = await page.evaluate(() => ({ n: state.revisions.length, pend: state.revisions.filter((r) => r.status === "pending").length, status: state.revisions[0].status }));
  assert.deepStrictEqual(st, { n: 1, pend: 0, status: "dismissed" }, "depois de recarregar: " + JSON.stringify(st));
  assert.strictEqual(await page.evaluate(() => cycleTodayQueue().revisions.length), 0, "Hoje continua sem ela depois de recarregar");

  // Desfazer logo depois de excluir traz a revisão de volta (o aviso some ao recarregar, então exclui de novo)
  await page.evaluate(() => { state.revisions[0].status = "pending"; saveState(); render(); });
  await page.click('.nav-button[data-view="revisao"]');
  await page.waitForTimeout(200);
  await page.click('[data-cycle-action="deleteRevision"]');
  await page.waitForTimeout(200);
  await page.click('[data-cycle-action="undoDismiss"]');
  await page.waitForTimeout(200);
  assert.strictEqual(await page.locator("#revisionQueue .revision-row").count(), 1, "Desfazer devolve a revisão à fila");
  assert.strictEqual(await page.evaluate(() => state.revisions[0].status), "pending");

  // revisão manual: sai de vez (não há o que recriar)
  await page.fill("#revisionBaseDate", new Date().toISOString().slice(0, 10));
  await page.check("#revisionToday");
  await page.click('#revisionForm button[type="submit"]');
  await page.waitForTimeout(200);
  assert.strictEqual(await page.evaluate(() => state.revisions.length), 2);
  const manualId = await page.evaluate(() => state.revisions.find((r) => r.kind === "manual").id);
  await page.click(`[data-cycle-action="deleteRevision"][data-id="${manualId}"]`);
  await page.waitForTimeout(200);
  assert.strictEqual(await page.evaluate(() => state.revisions.length), 1, "a manual foi removida de vez");

  // tela Hoje: "Dispensar" tira a revisão da fila sem confirmação, mostra Desfazer e não recria
  await page.click('.nav-button[data-view="hoje"]');
  await page.waitForTimeout(250);
  const dialogsAntes = dialogs.length;
  assert.strictEqual(await page.locator('.today-list [data-cycle-action="dismissRevision"]').count(), 1, "Hoje tem o botão Dispensar na revisão");
  await page.click('.today-list [data-cycle-action="dismissRevision"]');
  await page.waitForTimeout(250);
  assert.strictEqual(dialogs.length, dialogsAntes, "Dispensar não abre janela de confirmação");
  assert.strictEqual(await page.locator('.today-list [data-cycle-action="dismissRevision"]').count(), 0, "a revisão saiu de Hoje");
  assert.strictEqual(await page.locator('[data-cycle-action="undoDismiss"]').count(), 1, "Hoje mostra o aviso com Desfazer");
  await page.evaluate(() => { render(); render(); });
  assert.strictEqual(await page.evaluate(() => state.revisions.filter((r) => r.status === "pending").length), 0, "não foi recriada");
  assert.strictEqual(await page.evaluate(() => state.revisions[0].status), "dismissed");
  await page.click('[data-cycle-action="undoDismiss"]');
  await page.waitForTimeout(250);
  assert.strictEqual(await page.locator('.today-list [data-cycle-action="dismissRevision"]').count(), 1, "Desfazer trouxe a revisão de volta para Hoje");
  assert.strictEqual(await page.evaluate(() => state.revisions[0].status), "pending");
  await page.click('.today-list [data-cycle-action="quickReview"]');
  await page.waitForTimeout(250);
  assert.strictEqual(await page.locator('.today-list [data-cycle-action="dismissRevision"]').count(), 0, "o botão Já revisei continua funcionando ao lado do Dispensar");

  console.log("ERROS JS:", errors.length ? errors : "nenhum");
  assert.strictEqual(errors.length, 0);
  await browser.close();
  console.log("E2E OK");
})().catch((e) => { console.error("E2E FALHOU:", e.message); process.exit(1); });
