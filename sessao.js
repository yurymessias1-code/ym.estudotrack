/*
 * Salvar o que foi estudado na hora de registrar o tempo (Pomodoro, registro manual e registro rápido).
 * Ao terminar um foco, uma janela pergunta matéria e assunto e permite criar os dois na hora,
 * sem passar pela aba Matérias. As sessões ainda sem destino ficam guardadas no estado (sincronizado com a conta) até serem salvas.
 * Carregado depois do push.js e antes do app.js.
 */

const SESSION_NEW = "__new__";
const SESSION_STORE_PREFIX = "ymEstudos.pendingSessions.";
const SESSION_MAX_PENDING = 20;
const SESSION_FALLBACK_COLORS = ["#0f766e", "#2563eb", "#c2410c", "#7c3aed", "#be123c", "#4d7c0f", "#0369a1", "#a16207"];

/* ------------------------------------------------------------------ */
/* Lógica pura                                                         */
/* ------------------------------------------------------------------ */

function sessionClean(name) {
  return String(name || "").replace(/\s+/g, " ").trim().slice(0, 120);
}

/**
 * Decide o destino do tempo estudado a partir do que a pessoa escolheu ou digitou.
 * Nomes novos que coincidem (sem diferenciar maiúsculas e acentos) com um já existente reaproveitam o existente.
 * Devolve o que usar e o que precisa ser criado, sem alterar nada.
 */
function sessionResolveTarget({ subjects = [], topics = [], subjectId = "", topicId = "", newSubjectName = "", newTopicName = "" }) {
  const typedTopic = sessionClean(newTopicName);
  const typedSubject = sessionClean(newSubjectName);
  const fail = (error) => ({ ok: false, error });

  let resolvedSubjectId = "";
  let subjectName = "";
  let resolvedTopicId = "";
  let topicName = "";

  const chosenTopic = topicId && topicId !== SESSION_NEW ? topics.find((topic) => topic.id === topicId) : null;
  if (topicId && topicId !== SESSION_NEW && !chosenTopic) return fail("O assunto escolhido não existe mais.");

  if (subjectId === SESSION_NEW) {
    if (!typedSubject) return fail("Escreva o nome da nova matéria.");
    const same = subjects.find((subject) => hojeNorm(subject.name) === hojeNorm(typedSubject));
    if (same) resolvedSubjectId = same.id;
    else subjectName = typedSubject;
  } else if (chosenTopic && !typedTopic) {
    resolvedSubjectId = chosenTopic.subjectId;
  } else if (subjectId) {
    if (!subjects.some((subject) => subject.id === subjectId)) return fail("A matéria escolhida não existe mais.");
    resolvedSubjectId = subjectId;
  } else {
    return fail("Escolha a matéria estudada.");
  }

  if (typedTopic) {
    const same = resolvedSubjectId ? topics.find((topic) => topic.subjectId === resolvedSubjectId && hojeNorm(topic.name) === hojeNorm(typedTopic)) : null;
    if (same) resolvedTopicId = same.id;
    else topicName = typedTopic;
  } else if (topicId === SESSION_NEW) {
    return fail("Escreva o nome do novo assunto.");
  } else if (chosenTopic) {
    resolvedTopicId = chosenTopic.id;
  }

  return { ok: true, subjectId: resolvedSubjectId, subjectName, topicId: resolvedTopicId, topicName };
}

/**
 * Onde o tempo de um foco "de revisão" é registrado: na matéria/assunto das próprias revisões marcadas
 * (um destino por assunto distinto; revisão sem matéria válida fica de fora). Função pura.
 */
function sessionRevisionTargets(picked, subjects, topics) {
  const targets = new Map();
  (picked || []).forEach((revision) => {
    if (!(subjects || []).some((subject) => subject.id === revision.subjectId)) return;
    const topicOk = revision.topicId && (topics || []).some((topic) => topic.id === revision.topicId && topic.subjectId === revision.subjectId);
    const topicId = topicOk ? revision.topicId : "";
    const key = `${revision.subjectId}|${topicId}`;
    const entry = targets.get(key) || { subjectId: revision.subjectId, topicId, revisions: [] };
    entry.revisions.push(revision);
    targets.set(key, entry);
  });
  return [...targets.values()];
}

