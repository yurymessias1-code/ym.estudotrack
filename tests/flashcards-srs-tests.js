// Repetição por data e cartões com lacuna (flashcards-srs.js).
const assert = require("assert");
const path = require("path");
const srs = require(path.resolve(__dirname, "..", "flashcards-srs.js"));

let count = 0;
const test = (name, fn) => { fn(); count += 1; };
const intervals = { hard: 1, medium: 2, easy: 3 };
const card = (extra = {}) => ({ difficulty: "medium", intervalDays: 0, ease: 0, lapses: 0, ...extra });
const TODAY = "2026-11-30";

test("datas: soma de dias atravessa mês e ano", () => {
  assert.strictEqual(srs.srsAddDays("2026-11-30", 1), "2026-12-01");
  assert.strictEqual(srs.srsAddDays("2026-12-31", 1), "2027-01-01");
  assert.strictEqual(srs.srsAddDays("2028-02-28", 1), "2028-02-29");
  assert.strictEqual(srs.srsDiffDays("2026-11-30", "2026-12-03"), 3);
  assert.strictEqual(srs.srsDiffDays("2026-12-03", "2026-11-30"), -3);
});

test("pendente e atrasado são por data", () => {
  assert(srs.srsIsDue({ dueDate: "2026-11-30" }, TODAY) && srs.srsIsDue({ dueDate: "2026-11-01" }, TODAY));
  assert(!srs.srsIsDue({ dueDate: "2026-12-01" }, TODAY));
  assert(srs.srsIsOverdue({ dueDate: "2026-11-29" }, TODAY) && !srs.srsIsOverdue({ dueDate: TODAY }, TODAY));
});

test("cartão novo: primeiro intervalo vem da dificuldade", () => {
  assert.strictEqual(srs.srsSchedule(card({ difficulty: "hard" }), "good", TODAY, intervals).intervalDays, 1);
  assert.strictEqual(srs.srsSchedule(card({ difficulty: "medium" }), "good", TODAY, intervals).intervalDays, 2);
  assert.strictEqual(srs.srsSchedule(card({ difficulty: "easy" }), "good", TODAY, intervals).intervalDays, 3);
  assert.strictEqual(srs.srsSchedule(card(), "good", TODAY, { medium: 5 }).dueDate, "2026-12-05");
});

test("errei volta hoje, conta esquecimento e reduz o fator", () => {
  const r = srs.srsSchedule(card({ intervalDays: 20, ease: 2.5 }), "again", TODAY, intervals);
  assert.deepStrictEqual([r.dueDate, r.intervalDays, r.lapses, r.ease], [TODAY, 0, 1, 2.3]);
  assert.strictEqual(srs.srsSchedule(card({ ease: 1.3 }), "again", TODAY, intervals).ease, 1.3, "fator nunca passa de 1,3 para baixo");
});

test("acertando, o intervalo cresce e fácil > bom > difícil", () => {
  const base = card({ intervalDays: 10, ease: 2.5 });
  const hard = srs.srsSchedule(base, "hard", TODAY, intervals).intervalDays;
  const good = srs.srsSchedule(base, "good", TODAY, intervals).intervalDays;
  const easy = srs.srsSchedule(base, "easy", TODAY, intervals).intervalDays;
  assert.deepStrictEqual([hard, good, easy], [12, 25, 33]);
  assert(hard < good && good < easy);
  assert(srs.srsSchedule(card({ intervalDays: 1, ease: 1.3 }), "good", TODAY, intervals).intervalDays >= 2, "sempre cresce pelo menos 1 dia");
});

test("intervalo tem teto de um ano", () => {
  assert.strictEqual(srs.srsSchedule(card({ intervalDays: 300, ease: 3 }), "easy", TODAY, intervals).intervalDays, 365);
});

test("rótulos dos botões e da data", () => {
  assert.deepStrictEqual(srs.srsPreview(card(), TODAY, intervals), { again: "hoje", hard: "1 dia", good: "2 dias", easy: "4 dias" });
  assert.deepStrictEqual([0, 1, 12, 45, 200].map(srs.srsIntervalLabel), ["hoje", "1 dia", "12 dias", "2 meses", "7 meses"]);
  assert.strictEqual(srs.srsDueLabel({ dueDate: "2026-11-28" }, TODAY), "atrasado há 2 dias");
  assert.strictEqual(srs.srsDueLabel({ dueDate: "2026-12-01" }, TODAY), "amanhã");
  assert.strictEqual(srs.srsDueLabel({ dueDate: "2026-12-05" }, TODAY), "em 5 dias");
});

test("conversão da regra antiga: pendentes hoje, os demais por quantos cartões faltavam", () => {
  const due = srs.srsMigrateLegacy({ nextDueReviewNumber: 4, difficulty: "hard", wrong: 2 }, 10, TODAY);
  assert.deepStrictEqual([due.srs, due.dueDate, due.intervalDays, due.lapses], [1, TODAY, 0, 2]);
  const waiting = srs.srsMigrateLegacy({ nextDueReviewNumber: 18, difficulty: "easy" }, 10, TODAY);
  assert.deepStrictEqual([waiting.dueDate, waiting.intervalDays, waiting.ease], ["2026-12-08", 8, 2.8]);
});

test("configurações: valores antigos (4/8/12 cartões) viram o padrão em dias", () => {
  assert.deepStrictEqual(srs.srsNormalizeSettings({ reviewCounter: 7, intervals: { hard: 4, medium: 8, easy: 12 } }), { reviewCounter: 7, srsVersion: 1, intervals: { hard: 1, medium: 2, easy: 3 } });
  assert.deepStrictEqual(srs.srsNormalizeSettings({ srsVersion: 1, intervals: { hard: 2, medium: 3, easy: 5 } }).intervals, { hard: 2, medium: 3, easy: 5 });
  assert.deepStrictEqual(srs.srsNormalizeSettings(undefined).intervals, { hard: 1, medium: 2, easy: 3 });
});

test("lacunas: contar, separar em um cartão por lacuna e esconder", () => {
  const text = "A ação prescreve em [[oito anos]] contados do [[fim do mandato]].";
  assert.strictEqual(srs.clozeCount(text), 2);
  assert.deepStrictEqual(srs.clozeSplit(text), [
    "A ação prescreve em [[oito anos]] contados do fim do mandato.",
    "A ação prescreve em oito anos contados do [[fim do mandato]].",
  ]);
  assert.deepStrictEqual(srs.clozeSplit("sem lacuna"), []);
  assert.strictEqual(srs.clozePlain(text), "A ação prescreve em [...] contados do [...].");
  assert.deepStrictEqual(srs.clozeAnswers(text), ["oito anos", "fim do mandato"]);
  const one = srs.clozeSplit(text)[0];
  assert(srs.clozeRenderHTML(`<p>${one}</p>`, false).includes('class="cloze-blank"'));
  assert(!srs.clozeRenderHTML(`<p>${one}</p>`, false).includes("oito anos"), "a resposta não aparece antes de mostrar");
  assert(srs.clozeRenderHTML(`<p>${one}</p>`, true).includes('<mark class="cloze-answer">oito anos</mark>'));
});

console.log(`flashcards-srs-tests: ${count} testes passaram.`);
