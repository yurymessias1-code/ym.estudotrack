// Revisões excluídas não voltam; excluir assunto/matéria tira as revisões da fila; fila acumulada tem limpeza.
const { launchBrowser } = require("./helpers");
const assert = require("assert");
const BASE = process.env.BASE_URL;

(async () => {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text())) errors.push("console: " + m.text()); });
  page.on("dialog", (dialog) => dialog.accept());
  await context.route("**/supabase-config.js*", (r) => r.fulfill({ contentType: "text/javascript", body: "" }));
  await context.route(/cdn\.jsdelivr|unpkg|cdnjs/, (r) => r.abort());
  await page.goto(BASE);
  await page.fill("#profileName", "excluir");
  await page.fill("#profilePin", "1234");
  await page.click("#profileSignupBtn");
  await page.waitForTimeout(400);

  // matérias, assuntos e estudos (a revisão automática nasce dos estudos)
  await page.evaluate(() => {
    state.subjects.push({ id: "s1", name: "Direito Penal", color: "#0f766e", goalHours: 5 }, { id: "s2", name: "Portugues", color: "#2563eb", goalHours: 5 });
    state.topics.push({ id: "t1", subjectId: "s1", name: "Legitima defesa", priority: "Média" }, { id: "t2", subjectId: "s1", name: "Dolo", priority: "Média" }, { id: "t3", subjectId: "s2", name: "Crase", priority: "Média" });
    const day = (n) => cycleAddDays(cycleToday(), -n);
    const log = (id, topicId, subjectId, date) => ({ id, topicId, subjectId, date, minutes: 40, source: "Pomodoro", note: "" });
    state.cycleSettings.autoSince = day(10);
    state.studyLogs.push(log("a", "t1", "s1", day(3)), log("b", "t1", "s1", day(2)), log("c", "t2", "s1", day(2)), log("d", "t3", "s2", day(1)));
    saveState();
    renderCycle();
  });
  await page.click('.nav-button[data-view="revisao"]');
  const labels = () => page.locator("#revisionQueue .revision-row strong").allTextContents();
  const pending = () => page.evaluate(() => state.revisions.filter((r) => r.status === "pending").map((r) => r.topicId).sort());
  // as revisões automáticas já foram criadas na hora de mostrar a tela
  await page.evaluate(() => { state.revisions.forEach((r) => (r.dueDate = cycleToday())); saveState(); render(); });
  assert.deepStrictEqual(await pending(), ["t1", "t2", "t3"]);
  assert.strictEqual((await labels()).length, 3);

  // ---- excluir uma revisão: não volta, nem depois de atualizar a tela ----
  await page.locator('#revisionQueue .revision-row:has-text("Legitima defesa") [data-cycle-action="deleteRevision"]').click();
  assert.deepStrictEqual(await pending(), ["t2", "t3"]);
  await page.evaluate(() => render());
  await page.evaluate(() => render());
  assert.deepStrictEqual(await pending(), ["t2", "t3"], "continua excluída depois de renderizar de novo");
  await page.reload();
  await page.fill("#profileName", "excluir");
  await page.fill("#profilePin", "1234");
  await page.click("#profileAccessBtn");
  await page.waitForTimeout(700);
  assert.deepStrictEqual(await pending(), ["t2", "t3"], "continua excluída depois de recarregar a página");
  assert((await page.evaluate(() => state.cycleSettings.dismissedKeys.length)) >= 1);

  // ---- excluir o assunto "Dolo": a revisão dele sai e não volta como revisão da matéria ----
  await page.click('.nav-button[data-view="plano"]');
  await page.locator('[data-action="deleteTopic"]').filter({ has: page.locator("xpath=.") }).first().waitFor();
  const topicId = await page.evaluate(() => state.topics.find((t) => t.name === "Dolo").id);
  await page.click(`[data-action="deleteTopic"][data-id="${topicId}"]`);
  await page.waitForTimeout(200);
  assert.deepStrictEqual(await pending(), ["t3"], "a revisão do assunto excluído saiu da fila");
  await page.evaluate(() => render());
  assert.deepStrictEqual(await pending(), ["t3"], "e não reaparece como revisão da matéria");

  // ---- excluir a matéria: as revisões dela saem ----
  await page.evaluate(() => { state.revisions.push(normalizeRevision({ id: "extra", kind: "study", subjectId: "s2", topicId: "", dueDate: cycleToday(), originKey: "study:s2:manual" })); saveState(); });
  const subjectId = "s2";
  await page.click(`[data-action="deleteSubject"][data-id="${subjectId}"]`);
  await page.waitForTimeout(200);
  assert.deepStrictEqual(await pending(), [], "nenhuma revisão sobra de matéria excluída");

  // ---- fila acumulada: repetidas e sobras de matérias que já não existem ----
  await page.evaluate(() => {
    const today = cycleToday();
    state.subjects.push({ id: "s9", name: "Civil", color: "#c2410c", goalHours: 5 });
    state.topics.push({ id: "t9", subjectId: "s9", name: "Contratos", priority: "Média" });
    const mk = (id, extra) => normalizeRevision({ id, kind: "study", dueDate: today, ...extra });
    state.revisions.push(
      mk("dup1", { subjectId: "s9", topicId: "t9", originKey: "study:t9:x1", stage: 1 }),
      mk("dup2", { subjectId: "s9", topicId: "t9", originKey: "study:t9:x2" }),
      mk("orf", { subjectId: "apagada", topicId: "", originKey: "study:apagada:x" })
    );
    saveState();
    render();
  });
  await page.click('.nav-button[data-view="revisao"]');
  const panel = page.locator("#revisionQueue .cleanup-box");
  assert.strictEqual(await panel.count(), 1, "um aviso só, com os botões de limpeza");
  const panelText = await panel.textContent();
  assert(panelText.includes("repetida") && panelText.includes("já não existem"));
  assert.strictEqual(await page.locator('[data-cycle-action="consolidateRevisions"]').count(), 1);
  await page.screenshot({ path: "revisoes-fila.png" });
  await page.click('[data-cycle-action="removeOrphanRevisions"]');
  assert.deepStrictEqual(await page.evaluate(() => state.revisions.filter((r) => r.status === "pending").map((r) => r.id).sort()), ["dup1", "dup2"]);
  await page.click('[data-cycle-action="consolidateRevisions"]');
  assert.strictEqual(await page.evaluate(() => state.revisions.filter((r) => r.status === "pending").length), 1);
  assert.strictEqual(await page.locator("#revisionQueue .cleanup-box").count(), 0, "aviso some quando a fila está limpa");
  await page.evaluate(() => render());
  assert.strictEqual(await page.evaluate(() => state.revisions.filter((r) => r.status === "pending").length), 1, "limpeza também não volta");

  assert.deepStrictEqual(errors, [], "erros no console: " + errors.join(" | "));
  await browser.close();
  console.log("revisoes-excluir.e2e: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