/** Divide os minutos entre N destinos sem perder nenhum: o resto vai para os primeiros; destinos sem minuto saem. */
function sessionSplitMinutes(total, count) {
  const minutes = Math.max(0, Math.round(Number(total) || 0));
  if (!count) return [];
  const base = Math.floor(minutes / count);
  const rest = minutes - base * count;
  return Array.from({ length: count }, (_, index) => base + (index < rest ? 1 : 0)).filter((value) => value > 0);
}

/**
 * Revisões que podem ser marcadas como feitas ao terminar um foco: as pendentes que já venceram
 * e as que vencem nos próximos dias (a pessoa pode ter adiantado). As do assunto/matéria escolhidos vêm primeiro.
 * Pura: recebe as revisões e devolve a lista ordenada, com o texto de prazo.
 */
function sessionRevisionOrder(revisions, today, { subjectId = "", topicId = "", windowDays = 14, max = 15 } = {}) {
  const day = (iso) => {
    const [y, m, d] = String(iso).split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
  };
  const rank = (revision) => (topicId && revision.topicId === topicId ? 0 : subjectId && revision.subjectId === subjectId ? 1 : 2);
  return (revisions || [])
    .filter((revision) => revision.status === "pending" && day(revision.dueDate) - day(today) <= windowDays)
    .map((revision) => {
      const diff = day(revision.dueDate) - day(today);
      const when = diff < 0 ? `atrasada ${-diff} ${diff === -1 ? "dia" : "dias"}` : diff === 0 ? "hoje" : diff === 1 ? "amanhã" : `em ${diff} dias`;
      return { revision, diff, when, rank: rank(revision) };
    })
    .sort((a, b) => a.rank - b.rank || Number(a.diff > 0) - Number(b.diff > 0) || a.diff - b.diff)
    .slice(0, max);
}

/* ------------------------------------------------------------------ */
/* Criação de matéria e assunto na hora                                */
/* ------------------------------------------------------------------ */

function sessionNextColor() {
  const presets = typeof $$ === "function" ? $$("[data-subject-color]").map((button) => button.dataset.subjectColor).filter(Boolean) : [];
  const palette = presets.length ? presets : SESSION_FALLBACK_COLORS;
  return palette[state.subjects.length % palette.length];
}

function sessionDefaultGoal() {
  const goal = Number(typeof $ === "function" ? $("#subjectGoal")?.defaultValue : 0);
  return Number.isFinite(goal) && goal > 0 ? goal : 5;
}

/** Cria o que o resolvedor pediu. Quem chama salva o estado. */
function sessionCommitTarget(target) {
  let subjectId = target.subjectId;
  if (target.subjectName) {
    subjectId = uid();
    state.subjects.push({ id: subjectId, name: target.subjectName, color: sessionNextColor(), goalHours: sessionDefaultGoal() });
  }
  let topicId = target.topicId;
  if (target.topicName) {
    topicId = uid();
    state.topics.push({ id: topicId, subjectId, name: target.topicName, priority: "Média" });
  }
  return { subjectId, topicId, createdSubject: Boolean(target.subjectName), createdTopic: Boolean(target.topicName) };
}

/** Para os formulários com campo "assunto novo" digitado: devolve matéria e assunto já criados. */
function sessionApplyTypedTopic(subjectId, typedName) {
  const target = sessionResolveTarget({ subjects: state.subjects, topics: state.topics, subjectId, newTopicName: typedName });
  if (!target.ok) return target;
  const done = sessionCommitTarget(target);
  return { ok: true, subjectId: done.subjectId, topicId: done.topicId, createdTopic: done.createdTopic };
}

/* ------------------------------------------------------------------ */
/* Sessões aguardando destino (guardadas no estado, vão para a conta)  */
/* ------------------------------------------------------------------ */

function sessionStoreKey() {
  return `${SESSION_STORE_PREFIX}${state?.profile?.id || "default"}`;
}

/** Limpa e valida uma lista de sessões (do estado, do backup ou da cópia antiga deste aparelho). */
function sessionPendingNormalize(list) {
  return (Array.isArray(list) ? list : [])
    .filter((item) => item && item.id && Number(item.minutes) >= 1)
    .map((item) => ({
      id: String(item.id),
      minutes: Math.min(600, Math.round(Number(item.minutes))),
      date: cycleIsISO(item.date) ? item.date : cycleToday(),
      endedAt: String(item.endedAt || ""),
      cycle: Number(item.cycle) || 0,
      subjectId: String(item.subjectId || ""),
      topicId: String(item.topicId || ""),
      competitionId: String(item.competitionId || ""),
      source: String(item.source || "Pomodoro"),
      note: String(item.note || ""),
    }));
}

