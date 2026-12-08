// Jurisprudência e Leis/tabelas: dá para escrever um assunto novo na própria janela de cadastro.
const { launchBrowser } = require("./helpers");
const assert = require("assert");
const BASE = process.env.BASE_URL;

const isHidden = (page, selector) => page.locator(selector).evaluate((el) => el.classList.contains("hidden"));
const typeInEditor = async (page, selector, text) => {
  await page.click(selector);
  await page.keyboard.type(text);
};

(async () => {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text())) errors.push("console: " + m.text()); });
  page.on("dialog", (d) => d.accept());
  await context.route("**/supabase-config.js*", (r) => r.fulfill({ contentType: "text/javascript", body: "" }));
  await context.route(/cdn\.jsdelivr|unpkg|cdnjs/, (r) => r.abort());
  await page.goto(BASE);
  await page.fill("#profileName", "teste");
  await page.fill("#profilePin", "1234");
  await page.click("#profileSignupBtn");
  await page.waitForTimeout(400);

  // uma matéria, nenhum assunto ainda
  await page.click('.nav-button[data-view="plano"]');
  await page.fill("#subjectName", "Direito Penal");
  await page.click("#subjectSubmitBtn");
  assert.strictEqual(await page.evaluate(() => state.topics.length), 0);

  // ---------------- Jurisprudência ----------------
  await page.click('.nav-button[data-view="jurisprudencias"]');
  async function openCase() {
    await page.click("#jurisAddBtn");
    assert(!(await isHidden(page, "#caseModal")), "a janela deveria abrir");
  }
  async function fillCase({ title, text, newTopic, subject = "Direito Penal" }) {
    await page.selectOption("#caseSubject", subject ? { label: subject } : "");
    await page.fill("#caseTitle", title);
    await typeInEditor(page, "#caseSummaryEditor", text);
    if (newTopic !== undefined) await page.fill("#caseNewTopic", newTopic);
  }

  await openCase();
  await fillCase({ title: "HC sobre tráfico privilegiado", text: "Afasta a hediondez", newTopic: "Crimes contra a vida" });
  await page.click("#caseSubmitBtn");
  await page.waitForSelector("#caseModal.hidden", { state: "attached" });
  let snap = await page.evaluate(() => ({ topics: state.topics.map((t) => ({ id: t.id, name: t.name, subjectId: t.subjectId })), cases: Object.values(state.cases).flat().map((c) => ({ topicId: c.topicId, subjectId: c.subjectId })), toast: document.querySelector("#toast").textContent }));
  assert.strictEqual(snap.topics.length, 1, "o assunto novo foi criado");
  assert.strictEqual(snap.topics[0].name, "Crimes contra a vida");
  assert.strictEqual(snap.cases.length, 1);
  assert.strictEqual(snap.cases[0].topicId, snap.topics[0].id, "a jurisprudência ficou ligada ao assunto novo");
  assert.strictEqual(snap.cases[0].subjectId, snap.topics[0].subjectId);
  assert(/Assunto novo criado: Crimes contra a vida/.test(snap.toast), "o aviso conta que criou o assunto: " + snap.toast);

  // mesmo nome (sem diferenciar maiúsculas e acentos) reaproveita o assunto
  await openCase();
  assert.strictEqual(await page.inputValue("#caseNewTopic"), "", "o campo de assunto novo abre vazio");
  await fillCase({ title: "REsp homicídio", text: "Dolo eventual", newTopic: "crimes contra a vída" });
  await page.click("#caseSubmitBtn");
  await page.waitForSelector("#caseModal.hidden", { state: "attached" });
  snap = await page.evaluate(() => ({ topics: state.topics.length, topicIds: Object.values(state.cases).flat().map((c) => c.topicId) }));
  assert.strictEqual(snap.topics, 1, "não duplicou o assunto: " + JSON.stringify(snap));
  assert.strictEqual(new Set(snap.topicIds).size, 1, "as duas ficaram no mesmo assunto");

  // sem matéria não dá para criar assunto: avisa e não cria nada nem fecha a janela
  await openCase();
  await fillCase({ title: "Sem matéria", text: "Texto", newTopic: "Assunto solto", subject: "" });
  await page.click("#caseSubmitBtn");
  await page.waitForTimeout(200);
  snap = await page.evaluate(() => ({ topics: state.topics.length, cases: Object.values(state.cases).flat().length, toast: document.querySelector("#toast").textContent }));
  assert.strictEqual(snap.topics, 1, "nenhum assunto criado");
  assert.strictEqual(snap.cases, 2, "nenhuma jurisprudência salva");
  assert(/Escolha a matéria/.test(snap.toast), "avisa o que falta: " + snap.toast);
  assert(!(await isHidden(page, "#caseModal")), "a janela continua aberta para corrigir");
  await page.click('[data-estrutura="close"][data-kind="case"]');

  // ---------------- Leis e tabelas ----------------
  await page.click('[data-juris-section="material"]');
  await page.click("#jurisAddBtn");
  assert(!(await isHidden(page, "#legalMaterialModal")));
  await page.selectOption("#legalMaterialType", "table");
  await page.selectOption("#legalMaterialSubject", { label: "Direito Penal" });
  await page.fill("#legalMaterialTitle", "Prazos de prescrição");
  await page.fill("#legalMaterialNewTopic", "Prescrição penal");
  await page.evaluate(() => {
    const editor = document.querySelector("#legalMaterialContentEditor");
    editor.innerHTML = "<table><tr><td>Pena</td><td>Prazo</td></tr><tr><td>até 1 ano</td><td>3 anos</td></tr></table>";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.click("#legalMaterialSubmitBtn");
  await page.waitForSelector("#legalMaterialModal.hidden", { state: "attached" });
  snap = await page.evaluate(() => ({ topics: state.topics.map((t) => ({ id: t.id, name: t.name })), material: state.legalMaterials.map((m) => ({ topicId: m.topicId, subjectId: m.subjectId })), toast: document.querySelector("#toast").textContent }));
  assert.strictEqual(snap.topics.length, 2, "assunto novo criado pela tabela");
  const novo = snap.topics.find((t) => t.name === "Prescrição penal");
  assert(novo, "assunto com o nome digitado");
  assert.strictEqual(snap.material.length, 1);
  assert.strictEqual(snap.material[0].topicId, novo.id, "a tabela ficou ligada ao assunto novo");
  assert(/Assunto novo criado: Prescrição penal/.test(snap.toast), snap.toast);

  // abrir de novo: campo vazio e a lista de assuntos já traz o novo
  await page.click("#jurisAddBtn");
  assert.strictEqual(await page.inputValue("#legalMaterialNewTopic"), "");
  await page.selectOption("#legalMaterialSubject", { label: "Direito Penal" });
  const options = await page.locator("#legalMaterialTopic option").allTextContents();
  assert(options.some((text) => text.includes("Prescrição penal")), "o assunto novo aparece na lista: " + options.join(" | "));

  console.log("ERROS JS:", errors.length ? errors : "nenhum");
  assert.strictEqual(errors.length, 0);
  await browser.close();
  console.log("E2E OK");
})().catch((e) => { console.error("E2E FALHOU:", e.message); process.exit(1); });
