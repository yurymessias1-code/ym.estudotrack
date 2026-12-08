// Ao terminar o foco: "Esse tempo foi uma revisão" marca as revisões escolhidas como feitas.
const { launchBrowser } = require("./helpers");
const assert = require("assert");
const BASE = process.env.BASE_URL;

(async () => {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text())) errors.push("console: " + m.text()); });
  await context.route("**/supabase-config.js*", (r) => r.fulfill({ contentType: "text/javascript", body: "" }));
  await context.route(/cdn\.jsdelivr|unpkg|cdnjs/, (r) => r.abort());
  await page.goto(BASE);
  await page.fill("#profileName", "revisao");
  await page.fill("#profilePin", "1234");
  await page.click("#profileSignupBtn");
  await page.waitForTimeout(400);

  const finishFocus = (id) =>
    page.evaluate((focusId) => sessionAskBeforeSave({ id: focusId, minutes: 25, date: todayISO(), cycle: 1, subjectId: "", topicId: "", competitionId: "", source: "Pomodoro", note: "" }), id);
  const modalHidden = () => page.evaluate(() => document.querySelector("#sessionModal").classList.contains("hidden"));

  // sem revisões pendentes: a opção nem aparece
  await finishFocus("f0");
  assert(!(await modalHidden()));
  assert(await page.locator("#ssRevisionBlock").evaluate((el) => el.classList.contains("hidden")), "sem revisões, sem a opção");
  await page.click('[data-cycle-action="sessionDiscard"]').catch(() => {});
  await page.evaluate(() => { sessionPendingWrite([]); cycleUI.sessionModalOpen = false; renderSessionUI(); });

  // cria matéria, assunto e três revisões (atrasada, de hoje e de outro assunto)
  const ids = await page.evaluate(() => {
    const subject = { id: "sj1", name: "Direito Penal", color: "#0f766e", goalHours: 5 };
    const other = { id: "sj2", name: "Direito Civil", color: "#2563eb", goalHours: 5 };
    state.subjects.push(subject, other);
    state.topics.push({ id: "tp1", subjectId: "sj1", name: "Legitima defesa", priority: "Média" }, { id: "tp2", subjectId: "sj2", name: "Contratos", priority: "Média" });
    const today = cycleToday();
    const make = (id, topicId, subjectId, dueDate) => normalizeRevision({ id, kind: "study", subjectId, topicId, dueDate, stage: 0, status: "pending" });
    state.revisions.push(make("r1", "tp1", "sj1", cycleAddDays(today, -2)), make("r2", "tp1", "sj1", today), make("r3", "tp2", "sj2", today));
    saveState();
    return state.revisions.map((r) => r.id);
  });
  assert.deepStrictEqual(ids, ["r1", "r2", "r3"]);

  await finishFocus("f1");
  assert(!(await page.locator("#ssRevisionBlock").evaluate((el) => el.classList.contains("hidden"))), "com revisões pendentes a opção aparece");
  assert(await page.locator("#ssRevisionBox").evaluate((el) => el.classList.contains("hidden")), "lista só abre ao marcar");
  await page.check("#ssIsRevision");
  assert.strictEqual(await page.locator("#ssRevisionList input").count(), 3);
  assert((await page.locator("#ssRevisionList").textContent()).includes("atrasada 2 dias"));

  // marcar o assunto na janela traz as revisões dele para o topo
  await page.selectOption("#ssSubject", "sj2");
  assert((await page.locator("#ssRevisionList .session-revision-row").first().textContent()).includes("Contratos"), "revisão do assunto escolhido vem primeiro");
  await page.selectOption("#ssSubject", "");

  // sem marcar nada: avisa
  await page.click('#sessionForm button[type="submit"]');
  assert((await page.textContent("#toast")).includes("Marque qual revisão"), "pede para marcar a revisão");
  assert(!(await modalHidden()));

  // marca duas revisões do mesmo assunto, sem escolher matéria: usa a da revisão
  await page.locator('#ssRevisionList input[value="r1"]').check();
  await page.locator('#ssRevisionList input[value="r2"]').check();
  await page.selectOption("#ssRevisionResult", "easy");
  await page.screenshot({ path: "pomodoro-revisao.png" });
  await page.click('#sessionForm button[type="submit"]');
  assert(await modalHidden(), "salvou");

  const after = await page.evaluate(() => ({
    revisions: state.revisions.map((r) => ({ id: r.id, history: r.history.length, stage: r.stage, due: r.dueDate, result: r.history[0]?.result })),
    log: state.studyLogs[state.studyLogs.length - 1],
    today: cycleToday(),
  }));
  const byId = Object.fromEntries(after.revisions.map((r) => [r.id, r]));
  assert.strictEqual(byId.r1.history, 1);
  assert.strictEqual(byId.r2.history, 1);
  assert.strictEqual(byId.r3.history, 0, "a que não foi marcada fica como estava");
  assert.strictEqual(byId.r1.result, "easy");
  assert(byId.r1.stage >= 1 && byId.r1.due > after.today, "avançou de etapa e a próxima data é futura");
  assert.strictEqual(after.log.subjectId, "sj1");
  assert.strictEqual(after.log.topicId, "tp1");
  assert(after.log.note.startsWith("Revisão: "), "o tempo ficou registrado como revisão");
  assert((await page.textContent("#toast")).includes("2 revisões marcadas"));

  // r1 e r2 saem da fila de hoje; r3 continua
  const queue = await page.evaluate(() => getDueRevisions().map((r) => r.id));
  assert.deepStrictEqual(queue, ["r3"]);

  assert.deepStrictEqual(errors, [], "erros no console: " + errors.join(" | "));
  await browser.close();
  console.log("pomodoro-revisao.e2e: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