/**
 * As sessões aguardando destino agora fazem parte do estado (`state.pendingSessions`): vão para o
 * Supabase e para o backup em arquivo, e aparecem em outro navegador. Versões antigas guardavam
 * a fila só no localStorage; na primeira leitura ela é trazida para o estado e a cópia antiga some.
 */
function sessionLegacyMigrate() {
  if (typeof state === "undefined" || !state) return;
  let raw = null;
  try {
    raw = localStorage.getItem(sessionStoreKey());
  } catch {
    return;
  }
  if (raw === null) return;
  let legacy = [];
  try {
    legacy = sessionPendingNormalize(JSON.parse(raw));
  } catch {
    legacy = [];
  }
  const current = sessionPendingNormalize(state.pendingSessions);
  const known = new Set(current.map((item) => item.id));
  const merged = [...current, ...legacy.filter((item) => !known.has(item.id))].slice(-SESSION_MAX_PENDING);
  state.pendingSessions = merged;
  if (merged.length !== current.length && typeof saveState === "function") saveState();
  try {
    localStorage.removeItem(sessionStoreKey());
  } catch {
    /* sem armazenamento: a cópia antiga fica, mas já foi trazida para o estado */
  }
}

function sessionPendingRead() {
  sessionLegacyMigrate();
  return sessionPendingNormalize(typeof state !== "undefined" && state ? state.pendingSessions : []);
}

function sessionPendingWrite(list) {
  state.pendingSessions = sessionPendingNormalize(list).slice(-SESSION_MAX_PENDING);
  if (typeof saveState === "function") saveState();
}

/**
 * Chamado pelo Pomodoro quando um foco termina. Retorna true se a sessão ficou aguardando
 * a escolha de matéria e assunto (e false se deve ser salva direto, como antes).
 */
