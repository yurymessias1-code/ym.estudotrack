/*
 * Repetição espaçada dos flashcards por DATA e cartões com lacuna (cloze).
 *
 * Funções puras (sem DOM nem estado global), carregadas antes do app.js e testadas em Node.
 *
 * Como funciona o agendamento:
 *  - Cada cartão tem dueDate (dia da próxima revisão), intervalDays (intervalo atual), ease (fator de
 *    crescimento) e lapses (quantas vezes foi esquecido).
 *  - Quatro respostas: errei (volta hoje), difícil, bom e fácil. Acertando, o intervalo cresce
 *    (intervalo × ease). O primeiro intervalo depende da dificuldade do cartão (Configurações).
 *  - Cartões antigos (regra por contagem de cartões) são convertidos uma única vez, a partir de hoje.
 */

const SRS_FIRST_DEFAULT = { hard: 1, medium: 2, easy: 3 };
const SRS_START_EASE = { hard: 2.2, medium: 2.5, easy: 2.8 };
const SRS_MAX_DAYS = 365;
const SRS_GRADES = ["again", "hard", "good", "easy"];

function srsPad(value) {
  return String(value).padStart(2, "0");
}

function srsAddDays(iso, days) {
  const [year, month, day] = String(iso).split("-").map(Number);
  const date = new Date(year, month - 1, day + Number(days || 0));
  return `${date.getFullYear()}-${srsPad(date.getMonth() + 1)}-${srsPad(date.getDate())}`;
}

