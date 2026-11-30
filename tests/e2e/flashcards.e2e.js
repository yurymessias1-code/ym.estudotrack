// Flashcards: repetição por data (4 respostas), cartões com lacuna e "Virar flashcard".
const { launchBrowser } = require("./helpers");
const assert = require("assert");
const BASE = process.env.BASE_URL;

const isHidden = (page, selector) => page.locator(selector).evaluate((el) => el.classList.contains("hidden"));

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
  await page.fill("#profileName", "flash");
  await page.fill("#profilePin", "1234");
  await page.click("#profileSignupBtn");
  await page.waitForTimeout(400);

  const LONG = "Direito Administrativo com um nome bem comprido para testar a quebra de linha do menu lateral";
  await page.click('.nav-button[data-view="plano"]');
  for (const [subject, topics] of [["Direito Constitucional", ["Direitos fundamentais"]], [LONG, ["Improbidade administrativa e seus desdobramentos em varios ramos"]]]) {
    await page.fill("#subjectName", subject);
    await page.click("#subjectSubmitBtn");
    for (const topic of topics) {
      await page.selectOption("#topicSubject", { label: subject });
      await page.fill("#topicName", topic);
      await page.click("#topicSubmitBtn");
    }
  }
  const today = await page.evaluate(() => todayISO());
  const plusDays = (days) => page.evaluate(([base, n]) => srsAddDays(base, n), [today, days]);

  // ---------- cartão comum + repetição por data ----------
  await page.click('.nav-button[data-view="flashcards"]');
  const typeInEditor = async (selector, text) => { await page.click(selector); await page.keyboard.type(text); };
  await page.click('#flashcards .section-heading [data-estrutura="add"]');
  await page.selectOption("#flashcardSubject", { label: "Direito Constitucional" });
  await typeInEditor("#flashcardFrontEditor", "O que e habeas data?");
  await typeInEditor("#flashcardBackEditor", "Garante acesso a informacoes");
  await page.click("#flashcardSubmitBtn");
  await page.waitForSelector("#flashcardModal.hidden", { state: "attached" });
  assert.strictEqual(await page.evaluate(() => state.flashcards.length), 1);

  const labels = await page.locator("#flashcardReview .flashcard-grades [data-grade]").allInnerTexts();
  assert.deepStrictEqual(labels.map((t) => t.replace(/\s+/g, " ").trim()), ["Errei hoje", "Difícil 1 dia", "Bom 2 dias", "Fácil 4 dias"], "botões mostram quando o cartão volta");

  await page.click('[data-action="showFlashcardAnswer"]');
  await page.click('[data-grade="good"]');
  let card = await page.evaluate(() => state.flashcards[0]);
  assert.strictEqual(card.dueDate, await plusDays(2));
  assert.strictEqual(card.intervalDays, 2);
  assert.strictEqual(card.srs, 1);
  assert((await page.locator("#flashcardLibrary").textContent()).includes("Volta em 2 dias"));
  assert((await page.locator("#flashcardReview").textContent()).includes("Nenhum flashcard pendente"), "saiu da fila de hoje");

  // adiantar 2 dias: o cartão vence; errar traz de volta hoje e conta esquecimento
  await page.evaluate(() => { state.flashcards[0].dueDate = todayISO(); saveState(); renderFlashcards(); });
  await page.click('[data-action="showFlashcardAnswer"]');
  await page.click('[data-grade="again"]');
  card = await page.evaluate(() => state.flashcards[0]);
  assert.deepStrictEqual([card.dueDate, card.intervalDays, card.lapses, card.wrong], [today, 0, 1, 1]);
  assert((await page.locator("#flashcardReview .flashcard-face").first().textContent()).includes("habeas"), "errado continua na fila de hoje");

  // ---------- conversão da regra antiga ----------
  const legacy = await page.evaluate(() => {
    const old = normalizeFlashcard({ subjectId: "x", front: "a", back: "b", nextDueReviewNumber: 15, difficulty: "easy", wrong: 3 });
    const migrated = srsApplyLegacy(old, 10);
    const pending = srsApplyLegacy(normalizeFlashcard({ front: "a", back: "b", nextDueReviewNumber: 4 }), 10);
    return { due: migrated.dueDate, interval: migrated.intervalDays, lapses: migrated.lapses, pendingDue: pending.dueDate, srs: migrated.srs };
  });
  assert.deepStrictEqual(legacy, { due: await plusDays(5), interval: 5, lapses: 3, pendingDue: today, srs: 1 });

  // ---------- cartão com lacuna ----------
  await page.click('#flashcards .section-heading [data-estrutura="add"]');
  await page.selectOption("#flashcardSubject", { label: "Direito Constitucional" });
  await page.selectOption("#flashcardType", "cloze");
  assert(await isHidden(page, "#flashcardFrontField") && !(await isHidden(page, "#flashcardClozeField")), "modo lacuna esconde a frente");
  await page.click("#flashcardClozeMarkBtn");
  assert((await page.locator("#flashcardClozeCount").textContent()).includes("Nenhuma"), "sem seleção não marca nada");
  await page.fill("#flashcardClozeText", "A acao prescreve em oito anos contados do [[fim do mandato]].");
  await page.evaluate(() => {
    const field = document.querySelector("#flashcardClozeText");
    const start = field.value.indexOf("oito anos");
    field.focus();
    field.setSelectionRange(start, start + "oito anos".length);
  });
  await page.click("#flashcardClozeMarkBtn");
  assert.strictEqual(await page.inputValue("#flashcardClozeText"), "A acao prescreve em [[oito anos]] contados do [[fim do mandato]].");
  assert((await page.locator("#flashcardClozeCount").textContent()).includes("2 cartões"));
  await page.click("#flashcardSubmitBtn");
  await page.waitForSelector("#flashcardModal.hidden", { state: "attached" });
  const cloze = await page.evaluate(() => state.flashcards.filter((c) => c.type === "cloze").map((c) => ({ group: c.clozeGroup, front: c.front })));
  assert.strictEqual(cloze.length, 2, "uma lacuna = um cartão");
  assert.strictEqual(cloze[0].group, cloze[1].group);
  assert(cloze[0].front.includes("[[oito anos]]") && cloze[0].front.includes("fim do mandato") && !cloze[0].front.includes("[[fim"), "cada cartão esconde só uma lacuna");

  // estuda o cartão com lacuna
  await page.evaluate(() => { state.ui.activeFlashcardId = state.flashcards.find((c) => c.type === "cloze").id; state.ui.flashcardAnswerOpen = false; saveState(); renderFlashcards(); });
  assert.strictEqual(await page.locator("#flashcardReview .cloze-blank").count(), 1);
  assert(!(await page.locator("#flashcardReview").textContent()).includes("oito anos"), "resposta escondida");
  await page.click('[data-action="showFlashcardAnswer"]');
  assert.strictEqual(await page.locator("#flashcardReview .cloze-answer").textContent(), "oito anos");
  await page.locator("#flashcardReview").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "flashcards-cloze.png" });
  await page.click('[data-grade="good"]');
  const siblings = await page.evaluate(() => state.flashcards.filter((c) => c.type === "cloze").map((c) => c.dueDate));
  assert.deepStrictEqual(siblings.sort(), [await plusDays(1), await plusDays(2)], "o cartão respondido volta em 2 dias; o irmão fica para amanhã");
  assert((await page.locator("#flashcardLibrary").textContent()).includes("Lacuna"));

  // editar cartão com lacuna volta o texto com [[ ]]
  await page.click('#flashcardLibrary article:has-text("Lacuna") [data-action="editFlashcard"] >> nth=0');
  assert(!(await isHidden(page, "#flashcardModal")));
  assert((await page.inputValue("#flashcardClozeText")).includes("[["));
  await page.click("#flashcardCancelEditBtn");

  // ---------- Virar flashcard (julgado e lei) ----------
  await page.evaluate(() => {
    const subject = state.subjects.find((s) => s.name === "Direito Constitucional");
    state.cases.STJ.push(normalizeCaseItem({ title: "REsp 1.234", theme: "Tema 99", summary: "<p>Sigilo bancario exige ordem judicial</p>", subjectId: subject.id }));
    state.legalMaterials.push(normalizeLegalMaterial({ type: "law", title: "Art. 5o", reference: "CF/88", content: "<p>E inviolavel o sigilo da correspondencia</p>", subjectId: subject.id }));
    saveState();
  });
  await page.click('.nav-button[data-view="jurisprudencias"]');
  await page.click('#caseList [data-estrutura="toFlash"]');
  assert(!(await isHidden(page, "#flashcardModal")));
  assert((await page.locator("#flashcardFrontEditor").textContent()).includes("Qual a tese fixada em REsp 1.234"));
  assert((await page.locator("#flashcardBackEditor").textContent()).includes("Sigilo bancario"));
  assert.strictEqual(await page.locator("#flashcardSubject option:checked").textContent().then((t) => t.trim()), "Direito Constitucional");
  await page.click("#flashcardSubmitBtn");
  await page.waitForSelector("#flashcardModal.hidden", { state: "attached" });
  assert.strictEqual(await page.evaluate(() => state.flashcards.filter((c) => richTextToPlain(c.front).startsWith("Qual a tese")).length), 1);

  await page.click('[data-juris-section="material"]');
  await page.click('#legalMaterialList [data-estrutura="toFlash"]');
  assert.strictEqual(await page.inputValue("#flashcardType"), "cloze", "lei seca abre em modo lacuna");
  assert((await page.inputValue("#flashcardClozeText")).includes("sigilo da correspondencia"));
  await page.keyboard.press("Escape");
  assert(await isHidden(page, "#flashcardModal"));

  // ---------- menu: nomes compridos quebram a linha, sem rolagem horizontal ----------
  await page.click('[data-juris-section="cases"]');
  await page.evaluate(() => {
    const subject = state.subjects.find((s) => s.name.startsWith("Direito Administrativo com"));
    const topic = state.topics.find((t) => t.subjectId === subject.id);
    state.cases.STJ.push(normalizeCaseItem({ title: "Caso longo", subjectId: subject.id, topicId: topic.id }));
    saveState();
    renderCases();
  });
  await page.click('#jurisNav .error-nav-toggle:not([disabled]) >> nth=-1');
  const nav = await page.evaluate(() => {
    const panel = document.querySelector("#jurisNav").closest(".error-nav-panel");
    const names = [...document.querySelectorAll("#jurisNav .nav-name")].filter((el) => el.textContent.length > 40);
    return { overflow: panel.scrollWidth > panel.clientWidth + 1, wrapped: names.length > 0 && names.every((el) => el.getBoundingClientRect().height > 24) };
  });
  assert.strictEqual(nav.overflow, false, "menu sem barra de rolagem horizontal");
  assert.strictEqual(nav.wrapped, true, "nomes compridos ocupam mais de uma linha");
  await page.screenshot({ path: "flashcards-menu.png" });

  // ---------- persistência ----------
  await page.reload();
  await page.fill("#profileName", "flash");
  await page.fill("#profilePin", "1234");
  await page.click("#profileAccessBtn");
  await page.waitForTimeout(700);
  const kept = await page.evaluate(() => state.flashcards.filter((c) => c.srs === 1).length === state.flashcards.length && state.flashcards.some((c) => c.type === "cloze"));
  assert(kept, "campos novos sobrevivem ao recarregar");

  assert.deepStrictEqual(errors, [], "erros no console: " + errors.join(" | "));
  await browser.close();
  console.log("flashcards.e2e: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