function sessionAskBeforeSave(entry) {
  const ask = !state?.cycleSettings || state.cycleSettings.askAtSave !== false;
  if (!ask && entry.subjectId) return false;
  const list = sessionPendingRead();
  list.push({
    id: entry.id,
    minutes: entry.minutes,
    date: entry.date,
    endedAt: new Date().toISOString(),
    cycle: entry.cycle || 0,
    subjectId: entry.subjectId || "",
    topicId: entry.topicId || "",
    competitionId: entry.competitionId || "",
    source: entry.source || "Pomodoro",
    note: entry.note || "",
  });
  sessionPendingWrite(list);
  cycleUI.sessionModalOpen = true;
  try {
    renderSessionUI();
  } catch (error) {
    console.error("Sessão (janela):", error);
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Janela "O que você estudou?"                                        */
/* ------------------------------------------------------------------ */

function sessionRefreshTopics(selectedTopicId = "") {
  const subjectId = $("#ssSubject").value;
  const topics = subjectId && subjectId !== SESSION_NEW ? state.topics.filter((topic) => topic.subjectId === subjectId) : [];
  $("#ssTopic").innerHTML =
    `<option value="">Sem assunto específico</option>` +
    topics.map((topic) => `<option value="${topic.id}">${escapeHTML(topic.name)}</option>`).join("") +
    `<option value="${SESSION_NEW}">+ Novo assunto…</option>`;
  const valid = selectedTopicId === SESSION_NEW || topics.some((topic) => topic.id === selectedTopicId);
  $("#ssTopic").value = valid ? selectedTopicId : "";
  sessionToggleNewFields();
  sessionRenderRevisions();
}

/* ------------------------------------------------------------------ */
/* "Esse tempo foi uma revisão": marcar as revisões feitas              */
/* ------------------------------------------------------------------ */

function sessionCheckedRevisionIds() {
  return $$("#ssRevisionList input[data-ss-revision]:checked").map((input) => input.value);
}

function sessionRenderRevisions() {
  const block = $("#ssRevisionBlock");
  const list = $("#ssRevisionList");
  if (!block || !list || typeof sessionRevisionOrder !== "function") return;
  const checked = new Set(sessionCheckedRevisionIds());
  const subjectChoice = $("#ssSubject")?.value || "";
  const topicChoice = $("#ssTopic")?.value || "";
  const rows = sessionRevisionOrder(state.revisions, cycleToday(), {
    subjectId: subjectChoice && subjectChoice !== SESSION_NEW ? subjectChoice : "",
    topicId: topicChoice && topicChoice !== SESSION_NEW ? topicChoice : "",
  });
  block.classList.toggle("hidden", !rows.length);
  if (!rows.length) {
    $("#ssIsRevision").checked = false;
    $("#ssRevisionBox").classList.add("hidden");
    list.innerHTML = "";
    return;
  }
  list.innerHTML = rows
    .map(
      ({ revision, when, diff }) => `
        <label class="checkbox-line session-revision-row ${diff < 0 ? "is-late" : ""}">
          <input type="checkbox" data-ss-revision value="${revision.id}" ${checked.has(revision.id) ? "checked" : ""} />
          <span>${escapeHTML(revisionLabel(revision))} <small class="muted-note">${escapeHTML(revisionStageLabel(revision))} · ${escapeHTML(when)}</small></span>
        </label>`
    )
    .join("");
  sessionRenderRevisionTarget();
}

/** Mostra onde o tempo será registrado, conforme as revisões marcadas. */
function sessionRenderRevisionTarget() {
  const hint = $("#ssRevisionTarget");
  if (!hint) return;
  const picked = sessionCheckedRevisionIds().map((id) => state.revisions.find((revision) => revision.id === id)).filter(Boolean);
  const targets = sessionRevisionTargets(picked, state.subjects, state.topics);
  hint.textContent = targets.length
    ? `O tempo será registrado em: ${targets.map((target) => (target.topicId ? getTopicLabel(target.topicId) : getSubject(target.subjectId)?.name || "")).join(" e ")}. Essa revisão não gera outra revisão amanhã.`
    : "O tempo será registrado na matéria e no assunto das revisões que você marcar.";
}

function sessionToggleRevisionBox() {
  const on = $("#ssIsRevision").checked;
  $("#ssRevisionBox").classList.toggle("hidden", !on);
  if (!on) $$("#ssRevisionList input[data-ss-revision]").forEach((input) => (input.checked = false));
  sessionRenderRevisionTarget();
}

function sessionToggleNewFields() {
  $("#ssNewSubjectLabel").classList.toggle("hidden", $("#ssSubject").value !== SESSION_NEW);
  $("#ssNewTopicLabel").classList.toggle("hidden", $("#ssTopic").value !== SESSION_NEW);
}

function sessionFillForm(item, queue) {
  const last = cycleUI.sessionLast || {};
  let subjectId = item.subjectId;
  let topicId = item.topicId;
  if (!subjectId) {
    subjectId = last.subjectId || "";
    topicId = last.topicId || "";
  }
  if (!state.subjects.some((subject) => subject.id === subjectId)) {
    subjectId = "";
    topicId = "";
  }
  $("#ssSubject").innerHTML =
    `<option value="">Escolha a matéria</option>` +
    state.subjects.map((subject) => `<option value="${subject.id}">${escapeHTML(subject.name)}</option>`).join("") +
    `<option value="${SESSION_NEW}">+ Nova matéria…</option>`;
  $("#ssSubject").value = subjectId || (state.subjects.length ? "" : SESSION_NEW);
  sessionRefreshTopics(topicId);
  $("#ssNewSubject").value = "";
  $("#ssNewTopic").value = "";
  $("#ssMinutes").value = item.minutes;
  $("#ssNote").value = item.note;
  if ($("#ssIsRevision")) {
    $("#ssIsRevision").checked = false;
    $("#ssRevisionBox").classList.add("hidden");
    $("#ssRevisionResult").value = "ok";
    sessionRenderRevisions();
  }
  $("#sessionModalEyebrow").textContent = queue > 1 ? `Sessão 1 de ${queue}` : "Foco concluído";
  const when = item.endedAt ? new Date(item.endedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
  $("#sessionSummary").textContent = `${item.minutes} min de foco${item.cycle ? ` (ciclo ${item.cycle})` : ""} · ${formatDate(item.date)}${when ? ` às ${when}` : ""}. Diga o que você estudou para o tempo contar nos seus números.`;
}

function renderSessionModal() {
  const modal = $("#sessionModal");
  if (!modal) return;
  const list = sessionPendingRead();
  const authenticated = typeof isProfileAuthenticated === "function" && isProfileAuthenticated();
  if (authenticated && list.length && !cycleUI.sessionAutoOpened) {
    cycleUI.sessionAutoOpened = true;
    cycleUI.sessionModalOpen = true;
  }
  const open = authenticated && list.length > 0 && cycleUI.sessionModalOpen;
  const wasOpen = !modal.classList.contains("hidden");
  const returnFocus = document.activeElement;
  modal.classList.toggle("hidden", !open);
  document.body.classList.toggle("modal-open", open);
  if (!open) {
    cycleUI.sessionItemId = "";
    if (wasOpen) modalClose(modal);
    return;
  }
  if (!wasOpen) modalOpen(modal, { returnFocus });
  const item = list[0];
  // O contador acompanha a fila (um novo foco pode terminar com a janela aberta) sem refazer o formulário.
  $("#sessionModalEyebrow").textContent = list.length > 1 ? `Sessão 1 de ${list.length}` : "Foco concluído";
  if (cycleUI.sessionItemId === item.id) return; // já preenchida: não apaga o que a pessoa digitou
  cycleUI.sessionItemId = item.id;
  sessionFillForm(item, list.length);
  window.setTimeout(() => ($("#ssSubject").value ? $("#ssMinutes") : $("#ssSubject")).focus(), 30);
}

function renderSessionBar() {
  const bar = $("#sessionBar");
  if (!bar) return;
  const count = sessionPendingRead().length;
  const authenticated = typeof isProfileAuthenticated === "function" && isProfileAuthenticated();
  const show = authenticated && count > 0 && !cycleUI.sessionModalOpen;
  bar.classList.toggle("hidden", !show);
  if (!show) return;
  bar.innerHTML = `
    <div><strong>Sessão para salvar:</strong> ${cyclePlural(count, "foco concluído", "focos concluídos")} ainda sem destino. Diga o que você estudou para o tempo contar.</div>
    <div class="inline-actions"><button class="button primary" data-cycle-action="sessionOpen" type="button">Escolher o que estudei</button></div>`;
}

function renderSessionUI() {
  const ask = $("#askAtSave");
  if (ask) ask.checked = state.cycleSettings.askAtSave !== false;
  renderSessionModal();
  renderSessionBar();
}

function sessionSubmit() {
  const list = sessionPendingRead();
  const item = list[0];
  if (!item) return;
  const minutes = Math.round(Number($("#ssMinutes").value));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) {
    showToast("Informe de 1 a 600 minutos.");
    return;
  }
  const pickedIds = $("#ssIsRevision")?.checked ? sessionCheckedRevisionIds() : [];
  const picked = pickedIds.map((id) => state.revisions.find((revision) => revision.id === id)).filter((revision) => revision && revision.status === "pending");
  let subjectChoice = $("#ssSubject").value;
  let topicChoice = $("#ssTopic").value;
  if ($("#ssIsRevision")?.checked && !picked.length) {
    showToast("Marque qual revisão você fez, ou desmarque \"Esse tempo foi uma revisão\".");
    return;
  }
  // Foco de revisão: o tempo vai para a matéria/assunto das revisões marcadas (o app entende o que foi estudado).
  const revisionTargets = sessionRevisionTargets(picked, state.subjects, state.topics);
  let done = null;
  if (!revisionTargets.length) {
    const target = sessionResolveTarget({
      subjects: state.subjects,
      topics: state.topics,
      subjectId: subjectChoice,
      topicId: topicChoice,
      newSubjectName: subjectChoice === SESSION_NEW ? $("#ssNewSubject").value : "",
      newTopicName: topicChoice === SESSION_NEW ? $("#ssNewTopic").value : "",
    });
    if (!target.ok) {
      showToast(target.error);
      return;
    }
    done = sessionCommitTarget(target);
  }
  // Revisões marcadas: recebem o check e a próxima data é agendada pela regra de sempre.
  const result = $("#ssRevisionResult")?.value || "ok";
  const reviewed = picked.map((revision) => ({ revision, label: revisionLabel(revision), done: quickReviewRevision(revision.id, result) })).filter((entry) => entry.done);
  let note = sessionClean($("#ssNote").value).slice(0, 200);
  if (reviewed.length && !note) note = sessionClean(`Revisão: ${reviewed.map((entry) => entry.label).join("; ")}`).slice(0, 200);
  const baseLog = { competitionId: item.competitionId, date: item.date, source: item.source, note, createdAt: new Date().toISOString() };
  const reviewedIds = reviewed.map((entry) => entry.revision.id);
  if (revisionTargets.length) {
    const shares = sessionSplitMinutes(minutes, revisionTargets.length);
    revisionTargets.slice(0, shares.length).forEach((target, index) => {
      // revision: true => este estudo é revisão e NÃO abre uma nova cadeia de revisão no dia seguinte.
      state.studyLogs.push({ id: uid(), subjectId: target.subjectId, topicId: target.topicId, minutes: shares[index], ...baseLog, revision: true, revisionIds: reviewedIds });
    });
    done = { subjectId: revisionTargets[0].subjectId, topicId: revisionTargets[0].topicId, createdSubject: false, createdTopic: false };
  } else {
    state.studyLogs.push({ id: uid(), subjectId: done.subjectId, topicId: done.topicId, minutes, ...baseLog, ...(reviewed.length ? { revision: true, revisionIds: reviewedIds } : {}) });
  }
  const rest = list.slice(1);
  sessionPendingWrite(rest);
  cycleUI.sessionLast = { subjectId: done.subjectId, topicId: done.topicId };
  cycleUI.sessionItemId = "";
  if (!rest.length) cycleUI.sessionModalOpen = false;
  saveState();
  render();
  const label = revisionTargets.length > 1 ? `${revisionTargets.length} assuntos` : done.topicId ? getTopicLabel(done.topicId) : getSubject(done.subjectId)?.name || "";
  const created = [done.createdSubject ? "matéria" : "", done.createdTopic ? "assunto" : ""].filter(Boolean).join(" e ");
  const revisionNote = reviewed.length
    ? reviewed.length === 1
      ? ` ${cycleRatedMessage({ ...reviewed[0].done }).replace(/^(Esqueci|Difícil|Bom|Fácil)\./, "Revisão marcada como $1.")}`
      : ` ${reviewed.length} revisões marcadas como feitas.`
    : "";
  showToast(`${minutes} min salvos em ${label}.${revisionNote}${created ? ` Criamos ${created === "matéria e assunto" ? "a matéria e o assunto" : created === "matéria" ? "a matéria" : "o assunto"} para você.` : ""}${rest.length ? ` Faltam ${cyclePlural(rest.length, "sessão", "sessões")}.` : ""}`);
}

function handleSessionAction(type) {
  if (type === "sessionLater") {
    cycleUI.sessionModalOpen = false;
    renderSessionUI();
    return true;
  }
  if (type === "sessionOpen") {
    cycleUI.sessionModalOpen = true;
    cycleUI.sessionItemId = "";
    renderSessionUI();
    return true;
  }
  if (type === "sessionDiscard") {
    const list = sessionPendingRead();
    if (!list.length || !window.confirm(`Descartar esta sessão de ${list[0].minutes} min? O tempo não será registrado.`)) return true;
    sessionPendingWrite(list.slice(1));
    cycleUI.sessionItemId = "";
    if (list.length === 1) cycleUI.sessionModalOpen = false;
    renderSessionUI();
    showToast("Sessão descartada.");
    return true;
  }
  return false;
}

function bindSessionEvents() {
  $("#sessionForm").addEventListener("submit", (event) => {
    event.preventDefault();
    sessionSubmit();
  });
  $("#ssSubject").addEventListener("change", () => {
    sessionRefreshTopics("");
    if ($("#ssSubject").value === SESSION_NEW) $("#ssNewSubject").focus();
  });
  $("#ssIsRevision")?.addEventListener("change", sessionToggleRevisionBox);
  $("#ssRevisionList")?.addEventListener("change", sessionRenderRevisionTarget);
  $("#ssTopic").addEventListener("change", () => {
    sessionRenderRevisions();
    sessionToggleNewFields();
    if ($("#ssTopic").value === SESSION_NEW) $("#ssNewTopic").focus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("#sessionModal").classList.contains("hidden")) handleSessionAction("sessionLater");
  });
  const ask = $("#askAtSave");
  if (ask) {
    ask.addEventListener("change", () => {
      state.cycleSettings.askAtSave = ask.checked;
      saveState();
      showToast(ask.checked ? "Vou perguntar o que você estudou ao terminar cada foco." : "Os focos serão salvos direto com a matéria e o assunto escolhidos antes de iniciar.");
    });
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { sessionClean, sessionResolveTarget, sessionPendingNormalize, sessionRevisionOrder, sessionRevisionTargets, sessionSplitMinutes };
}