function srsDiffDays(fromIso, toIso) {
  const [fy, fm, fd] = String(fromIso).split("-").map(Number);
  const [ty, tm, td] = String(toIso).split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

function srsIsDue(card, todayIso) {
  return String(card.dueDate || "") <= todayIso;
}

function srsIsOverdue(card, todayIso) {
  return Boolean(card.dueDate) && String(card.dueDate) < todayIso;
}

function srsNormalizeSettings(raw) {
  const settings = raw || {};
  const valid = settings.srsVersion === 1;
  const read = (key) => {
    const value = Math.round(Number(settings.intervals?.[key]));
    return valid && value >= 1 ? Math.min(value, 99) : SRS_FIRST_DEFAULT[key];
  };
  return {
    reviewCounter: Number(settings.reviewCounter || 0),
    srsVersion: 1,
    intervals: { hard: read("hard"), medium: read("medium"), easy: read("easy") },
  };
}

function srsFirstInterval(card, intervals) {
  const key = SRS_FIRST_DEFAULT[card.difficulty] ? card.difficulty : "medium";
  return Math.max(1, Math.round(Number(intervals?.[key]) || SRS_FIRST_DEFAULT[key]));
}

function srsStartEase(card) {
  return SRS_START_EASE[card.difficulty] || SRS_START_EASE.medium;
}

/** Novo agendamento do cartão depois de uma resposta: again | hard | good | easy. */
function srsSchedule(card, grade, todayIso, intervals) {
  const previous = Math.max(0, Math.round(Number(card.intervalDays) || 0));
  const first = srsFirstInterval(card, intervals);
  let ease = Number(card.ease) || srsStartEase(card);
  let lapses = Number(card.lapses) || 0;
  let interval;
  if (grade === "again") {
    interval = 0;
    ease = Math.max(1.3, ease - 0.2);
    lapses += 1;
  } else if (grade === "hard") {
    interval = previous <= 0 ? Math.max(1, Math.round(first / 2)) : Math.max(previous + 1, Math.round(previous * 1.2));
    ease = Math.max(1.3, ease - 0.15);
  } else if (grade === "easy") {
    interval = previous <= 0 ? first * 2 : Math.max(previous + 2, Math.round(previous * ease * 1.3));
    ease = Math.min(3.2, ease + 0.15);
  } else {
    interval = previous <= 0 ? first : Math.max(previous + 1, Math.round(previous * ease));
  }
  interval = Math.min(SRS_MAX_DAYS, interval);
  return { dueDate: srsAddDays(todayIso, interval), intervalDays: interval, ease: Math.round(ease * 100) / 100, lapses };
}

function srsIntervalLabel(days) {
  const n = Math.round(Number(days) || 0);
  if (n <= 0) return "hoje";
  if (n === 1) return "1 dia";
  if (n < 30) return `${n} dias`;
  if (n < 365) {
    const months = Math.round(n / 30);
    return months === 1 ? "1 mês" : `${months} meses`;
  }
  return "1 ano";
}

/** Rótulos dos quatro botões: quanto tempo até o cartão voltar para cada resposta. */
function srsPreview(card, todayIso, intervals) {
  const out = {};
  SRS_GRADES.forEach((grade) => {
    out[grade] = srsIntervalLabel(srsSchedule(card, grade, todayIso, intervals).intervalDays);
  });
  return out;
}

/** "hoje", "amanhã", "em 5 dias" ou "atrasado há 2 dias". */
function srsDueLabel(card, todayIso) {
  const diff = srsDiffDays(todayIso, card.dueDate || todayIso);
  if (diff < 0) return `atrasado há ${-diff} ${diff === -1 ? "dia" : "dias"}`;
  if (diff === 0) return "hoje";
  if (diff === 1) return "amanhã";
  return `em ${diff} dias`;
}

/** Converte, uma única vez, um cartão da regra antiga (contagem de cartões) para datas, a partir de hoje. */
function srsMigrateLegacy(card, counter, todayIso) {
  const wait = Math.max(0, Math.round(Number(card.nextDueReviewNumber || 0) - Number(counter || 0)));
  return {
    srs: 1,
    dueDate: srsAddDays(todayIso, wait),
    intervalDays: wait,
    ease: srsStartEase(card),
    lapses: Number(card.wrong) || 0,
    reviewedAt: Number(card.reviewedAt) || 0,
  };
}

/* ------------------------------------------------------------------ */
/* Cartões com lacuna: o texto marca a resposta com [[colchetes duplos]] */
/* ------------------------------------------------------------------ */

const CLOZE_PATTERN = /\[\[([^\[\]]+?)\]\]/g;

function clozeCount(text) {
  return (String(text || "").match(CLOZE_PATTERN) || []).length;
}

/** Um texto com N lacunas vira N textos, cada um escondendo só uma lacuna (as outras ficam visíveis). */
function clozeSplit(text) {
  const source = String(text || "");
  const matches = [...source.matchAll(CLOZE_PATTERN)];
  return matches.map((_, keep) => {
    let index = -1;
    return source.replace(CLOZE_PATTERN, (whole, inner) => {
      index += 1;
      return index === keep ? whole : inner;
    });
  });
}

/** Frente/verso em HTML: lacuna escondida "[...]" ou a resposta destacada. O texto já deve estar escapado. */
function clozeRenderHTML(html, reveal) {
  return String(html || "").replace(CLOZE_PATTERN, (whole, inner) =>
    reveal ? `<mark class="cloze-answer">${inner}</mark>` : '<span class="cloze-blank" aria-label="lacuna">[...]</span>'
  );
}

/** Texto simples para listas e busca: a lacuna aparece como [...]. */
function clozePlain(text) {
  return String(text || "").replace(CLOZE_PATTERN, "[...]");
}

/** Respostas escondidas, para a busca achar pelo conteúdo. */
function clozeAnswers(text) {
  return [...String(text || "").matchAll(CLOZE_PATTERN)].map((match) => match[1]);
}

if (typeof module !== "undefined") {
  module.exports = {
    SRS_GRADES,
    srsAddDays,
    srsDiffDays,
    srsIsDue,
    srsIsOverdue,
    srsNormalizeSettings,
    srsSchedule,
    srsIntervalLabel,
    srsPreview,
    srsDueLabel,
    srsMigrateLegacy,
    clozeCount,
    clozeSplit,
    clozeRenderHTML,
    clozePlain,
    clozeAnswers,
  };
}
