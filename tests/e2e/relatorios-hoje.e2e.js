// Hoje mostra as horas estudadas no topo; Relatórios abre no dia atual, tem ir-para-data e Customizar funcional.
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
  await context.route("**/supabase-config.js*", (r) => r.fulfill({ contentType: "text/javascript", body: "" }));
  await context.route(/cdn\.jsdelivr|unpkg|cdnjs/, (r) => r.abort());
  await page.goto(BASE);
  await page.fill("#profileName", "relatorio");
  await page.fill("#profilePin", "1234");
  await page.click("#profileSignupBtn");
  await page.waitForTimeout(400);

  const day = (n) => page.evaluate((k) => toISODate(addDays(parseISODate(todayISO()), -k)), n);
  const text = (selector) => page.locator(selector).first().textContent().then((t) => t.replace(/\s+/g, " ").trim());

  // ---------- Hoje: item no topo ----------
  assert((await text("#todayStudiedTime")) === "0min", "sem estudo: 0min");
  assert((await text("#todayStudiedSessions")).includes("Nenhum estudo"));
  const topY = await page.evaluate(() => [document.querySelector("#todayStudied").getBoundingClientRect().top, document.querySelector(".today-hero").getBoundingClientRect().top]);
  assert(topY[0] < topY[1], "o item das horas estudadas fica acima do bloco 'Seu dia de estudos'");

  await page.evaluate(async () => {
    const d = (n) => toISODate(addDays(parseISODate(todayISO()), -n));
    state.subjects.push({ id: "s1", name: "Direito Penal", color: "#0f766e", goalHours: 5 }, { id: "s2", name: "Portugues", color: "#2563eb", goalHours: 5 });
    const log = (id, subjectId, minutes, date) => ({ id, subjectId, topicId: "", minutes, date, source: "Pomodoro", note: "" });
    state.studyLogs.push(
      log("a", "s1", 50, d(0)), log("b", "s2", 25, d(0)), log("c", "s1", 40, d(1)), log("d", "s1", 90, d(3)),
      log("orf", "apagada", 15, d(0)) // registro de matéria que não existe mais
    );
    sessionPendingWrite([{ id: "p1", minutes: 30, date: d(0), cycle: 1, subjectId: "", topicId: "", competitionId: "", source: "Pomodoro", note: "" }]);
    saveState();
    render();
    cycleUI.sessionModalOpen = false; // a janela "O que você estudou?" abre sozinha com foco pendente; aqui só importa o total
    renderSessionUI();
  });
  assert((await text("#todayStudiedTime")) === "1h 30min", "50 + 25 + 15 de hoje = 1h 30min (ontem não entra)");
  assert((await text("#todayStudiedSessions")).startsWith("3 registros"));
  const chips = await text("#todayStudiedSubjects");
  assert(chips.includes("Direito Penal") && chips.includes("Portugues") && chips.includes("Sem matéria"), "mostra onde estudou: " + chips);
  assert((await text("#todayStudiedPending")).includes("30min"), "foco aguardando matéria aparece separado");
  await page.screenshot({ path: "hoje-estudado.png" });

  // ---------- Relatórios abre no dia atual ----------
  await page.click('.nav-button[data-view="relatorios"]');
  const open = () => page.evaluate(() => ({ range: state.ui.reportRange, title: document.querySelector("#reportPeriodTitle").textContent, total: document.querySelector("#reportTotalMinutes").textContent, today: todayISO() }));
  let st = await open();
  assert.strictEqual(st.range, "day", "abre no dia");
  assert.strictEqual(st.total, "1h 30min");
  assert(await page.locator('[data-report-range="day"]').evaluate((el) => el.classList.contains("active")));

  // navegar para um dia anterior e sair: ao voltar, é hoje de novo
  await page.click('[data-report-shift="-1"]');
  st = await open();
  assert.strictEqual(st.total, "40min", "ontem");
  await page.click('.nav-button[data-view="hoje"]');
  await page.click('.nav-button[data-view="relatorios"]');
  st = await open();
  assert.strictEqual(st.total, "1h 30min", "ao voltar para Relatórios, mostra o dia atual de novo");

  // ir para a data
  const three = await day(3);
  await page.fill("#reportJumpDate", three);
  await page.dispatchEvent("#reportJumpDate", "change");
  st = await open();
  assert.strictEqual(st.total, "1h 30min", "3 dias atrás: 90 min");
  assert((await text("#reportPeriodTitle")).includes(three.slice(8, 10)));
  await page.click("#reportTodayBtn");
  assert.strictEqual((await open()).total, "1h 30min");
  assert(await page.locator("#reportTodayBtn").isDisabled(), "já está em hoje");

  // ---------- Customizar ----------
  await page.click('[data-report-range="custom"]');
  assert(!(await page.locator("#reportCustomForm").evaluate((el) => el.classList.contains("hidden"))));
  assert.strictEqual(await page.inputValue("#reportCustomStart"), st.today, "começa no período que estava na tela (hoje)");
  const four = await day(4);
  await page.fill("#reportCustomStart", four);
  await page.dispatchEvent("#reportCustomStart", "change");
  st = await open();
  assert.strictEqual(st.range, "custom");
  assert.strictEqual(st.total, "3h 40min", "de 4 dias atrás até hoje, sem clicar em Aplicar: 50+25+15+40+90 = 220 min");
  // uma nova renderização não desfaz a data escolhida
  await page.evaluate(() => { render(); render(); });
  assert.strictEqual(await page.inputValue("#reportCustomStart"), four);
  assert.strictEqual((await open()).total, "3h 40min");
  // data final antes da inicial: o app inverte, em vez de ficar sem resultado
  const two = await day(2);
  await page.fill("#reportCustomEnd", four);
  await page.dispatchEvent("#reportCustomEnd", "change");
  await page.fill("#reportCustomStart", st.today);
  await page.dispatchEvent("#reportCustomStart", "change");
  assert.strictEqual((await open()).total, "3h 40min", "datas invertidas continuam valendo");
  assert.deepStrictEqual([await page.inputValue("#reportCustomStart"), await page.inputValue("#reportCustomEnd")], [four, st.today], "as caixas mostram a ordem certa");
  // atalho
  await page.click('[data-report-preset="7"]');
  assert.strictEqual((await open()).total, "3h 40min");
  assert.strictEqual(await page.inputValue("#reportCustomStart"), await day(6));
  await page.screenshot({ path: "relatorios-customizar.png" });

  // ---------- soma por matéria bate com o total (inclui "Sem matéria") ----------
  await page.click("#reportTodayBtn");
  const rows = await page.evaluate(() => [...document.querySelectorAll("#subjectTimeChart .horizontal-row")].map((row) => [row.querySelector("span").textContent, row.querySelector("strong").textContent]));
  assert.deepStrictEqual(rows, [["Direito Penal", "50min"], ["Portugues", "25min"], ["Sem matéria", "15min"]], "linhas somam o total do dia (1h 30min)");
  const legend = await text("#reportTimelineLegend");
  assert(legend.includes("Sem matéria") && legend.includes("15min"));

  assert.deepStrictEqual(errors, [], "erros no console: " + errors.join(" | "));
  await browser.close();
  console.log("relatorios-hoje.e2e: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
