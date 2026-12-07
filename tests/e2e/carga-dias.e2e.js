// Lista "Próximas": mostra quantos itens caem em cada dia e destaca o dia que passa do limite diário.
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
  await context.route("**/supabase-config.js*", (r) => r.fulfill({ contentType: "text/javascript", body: "" }));
  await context.route(/cdn\.jsdelivr|unpkg|cdnjs/, (r) => r.abort());
  await page.goto(BASE);
  await page.fill("#profileName", "teste");
  await page.fill("#profilePin", "1234");
  await page.click("#profileSignupBtn");
  await page.waitForTimeout(400);
  await page.click('.nav-button[data-view="plano"]');
  await page.fill("#subjectName", "Direito Penal");
  await page.click("#subjectSubmitBtn");

  await page.evaluate(() => {
    const sid = state.subjects[0].id;
    const add = (id, days) => state.revisions.push(normalizeRevision({ id, kind: "manual", subjectId: sid, originKey: "manual:" + id, dueDate: cycleAddDays(cycleToday(), days) }));
    add("r1", 2); add("r2", 2); add("r3", 2); // 3 itens no dia +2
    add("r4", 4);                              // 1 item no dia +4
    state.cycleSettings.dailyLimit = 2;
    saveState();
    render();
  });
  await page.click('.nav-button[data-view="revisao"]');
  await page.waitForTimeout(200);
  const days = await page.locator("#revisionUpcoming .upcoming-day").count();
  assert.strictEqual(days, 2, "dois dias com revisões");
  const first = page.locator("#revisionUpcoming .upcoming-day").nth(0);
  assert(/3 itens/.test(await first.textContent()), "o primeiro dia mostra 3 itens");
  assert(/acima do limite de 2 por dia/.test(await first.textContent()), "e avisa que passa do limite");
  assert.strictEqual(await page.locator("#revisionUpcoming .upcoming-day.heavy").count(), 1, "só um dia destacado");
  const second = page.locator("#revisionUpcoming .upcoming-day").nth(1);
  assert(/1 item\b/.test(await second.textContent()) && !/acima do limite/.test(await second.textContent()), "o segundo dia: 1 item, sem aviso");

  console.log("ERROS JS:", errors.length ? errors : "nenhum");
  assert.strictEqual(errors.length, 0);
  await browser.close();
  console.log("E2E OK");
})().catch((e) => { console.error("E2E FALHOU:", e.message); process.exit(1); });
