const PROFILE_ROOT_KEY = "ymEstudos.profiles.v1";
const PROFILE_KEY_PREFIX = "ymEstudos.profile.";
const ACTIVE_SESSION_PROFILE_KEY = "ymEstudos.activeSessionProfile.v1";
const SUPABASE_PROFILE_PREFIX = "supabase-";
const REMOTE_SAVE_DEBOUNCE_MS = 900;
const FORM_DRAFT_DEBOUNCE_MS = 500;
const SOURCE_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
const SOURCE_TEXT_LIMIT = 180000;
const LEGAL_IMAGE_MAX_BYTES = 2_500_000;
const GLOBAL_SEARCH_LIMIT = 10;
const PDFJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const PDFJS_WORKER_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const ONLINE_PASSWORD_HINT = "Use uma senha com 8+ caracteres, maiuscula, minuscula, numero e simbolo.";
const SUPABASE_FALLBACK_SESSION_KEY = "estudosTrack.supabaseFallbackSession.v1";
const STATE_BACKUP_KEY_PREFIX = "ymEstudos.stateBackup.";
const MEANINGFUL_STATE_BACKUP_KEY_PREFIX = "ymEstudos.meaningfulStateBackup.";
const AUXILIARY_BACKUP_KEY_PREFIX = "ymEstudos.auxBackup.";
const AUXILIARY_BACKUP_INDEX_KEY = "ymEstudos.auxBackup.index.v1";
const AUXILIARY_BACKUP_DB_NAME = "estudosTrackAuxiliaryBackups";
const AUXILIARY_BACKUP_DB_VERSION = 1;
const AUXILIARY_BACKUP_STORE = "snapshots";
const AUXILIARY_BACKUP_MAX_PER_PROFILE = 12; // cópias automáticas guardadas por perfil (no IndexedDB)
const AUXILIARY_BACKUP_MAX_SPECIAL = 6; // cópias manuais e de "antes de restaurar": não são empurradas pelas automáticas
const AUXILIARY_BACKUP_LOCAL_FALLBACK_MAX = 2; // só se o navegador não tiver IndexedDB
const AUXILIARY_BACKUP_MIN_INTERVAL_MS = 10 * 60 * 1000;
const AUXILIARY_BACKUP_LAST_KEY_PREFIX = "ymEstudos.auxLast.";
const AUXILIARY_KIND_LABELS = {
  auto: "Cofre auxiliar IndexedDB",
  manual: "Cofre auxiliar: backup manual",
  "antes-de-restaurar": "Cofre auxiliar: cópia de antes de restaurar",
};
const FORM_DRAFT_KEY_PREFIX = "ymEstudos.formDraft.";
const POMODORO_CHECKPOINT_KEY_PREFIX = "ymEstudos.pomodoroCheckpoint.";
const POMODORO_CHECKPOINT_VERSION = 1;
const LOCAL_NEWER_GRACE_MS = 1500;
const REMOTE_SAVE_RETRY_MS = 8000;
const REMOTE_SAVE_MAX_RETRIES = 4;

const titles = {
  dashboard: "Visão geral",
  controle: "Controle",
  plano: "Matérias",
  concursos: "Concursos",
  edital: "Edital",
  hoje: "Hoje",
  semana: "Plano semanal",
  questoes: "Questões",
  erros: "Caderno de erros",
  revisao: "Revisão",
  leiseca: "Lei seca",
  flashcards: "Flashcards",
  anotacoes: "Anotações",
  jurisprudencias: "Jurisprudências",
  pomodoro: "Pomodoro",
  relatorios: "Relatórios",
  conta: "Conta",
};
const APP_TITLE = "estudos track";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const uid = () => {
  const randomUUID = globalThis.crypto?.randomUUID;
  return typeof randomUUID === "function" ? randomUUID.call(globalThis.crypto) : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

let state = loadState();
let formDraftTimer = null;
let restoringFormDraft = false;
let draftRestoreNoticeShown = false;
let restoredPomodoroProfileId = "";
let localRecoveryCandidateCache = [];
let timer = {
  interval: null,
  running: false,
  mode: "focus",
  remaining: state.settings.focusMinutes * 60,
  elapsedFocusSeconds: 0,
  elapsedSinceLongBreakSeconds: 0,
  cycle: 1,
  subjectId: "",
  topicId: "",
  competitionId: "",
  lastTickAt: 0,
};
const syncingSources = new Set();
let pomodoroAudioContext = null;
let lofiTickInterval = null;
let lofiTickStep = 0;
let pdfJsLoadPromise = null;
let remoteStore = {
  client: null,
  enabled: false,
  usingFallbackClient: false,
  user: null,
  saveTimer: null,
  retryTimer: null,
  retryCount: 0,
  syncing: false,
  pendingSave: false,
  baseUpdatedAt: "",
  lastRefreshAt: 0,
  refreshing: false,
  recoveryMode: false,
  syncStatus: "local",
  lastSyncAt: "",
  lastSyncError: "",
};

function todayISO() {
  return toISODate(new Date());
}

function toISODate(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function parseISODate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatDate(value) {
  if (!value) return "";
  return parseISODate(value).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function formatShortDate(value) {
  return parseISODate(value).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "");
}

function formatMinutes(minutes) {
  const safe = Math.max(0, Math.round(minutes || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h && m) return `${h}h ${m}min`;
  if (h) return `${h}h`;
  return `${m}min`;
}

function percent(value) {
  if (!Number.isFinite(value)) return "0%";
  return `${Math.round(value)}%`;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function loadState() {
  sessionStorage.removeItem(ACTIVE_SESSION_PROFILE_KEY);
  return createEmptyState();
}

function readJSON(key) {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

function getSupabaseSettings() {
  const config = globalThis.ESTUDOS_TRACK_SUPABASE || {};
  const url = String(config.url || "").trim();
  const anonKey = String(config.anonKey || "").trim();
  return {
    url,
    anonKey,
    table: String(config.table || "study_profiles").trim() || "study_profiles",
    configured: /^https?:\/\//i.test(url) && anonKey.length > 20,
  };
}

function isSupabaseConfigured() {
  return getSupabaseSettings().configured;
}

function getStoredSupabaseFallbackSession() {
  try {
    const saved = localStorage.getItem(SUPABASE_FALLBACK_SESSION_KEY);
    const session = saved ? JSON.parse(saved) : null;
    return session?.access_token && session?.user ? session : null;
  } catch {
    return null;
  }
}

function setStoredSupabaseFallbackSession(session) {
  if (session?.access_token && session?.user) {
    localStorage.setItem(SUPABASE_FALLBACK_SESSION_KEY, JSON.stringify(session));
  } else {
    localStorage.removeItem(SUPABASE_FALLBACK_SESSION_KEY);
  }
}

function normalizeSupabaseFallbackSession(data = {}) {
  if (!data?.access_token || !data?.user) return null;
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || "",
    token_type: data.token_type || "bearer",
    expires_in: Number(data.expires_in || 0),
    expires_at: data.expires_at || (data.expires_in ? Math.floor(Date.now() / 1000) + Number(data.expires_in) : 0),
    user: data.user,
  };
}

async function supabaseFallbackFetch(path, options = {}) {
  const settings = getSupabaseSettings();
  const headers = {
    apikey: settings.anonKey,
    Authorization: `Bearer ${options.token || settings.anonKey}`,
    ...options.headers,
  };
  const hasBody = options.body !== undefined;
  if (hasBody && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  const response = await fetch(`${settings.url}${path}`, {
    method: options.method || "GET",
    headers,
    body: hasBody ? JSON.stringify(options.body) : undefined,
  });
  const raw = await response.text();
  let data = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = raw;
    }
  }
  if (!response.ok) {
    return {
      data: null,
      error: typeof data === "object" && data ? data : { message: raw || response.statusText, status: response.status },
    };
  }
  return { data, error: null };
}

function createSupabaseFallbackQuery(table) {
  let selectedColumns = "*";
  const filters = [];
  let updatePayload = null;
  let orderParam = "";
  let limitCount = 0;
  const sessionToken = () => getStoredSupabaseFallbackSession()?.access_token || "";
  const filterQuery = () => {
    const query = new URLSearchParams();
    filters.forEach(([column, value]) => query.append(column, `eq.${String(value)}`));
    return query;
  };

  return {
    select(columns = "*") {
      selectedColumns = columns;
      if (updatePayload) return this.runUpdate();
      return this;
    },
    update(payload) {
      updatePayload = payload;
      return this;
    },
    async runUpdate() {
      const query = filterQuery();
      query.set("select", selectedColumns);
      const { data, error } = await supabaseFallbackFetch(`/rest/v1/${encodeURIComponent(table)}?${query}`, {
        method: "PATCH",
        token: sessionToken(),
        headers: { Prefer: "return=representation" },
        body: updatePayload,
      });
      if (error) return { data: null, error };
      return { data: Array.isArray(data) ? data : data ? [data] : [], error: null };
    },
    eq(column, value) {
      filters.push([column, value]);
      return this;
    },
    order(column, options = {}) {
      orderParam = `${column}.${options.ascending === false ? "desc" : "asc"}`;
      return this;
    },
    limit(count) {
      limitCount = Number(count) || 0;
      return this;
    },
    /** select(...).eq(...).order(...).limit(...) pode ser aguardado direto, como no supabase-js. */
    then(resolve, reject) {
      return this.runList().then(resolve, reject);
    },
    async runList() {
      const query = filterQuery();
      query.set("select", selectedColumns);
      if (orderParam) query.set("order", orderParam);
      if (limitCount) query.set("limit", String(limitCount));
      const { data, error } = await supabaseFallbackFetch(`/rest/v1/${encodeURIComponent(table)}?${query}`, { token: sessionToken() });
      if (error) return { data: null, error };
      return { data: Array.isArray(data) ? data : data ? [data] : [], error: null };
    },
    async insert(payload) {
      const { data, error } = await supabaseFallbackFetch(`/rest/v1/${encodeURIComponent(table)}`, {
        method: "POST",
        token: sessionToken(),
        headers: { Prefer: "return=minimal" },
        body: payload,
      });
      return { data, error };
    },
    async maybeSingle() {
      const query = filterQuery();
      query.set("select", selectedColumns);
      query.set("limit", "1");
      const { data, error } = await supabaseFallbackFetch(`/rest/v1/${encodeURIComponent(table)}?${query}`, {
        token: sessionToken(),
      });
      if (error) return { data: null, error };
      return { data: Array.isArray(data) ? data[0] || null : data || null, error: null };
    },
    async upsert(payload, options = {}) {
      const query = new URLSearchParams();
      if (options.onConflict) query.set("on_conflict", options.onConflict);
      const suffix = query.toString() ? `?${query}` : "";
      const { data, error } = await supabaseFallbackFetch(`/rest/v1/${encodeURIComponent(table)}${suffix}`, {
        method: "POST",
        token: sessionToken(),
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: payload,
      });
      return { data, error };
    },
    delete() {
      return {
        eq: async (column, value) => {
          const query = new URLSearchParams();
          query.append(column, `eq.${String(value)}`);
          const { data, error } = await supabaseFallbackFetch(`/rest/v1/${encodeURIComponent(table)}?${query}`, {
            method: "DELETE",
            token: sessionToken(),
            headers: { Prefer: "return=minimal" },
          });
          return { data, error };
        },
      };
    },
  };
}

function readSupabaseFallbackSessionFromUrl() {
  const hash = window.location.hash ? new URLSearchParams(window.location.hash.slice(1)) : null;
  if (!hash?.get("access_token")) return null;
  const user = {
    id: hash.get("user_id") || "",
    email: hash.get("email") || state.account?.email || "",
    user_metadata: {},
  };
  const session = normalizeSupabaseFallbackSession({
    access_token: hash.get("access_token"),
    refresh_token: hash.get("refresh_token") || "",
    token_type: hash.get("token_type") || "bearer",
    expires_in: Number(hash.get("expires_in") || 0),
    user,
  });
  if (session) {
    setStoredSupabaseFallbackSession(session);
    history.replaceState(null, document.title, `${window.location.pathname}${window.location.search}`);
  }
  return session;
}

function createSupabaseFallbackClient() {
  const listeners = new Set();
  const emit = (event, session) => {
    listeners.forEach((listener) => {
      try {
        listener(event, session ? { user: session.user, access_token: session.access_token } : null);
      } catch (error) {
        console.warn("Falha em listener Supabase fallback:", error);
      }
    });
  };

  return {
    auth: {
      onAuthStateChange(callback) {
        listeners.add(callback);
        return { data: { subscription: { unsubscribe: () => listeners.delete(callback) } } };
      },
      async getSession() {
        const recoverySession = readSupabaseFallbackSessionFromUrl();
        if (recoverySession) {
          emit("PASSWORD_RECOVERY", recoverySession);
          return { data: { session: recoverySession }, error: null };
        }
        return { data: { session: getStoredSupabaseFallbackSession() }, error: null };
      },
      async signInWithPassword({ email, password }) {
        const { data, error } = await supabaseFallbackFetch("/auth/v1/token?grant_type=password", {
          method: "POST",
          body: { email, password },
        });
        if (error) return { data: null, error };
        const session = normalizeSupabaseFallbackSession(data);
        setStoredSupabaseFallbackSession(session);
        if (session) emit("SIGNED_IN", session);
        return { data: { ...data, session, user: session?.user || data?.user || null }, error: null };
      },
      async signUp({ email, password, options = {} }) {
        const redirect = options.emailRedirectTo ? `?redirect_to=${encodeURIComponent(options.emailRedirectTo)}` : "";
        const { data, error } = await supabaseFallbackFetch(`/auth/v1/signup${redirect}`, {
          method: "POST",
          body: { email, password, data: options.data || {} },
        });
        if (error) return { data: null, error };
        const session = normalizeSupabaseFallbackSession(data);
        if (session) {
          setStoredSupabaseFallbackSession(session);
          emit("SIGNED_IN", session);
        }
        return { data: { ...data, session, user: session?.user || data?.user || null }, error: null };
      },
      async resend({ type, email, options = {} }) {
        const redirect = options.emailRedirectTo ? `?redirect_to=${encodeURIComponent(options.emailRedirectTo)}` : "";
        return supabaseFallbackFetch(`/auth/v1/resend${redirect}`, {
          method: "POST",
          body: { type, email },
        });
      },
      async resetPasswordForEmail(email, options = {}) {
        const redirect = options.redirectTo ? `?redirect_to=${encodeURIComponent(options.redirectTo)}` : "";
        return supabaseFallbackFetch(`/auth/v1/recover${redirect}`, {
          method: "POST",
          body: { email },
        });
      },
      async updateUser(payload) {
        const session = getStoredSupabaseFallbackSession();
        if (!session) return { data: null, error: { message: "Sessao online ausente." } };
        const { data, error } = await supabaseFallbackFetch("/auth/v1/user", {
          method: "PUT",
          token: session.access_token,
          body: payload,
        });
        if (error) return { data: null, error };
        const updatedSession = { ...session, user: data?.user || data || session.user };
        setStoredSupabaseFallbackSession(updatedSession);
        return { data: { user: updatedSession.user }, error: null };
      },
      async signOut() {
        const session = getStoredSupabaseFallbackSession();
        if (session) {
          await supabaseFallbackFetch("/auth/v1/logout", {
            method: "POST",
            token: session.access_token,
          }).catch(() => null);
        }
        setStoredSupabaseFallbackSession(null);
        emit("SIGNED_OUT", null);
        return { error: null };
      },
    },
    from(table) {
      return createSupabaseFallbackQuery(table);
    },
  };
}

function getSupabaseClient() {
  const settings = getSupabaseSettings();
  if (!settings.configured) return null;
  if (remoteStore.client) return remoteStore.client;
  const factory = globalThis.supabase?.createClient;
  if (typeof factory === "function") {
    remoteStore.client = factory(settings.url, settings.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  } else if (typeof fetch === "function") {
    remoteStore.client = createSupabaseFallbackClient();
    remoteStore.usingFallbackClient = true;
  } else {
    return null;
  }
  remoteStore.enabled = true;
  return remoteStore.client;
}

function remoteProfileId(userId) {
  return `${SUPABASE_PROFILE_PREFIX}${userId}`;
}

function getRemoteDisplayName(user) {
  const emailName = String(user?.email || "").split("@")[0];
  return user?.user_metadata?.display_name || state.account?.name || emailName || "Conta online";
}

function isRemoteSessionActive() {
  return Boolean(remoteStore.user && isSupabaseConfigured());
}

function setSyncStatus(status, message = "") {
  remoteStore.syncStatus = status;
  remoteStore.lastSyncError = status === "error" ? message : "";
  if (status === "saved") remoteStore.lastSyncAt = new Date().toISOString();
  renderSyncStatus();
}

function renderSyncStatus() {
  const badge = $("#syncStatus");
  if (!badge) return;
  const status = remoteStore.syncStatus || (isSupabaseConfigured() ? "offline" : "local");
  const labels = {
    local: "Neste aparelho",
    offline: "Conta offline",
    saving: "Salvando...",
    saved: "Salvo na conta",
    error: "Erro ao salvar",
  };
  const hints = {
    local: "Seus dados estão salvos só neste navegador. Entre com e-mail e senha para guardá-los também na conta.",
    offline: "Sem conexão com a conta agora. Os dados continuam salvos neste aparelho e sobem quando a conexão voltar.",
  };
  badge.textContent = labels[status] || "Salvo na conta";
  badge.className = `sync-status ${status}`;
  const detail = status === "saved" && remoteStore.lastSyncAt
    ? `Ultimo salvamento: ${new Date(remoteStore.lastSyncAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
    : remoteStore.lastSyncError || hints[status] || labels[status] || "";
  badge.title = detail;
}

function getAuthRedirectUrl() {
  return `${window.location.origin}${window.location.pathname}`;
}

function cleanEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail(value));
}

function isStrongOnlinePassword(value) {
  const password = String(value || "");
  return password.length >= 8 && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
}

function getRecoveryEmail() {
  return cleanEmail($("#profileName")?.value || state.account?.email || remoteStore.user?.email || "");
}

async function sendPasswordRecovery(email) {
  const client = getSupabaseClient();
  if (!client) {
    showToast("Supabase nao esta configurado para recuperacao de senha.");
    return;
  }

  const recoveryEmail = cleanEmail(email);
  if (!isValidEmail(recoveryEmail)) {
    showToast("Informe o e-mail da conta para recuperar a senha.");
    return;
  }

  try {
    const { error } = await client.auth.resetPasswordForEmail(recoveryEmail, {
      redirectTo: getAuthRedirectUrl(),
    });
    if (error) throw error;
    showToast("Link de recuperacao enviado. Abra o e-mail e volte para definir uma nova senha.");
  } catch (error) {
    console.warn("Falha ao enviar recuperacao de senha:", error);
    showToast("Nao foi possivel enviar a recuperacao. Confira o e-mail e as configuracoes de URL do Supabase.");
  }
}

async function updateSupabasePassword(password) {
  const client = getSupabaseClient();
  if (!client) {
    showToast("Supabase nao esta configurado para alterar senha.");
    return;
  }

  const newPassword = String(password || "").trim();
  if (!isStrongOnlinePassword(newPassword)) {
    showToast(ONLINE_PASSWORD_HINT);
    return;
  }

  try {
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) throw error;
    remoteStore.recoveryMode = false;
    $("#newPasswordInput").value = "";
    showToast("Senha atualizada com sucesso.");
    renderProfilePanel();
  } catch (error) {
    console.warn("Falha ao atualizar senha:", error);
    showToast("Nao foi possivel alterar a senha. Entre pelo link de recuperacao ou faca login novamente.");
  }
}

async function forceSaveCurrentProfile() {
  if (!isProfileAuthenticated()) {
    showToast("Entre em uma conta antes de salvar.");
    return;
  }
  if (isRemoteSessionActive()) {
    clearTimeout(remoteStore.saveTimer);
    remoteStore.saveTimer = null;
    if (remoteStore.syncing) {
      remoteStore.pendingSave = true;
      setSyncStatus("saving");
      showToast("Já existe um salvamento em andamento. Vou reenviar os dados assim que ele terminar.");
      return;
    }
    remoteStore.pendingSave = false;
    const saved = await saveRemoteStateNow();
    showToast(saved ? "Dados enviados para o Supabase." : "Dados salvos neste navegador. O envio online será tentado novamente.");
    return;
  }
  saveState({ syncRemote: false });
  showToast("Dados salvos neste navegador.");
}

async function deleteCurrentProfileData() {
  if (!isProfileAuthenticated()) {
    showToast("Entre na conta que deseja excluir.");
    return;
  }
  const confirmed = window.confirm("Excluir todos os dados deste perfil? Esta acao nao pode ser desfeita sem backup.");
  if (!confirmed) return;

  if (typeof erroPrintsPurge === "function") await erroPrintsPurge(state).catch(() => {}); // prints do caderno (aparelho e nuvem)

  if (isRemoteSessionActive()) {
    const client = getSupabaseClient();
    const settings = getSupabaseSettings();
    const user = remoteStore.user;
    try {
      clearTimeout(remoteStore.saveTimer);
      remoteStore.saveTimer = null;
      try {
        await client.from(`${settings.table}_history`).delete().eq("user_id", user.id); // versões antigas também são dados da pessoa
      } catch {
        /* a tabela de histórico pode nem existir */
      }
      const { error } = await client.from(settings.table).delete().eq("user_id", user.id);
      if (error) throw error;
      await client.auth.signOut();
      localStorage.removeItem(profileStorageKey(remoteProfileId(user.id)));
      remoteStore.user = null;
    remoteStore.baseUpdatedAt = "";
      remoteStore.pendingSave = false;
      setSyncStatus("offline");
    } catch (error) {
      console.warn("Falha ao excluir dados da conta:", error);
      showToast("Nao foi possivel excluir os dados online. Confira o Supabase e tente novamente.");
      return;
    }
  } else {
    const profileId = state.profile?.id;
    const root = getProfilesRoot();
    localStorage.removeItem(profileStorageKey(profileId));
    localStorage.setItem(
      PROFILE_ROOT_KEY,
      JSON.stringify({ activeProfileId: "", profiles: root.profiles.filter((profile) => profile.id !== profileId) })
    );
  }

  sessionStorage.removeItem(ACTIVE_SESSION_PROFILE_KEY);
  state = createEmptyState();
  resetTimer();
  render();
  showToast("Dados do perfil excluidos.");
}

function queueRemoteSave() {
  if (!isRemoteSessionActive()) {
    setSyncStatus(isSupabaseConfigured() ? "offline" : "local");
    return;
  }
  if (remoteStore.syncing) {
    remoteStore.pendingSave = true;
    setSyncStatus("saving");
    return;
  }
  setSyncStatus("saving");
  clearTimeout(remoteStore.retryTimer);
  remoteStore.retryTimer = null;
  clearTimeout(remoteStore.saveTimer);
  remoteStore.saveTimer = null;
  remoteStore.saveTimer = setTimeout(() => {
    remoteStore.saveTimer = null;
    saveRemoteStateNow();
  }, REMOTE_SAVE_DEBOUNCE_MS);
}

function scheduleRemoteSaveRetry() {
  if (!isRemoteSessionActive() || remoteStore.retryCount >= REMOTE_SAVE_MAX_RETRIES) return;
  clearTimeout(remoteStore.retryTimer);
  remoteStore.retryCount += 1;
  const delay = REMOTE_SAVE_RETRY_MS * remoteStore.retryCount;
  remoteStore.retryTimer = setTimeout(() => {
    remoteStore.retryTimer = null;
    saveRemoteStateNow({ silent: true });
  }, delay);
}

async function saveRemoteStateNow(options = {}) {
  const client = getSupabaseClient();
  const user = remoteStore.user;
  if (!client || !user) return false;
  if (remoteStore.syncing) {
    remoteStore.pendingSave = true;
    return false;
  }
  const settings = getSupabaseSettings();
  remoteStore.syncing = true;
  setSyncStatus("saving");
  try {
    const payload = JSON.parse(JSON.stringify(state));
    const localSnapshot = getLocalProfileSnapshot(state.profile?.id);
    if (!options.allowEmpty && !stateHasMeaningfulData(payload) && stateHasMeaningfulData(localSnapshot?.state)) {
      setSyncStatus("error", "Envio vazio bloqueado para proteger seus dados locais.");
      showToast("Protecao ativada: o app bloqueou um envio vazio para nao sobrescrever dados existentes.");
      return false;
    }
    const displayName = state.profile?.name || state.account?.name || getRemoteDisplayName(user);
    // Só grava por cima se a conta continua como este aparelho a viu; se outro aparelho salvou
    // antes, junta os dois (registros novos de cada lado) e tenta de novo.
    let saved = false;
    let combined = null;
    for (let attempt = 0; attempt < 4 && !saved; attempt += 1) {
      if (!remoteStore.baseUpdatedAt) {
        const found = await reconcileWithRemote();
        if (found.missing) {
          const { error: insertError } = await client.from(settings.table).upsert(
            { user_id: user.id, email: user.email || "", display_name: displayName, state: JSON.parse(JSON.stringify(state)), updated_at: new Date().toISOString() },
            { onConflict: "user_id" }
          );
          if (insertError) throw insertError;
          remoteStore.baseUpdatedAt = await fetchRemoteUpdatedAt(client, settings, user);
          saved = true;
          continue;
        }
        combined = found.stats;
      }
      const row = { email: user.email || "", display_name: displayName, state: JSON.parse(JSON.stringify(state)), updated_at: new Date().toISOString() };
      const { data: written, error: updateError } = await client
        .from(settings.table)
        .update(row)
        .eq("user_id", user.id)
        .eq("updated_at", remoteStore.baseUpdatedAt)
        .select("updated_at");
      if (updateError) throw updateError;
      if (Array.isArray(written) && written.length) {
        remoteStore.baseUpdatedAt = written[0].updated_at || row.updated_at;
        saved = true;
      } else {
        const found = await reconcileWithRemote();
        if (found.stats) combined = found.stats;
      }
    }
    if (!saved) throw new Error("Não foi possível conciliar com a conta online. Tentaremos de novo.");
    if (combined && (combined.added || combined.removed || combined.updated)) {
      showToast("Combinei suas mudanças com as feitas em outro aparelho. Nada foi perdido.");
    }
    clearTimeout(remoteStore.retryTimer);
    remoteStore.retryTimer = null;
    remoteStore.retryCount = 0;
    setSyncStatus("saved");
    return true;
  } catch (error) {
    console.warn("Falha ao sincronizar com Supabase:", error);
    setSyncStatus("error", getSupabaseAuthMessage(error) || "Falha na sincronizacao com o Supabase.");
    if (!options.silent) showToast("Não foi possível sincronizar com o Supabase agora. Seus dados ficaram salvos neste navegador.");
    scheduleRemoteSaveRetry();
    return false;
  } finally {
    remoteStore.syncing = false;
    if (remoteStore.pendingSave) {
      remoteStore.pendingSave = false;
      queueRemoteSave();
    }
  }
}

async function fetchRemoteUpdatedAt(client, settings, user) {
  const { data } = await client.from(settings.table).select("updated_at").eq("user_id", user.id).maybeSingle();
  return data?.updated_at || "";
}

/** Troca o estado local pelo resultado da junção, mantendo perfil, conta e tela deste aparelho. */
function adoptMergedState(merged) {
  const previous = state;
  const next = normalizeState(merged, previous.profile?.id);
  next.profile = previous.profile;
  next.account = previous.account;
  next.ui = previous.ui;
  state = next;
  saveState({ syncRemote: false });
  render();
}

/**
 * Busca o estado da conta e junta com o local. Devolve { missing } se a conta ainda não tem linha,
 * ou { stats, differs } (differs: o resultado tem algo que a conta ainda não tem e precisa ser enviado).
 */
async function reconcileWithRemote(options = {}) {
  const client = getSupabaseClient();
  const user = remoteStore.user;
  const settings = getSupabaseSettings();
  const { data, error } = await client.from(settings.table).select("state,updated_at").eq("user_id", user.id).maybeSingle();
  if (error) throw error;
  if (!data) {
    remoteStore.baseUpdatedAt = "";
    return { missing: true, stats: null, differs: false };
  }
  const remoteState = normalizeState(data.state, state.profile?.id);
  const detailed = mergeStatesDetailed(state, remoteState, { preferRemoteScalars: Boolean(options.preferRemoteScalars) });
  adoptMergedState(detailed.state);
  remoteStore.baseUpdatedAt = data.updated_at || "";
  return { missing: false, stats: detailed.stats, differs: stateFingerprint(state) !== stateFingerprint(remoteState) };
}

const REMOTE_REFRESH_MIN_MS = 15000;

/** Ao voltar para o app (ou a cada minuto e meio com ele aberto), traz o que outro aparelho salvou. */
async function refreshFromRemote(options = {}) {
  if (!isRemoteSessionActive() || !remoteStore.user) return false;
  if (remoteStore.syncing || remoteStore.saveTimer || remoteStore.pendingSave || remoteStore.refreshing) return false;
  const now = Date.now();
  if (!options.force && now - remoteStore.lastRefreshAt < REMOTE_REFRESH_MIN_MS) return false;
  remoteStore.lastRefreshAt = now;
  remoteStore.refreshing = true;
  try {
    const client = getSupabaseClient();
    const settings = getSupabaseSettings();
    const latest = await fetchRemoteUpdatedAt(client, settings, remoteStore.user);
    if (!latest || latest === remoteStore.baseUpdatedAt) return false;
    if (remoteStore.syncing || remoteStore.saveTimer || remoteStore.pendingSave) return false; // começou a editar enquanto buscava
    const found = await reconcileWithRemote({ preferRemoteScalars: true });
    if (found.missing) return false;
    if (found.differs) queueRemoteSave();
    const changed = found.stats.added + found.stats.removed + found.stats.updated;
    if (changed) showToast("Dados atualizados com as mudanças feitas em outro aparelho.");
    return true;
  } catch (error) {
    console.warn("Falha ao atualizar a partir da conta online:", error);
    return false;
  } finally {
    remoteStore.refreshing = false;
  }
}

async function loadSupabaseProfile(user, options = {}) {
  const client = getSupabaseClient();
  if (!client || !user) return false;
  const settings = getSupabaseSettings();
  remoteStore.user = user;
  sessionStorage.setItem(ACTIVE_SESSION_PROFILE_KEY, remoteProfileId(user.id));

  try {
    const { data, error } = await client.from(settings.table).select("email,display_name,state,updated_at").eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    remoteStore.baseUpdatedAt = data?.updated_at || "";
    remoteStore.lastRefreshAt = Date.now();

    const profileId = remoteProfileId(user.id);
    const localSnapshot = getLocalProfileSnapshot(profileId);
    const preferLocal = shouldPreferLocalSnapshot(localSnapshot, data?.updated_at, data?.state);
    const displayName = data?.display_name || getRemoteDisplayName(user);
    const mergeBoth = Boolean(data?.state && localSnapshot?.state && stateHasMeaningfulData(data.state) && stateHasMeaningfulData(localSnapshot.state));
    let differsFromRemote = false;
    let loadedState;
    if (mergeBoth) {
      const remoteNormalized = normalizeState(data.state, profileId);
      const detailed = mergeStatesDetailed(normalizeState(localSnapshot.state, profileId), remoteNormalized, { preferRemoteScalars: !preferLocal });
      loadedState = normalizeState(detailed.state, profileId);
      differsFromRemote = stateFingerprint(loadedState) !== stateFingerprint(remoteNormalized);
    } else {
      loadedState = preferLocal
        ? normalizeState(localSnapshot.state, profileId)
        : data?.state
          ? normalizeState(data.state, profileId)
          : createEmptyState();
    }
    loadedState.profile = makeProfile({
      ...loadedState.profile,
      id: profileId,
      name: loadedState.profile?.name || displayName,
      pinHash: "supabase-auth",
      createdAt: loadedState.profile?.createdAt || todayISO(),
    });
    loadedState.account = {
      ...loadedState.account,
      name: loadedState.account?.name || displayName,
      email: user.email || loadedState.account?.email || "",
    };
    state = loadedState;
    saveState({ syncRemote: false });
    let resynced = true;
    if (!data || preferLocal || differsFromRemote) {
      resynced = await saveRemoteStateNow({ silent: preferLocal || differsFromRemote });
    } else {
      setSyncStatus("saved");
    }
    resetTimer();
    render();
    if (typeof erroCloudKick === "function") erroCloudKick(800); // envia/atualiza prints do caderno de erros
    if (!options.recovery) {
      showToast(
        mergeBoth && differsFromRemote
          ? resynced
            ? "Dados deste aparelho e da conta online foram combinados."
            : "Dados deste aparelho e da conta online foram combinados. O envio será tentado novamente."
          : preferLocal
          ? resynced
            ? "Dados locais mais recentes recuperados e reenviados para a conta online."
            : "Dados locais mais recentes recuperados. O envio online será tentado novamente."
          : options.isNew
            ? "Conta online criada com dados zerados."
            : "Conta online carregada."
      );
    }
    return true;
  } catch (error) {
    console.warn("Falha ao carregar perfil Supabase:", error);
    showToast("Não foi possível carregar os dados online. Verifique a tabela e as políticas do Supabase.");
    return false;
  }
}

async function initializeSupabaseAuth() {
  const client = getSupabaseClient();
  if (!isSupabaseConfigured()) return;
  if (!client) {
    showToast("Supabase configurado, mas o SDK não carregou. Verifique a conexão do site.");
    renderProfilePanel();
    return;
  }

  client.auth.onAuthStateChange(async (event, session) => {
    if (event !== "PASSWORD_RECOVERY") return;
    remoteStore.recoveryMode = true;
    if (session?.user) {
      await loadSupabaseProfile(session.user, { recovery: true });
    }
    showToast("Recuperacao confirmada. Digite a nova senha na aba Conta.");
  });

  try {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (data?.session?.user) await loadSupabaseProfile(data.session.user);
    else renderProfilePanel();
  } catch (error) {
    console.warn("Falha ao iniciar autenticação Supabase:", error);
    showToast("Não foi possível iniciar a conta online.");
  }
}

function getProfilesRoot() {
  const root = readJSON(PROFILE_ROOT_KEY);
  return {
    activeProfileId: typeof root?.activeProfileId === "string" ? root.activeProfileId : "",
    profiles: Array.isArray(root?.profiles) ? root.profiles : [],
  };
}

function profileStorageKey(profileId) {
  return `${PROFILE_KEY_PREFIX}${profileId}.v1`;
}

function stateBackupStorageKey(profileId) {
  return `${STATE_BACKUP_KEY_PREFIX}${profileId || "sem-perfil"}.v1`;
}

function meaningfulStateBackupStorageKey(profileId) {
  return `${MEANINGFUL_STATE_BACKUP_KEY_PREFIX}${profileId || "sem-perfil"}.v1`;
}

function formDraftStorageKey(profileId = state.profile?.id) {
  return `${FORM_DRAFT_KEY_PREFIX}${profileId || "sem-perfil"}.v1`;
}

function timestampMs(value) {
  const time = Date.parse(String(value || ""));
  return Number.isFinite(time) ? time : 0;
}

function getLocalProfileRecord(profileId) {
  const root = getProfilesRoot();
  return root.profiles.find((profile) => profile.id === profileId) || null;
}

function stateHasMeaningfulData(candidate) {
  if (!candidate || typeof candidate !== "object") return false;
  return [
    "subjects",
    "topics",
    "studyLogs",
    "questionLogs",
    "flashcards",
    "notes",
    "sources",
    "cases",
    "legalMaterials",
    "revisions",
    "errorNotebook",
    "lawPlans",
    "editalItems",
    "competitions",
  ].some((key) => Array.isArray(candidate[key]) && candidate[key].length > 0);
}

function getLocalProfileSnapshot(profileId) {
  const storedState = readJSON(profileStorageKey(profileId));
  const backupState = readJSON(stateBackupStorageKey(profileId));
  const meaningfulBackupState = readJSON(meaningfulStateBackupStorageKey(profileId));
  const record = getLocalProfileRecord(profileId);
  let localState = storedState || backupState || meaningfulBackupState;
  if (stateHasMeaningfulData(meaningfulBackupState) && !stateHasMeaningfulData(localState)) {
    localState = meaningfulBackupState;
  }
  return localState
    ? {
        state: localState,
        updatedAt: record?.updatedAt || localState.meta?.localSavedAt || "",
        fromBackup: !storedState && (Boolean(backupState) || Boolean(meaningfulBackupState)),
      }
    : null;
}

function shouldPreferLocalSnapshot(localSnapshot, remoteUpdatedAt, remoteState) {
  if (!localSnapshot?.state) return false;
  if (stateHasMeaningfulData(localSnapshot.state) && !stateHasMeaningfulData(remoteState)) return true;
  const remoteMs = timestampMs(remoteUpdatedAt);
  if (!remoteMs) return true;
  const localMs = timestampMs(localSnapshot.updatedAt);
  return Boolean(localMs && localMs > remoteMs + LOCAL_NEWER_GRACE_MS);
}

function safeStorageSet(storage, key, value) {
  try {
    storage.setItem(key, value);
    return true;
  } catch (error) {
    console.warn("Falha ao gravar armazenamento local:", error);
    return false;
  }
}

function safeStorageRemove(storage, key) {
  try {
    storage.removeItem(key);
  } catch {}
}

function readJSONFromStorage(storage, key) {
  try {
    const saved = storage.getItem(key);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

function pomodoroCheckpointStorageKey(profileId = state.profile?.id) {
  return `${POMODORO_CHECKPOINT_KEY_PREFIX}${profileId || "sem-perfil"}.v1`;
}

function normalizePomodoroMode(mode) {
  return ["focus", "break", "longBreak"].includes(mode) ? mode : "focus";
}

function getPomodoroModeDuration(mode = timer.mode) {
  const normalizedMode = normalizePomodoroMode(mode);
  if (normalizedMode === "longBreak") return Math.max(1, Number(state.settings.longBreakMinutes || 30)) * 60;
  if (normalizedMode === "break") return Math.max(1, Number(state.settings.breakMinutes || 5)) * 60;
  return Math.max(1, Number(state.settings.focusMinutes || 25)) * 60;
}

function hasRecoverablePomodoroCheckpointData(data) {
  const mode = normalizePomodoroMode(data?.mode);
  const defaultDuration = getPomodoroModeDuration(mode);
  const remaining = Number(data?.remaining);
  return Boolean(
    data &&
      (data.running ||
        mode !== "focus" ||
        Number(data.elapsedFocusSeconds || 0) > 0 ||
        (Number.isFinite(remaining) && remaining < defaultDuration))
  );
}

function hasActivePomodoroCheckpoint() {
  return hasRecoverablePomodoroCheckpointData({
    running: timer.running,
    mode: timer.mode,
    remaining: timer.remaining,
    elapsedFocusSeconds: timer.elapsedFocusSeconds,
  });
}

function createPomodoroCheckpoint() {
  return {
    version: POMODORO_CHECKPOINT_VERSION,
    profileId: state.profile?.id || "",
    savedAt: new Date().toISOString(),
    timer: {
      running: Boolean(timer.running),
      mode: normalizePomodoroMode(timer.mode),
      remaining: clamp(Math.round(Number(timer.remaining) || 0), 0, getPomodoroModeDuration(timer.mode)),
      elapsedFocusSeconds: clamp(Math.round(Number(timer.elapsedFocusSeconds) || 0), 0, Math.max(1, Number(state.settings.focusMinutes || 25)) * 60),
      elapsedSinceLongBreakSeconds: clamp(
        Math.round(Number(timer.elapsedSinceLongBreakSeconds) || 0),
        0,
        Math.max(1, Number(state.settings.longBreakEveryMinutes || 120)) * 60
      ),
      cycle: clamp(Math.round(Number(timer.cycle) || 1), 1, Math.max(1, Number(state.settings.cycles || 4))),
      subjectId: timer.subjectId || $("#timerSubject")?.value || "",
      topicId: timer.topicId || $("#timerTopic")?.value || "",
      competitionId: timer.competitionId || $("#timerCompetition")?.value || "",
      lastTickAt: timer.running ? Math.round(Number(timer.lastTickAt) || Date.now()) : 0,
    },
  };
}

function clearPomodoroCheckpoint(profileId = state.profile?.id) {
  const key = pomodoroCheckpointStorageKey(profileId);
  safeStorageRemove(localStorage, key);
  safeStorageRemove(sessionStorage, key);
  updatePomodoroCheckpointStatus();
}

function writePomodoroCheckpoint() {
  if (!state.profile?.id || !isProfileAuthenticated()) return;
  if (!hasActivePomodoroCheckpoint()) {
    clearPomodoroCheckpoint();
    return;
  }

  const checkpoint = createPomodoroCheckpoint();
  const serialized = JSON.stringify(checkpoint);
  safeStorageSet(localStorage, pomodoroCheckpointStorageKey(), serialized);
  safeStorageSet(sessionStorage, pomodoroCheckpointStorageKey(), serialized);
  updatePomodoroCheckpointStatus(checkpoint.savedAt);
}

function readPomodoroCheckpoint(profileId = state.profile?.id) {
  const key = pomodoroCheckpointStorageKey(profileId);
  return readJSONFromStorage(localStorage, key) || readJSONFromStorage(sessionStorage, key);
}

function getValidPomodoroScope(checkpointTimer) {
  const candidateTopic = getTopic(checkpointTimer.topicId);
  let subjectId = getSubject(checkpointTimer.subjectId) ? checkpointTimer.subjectId : "";
  let topicId = "";

  if (candidateTopic && (!subjectId || candidateTopic.subjectId === subjectId)) {
    subjectId = candidateTopic.subjectId;
    topicId = candidateTopic.id;
  }

  const competitionId = getCompetition(checkpointTimer.competitionId) ? checkpointTimer.competitionId : "";
  return { subjectId, topicId, competitionId };
}

function restorePomodoroCheckpoint() {
  if (!state.profile?.id || !isProfileAuthenticated()) return false;
  const checkpoint = readPomodoroCheckpoint();
  const checkpointTimer = checkpoint?.timer;
  if (!checkpointTimer || checkpoint.version !== POMODORO_CHECKPOINT_VERSION || !hasRecoverablePomodoroCheckpointData(checkpointTimer)) {
    return false;
  }

  window.clearInterval(timer.interval);
  stopLofiTick();

  const mode = normalizePomodoroMode(checkpointTimer.mode);
  const scope = getValidPomodoroScope(checkpointTimer);
  timer.interval = null;
  timer.running = false;
  timer.mode = mode;
  timer.remaining = clamp(Math.round(Number(checkpointTimer.remaining) || getPomodoroModeDuration(mode)), 0, getPomodoroModeDuration(mode));
  timer.elapsedFocusSeconds = clamp(
    Math.round(Number(checkpointTimer.elapsedFocusSeconds) || 0),
    0,
    Math.max(1, Number(state.settings.focusMinutes || 25)) * 60
  );
  timer.elapsedSinceLongBreakSeconds = clamp(
    Math.round(Number(checkpointTimer.elapsedSinceLongBreakSeconds) || 0),
    0,
    Math.max(1, Number(state.settings.longBreakEveryMinutes || 120)) * 60
  );
  timer.cycle = clamp(Math.round(Number(checkpointTimer.cycle) || 1), 1, Math.max(1, Number(state.settings.cycles || 4)));
  timer.subjectId = scope.subjectId;
  timer.topicId = scope.topicId;
  timer.competitionId = scope.competitionId;
  timer.lastTickAt = 0;

  if ($("#timerSubject") && timer.subjectId) {
    $("#timerSubject").value = timer.subjectId;
    syncScopedTopicSelect("#timerSubject", "#timerTopic");
  }
  if ($("#timerTopic")) $("#timerTopic").value = timer.topicId || "";
  if ($("#timerCompetition")) $("#timerCompetition").value = timer.competitionId || "";

  renderPomodoro();
  showToast("Pomodoro pre-salvo recuperado. Ele voltou pausado para voce revisar e continuar.");
  return true;
}

function restorePomodoroCheckpointOnce() {
  if (!state.profile?.id || !isProfileAuthenticated()) {
    restoredPomodoroProfileId = "";
    return;
  }
  if (restoredPomodoroProfileId === state.profile.id) return;
  restoredPomodoroProfileId = state.profile.id;
  restorePomodoroCheckpoint();
}

function updatePomodoroCheckpointStatus(savedAt = "") {
  const status = $("#pomodoroCheckpointStatus");
  if (!status) return;
  const active = hasActivePomodoroCheckpoint();
  status.classList.toggle("active", active);
  if (!isProfileAuthenticated()) {
    status.textContent = "Entre na conta para ativar o pre-salvamento do Pomodoro.";
    return;
  }
  if (!active) {
    status.textContent = "Pre-salvamento pronto para o proximo Pomodoro.";
    return;
  }
  const savedAtDate = savedAt ? new Date(savedAt) : new Date();
  const savedAtLabel = Number.isNaN(savedAtDate.getTime())
    ? "agora"
    : savedAtDate.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  status.textContent = `Sessao pre-salva as ${savedAtLabel}. Se fechar a janela, ela volta pausada.`;
}

function normalizeProfileLogin(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function profilePinHash(name, pin) {
  return simpleHash(`${normalizeProfileLogin(name)}::${String(pin || "")}`);
}

function findProfileRecordByName(root, name) {
  const login = normalizeProfileLogin(name);
  return root.profiles.find((profile) => (profile.login || normalizeProfileLogin(profile.name)) === login);
}

function makeProfile(profile = {}) {
  return {
    id: profile.id || `perfil-${uid()}`,
    name: typeof profile.name === "string" ? profile.name : "",
    pinHash: typeof profile.pinHash === "string" ? profile.pinHash : "",
    createdAt: profile.createdAt || todayISO(),
  };
}

function looksLikeHTML(value) {
  return /<\/?[a-z][\s\S]*>/i.test(String(value || ""));
}

function normalizeRichText(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  return sanitizeNoteHTML(looksLikeHTML(raw) ? raw : textToRichHTML(raw));
}

function renderRichText(value) {
  return sanitizeNoteHTML(looksLikeHTML(value) ? value : textToRichHTML(value || ""));
}

function richTextToPlain(value) {
  const raw = String(value || "");
  return (looksLikeHTML(raw) ? plainTextFromHTML(raw) : raw).replace(/\s+/g, " ").trim();
}

function normalizeHashtags(value) {
  const raw = Array.isArray(value) ? value.join(" ") : String(value || "");
  const tags = raw
    .split(/[\s,;]+/)
    .map((tag) => tag.trim().replace(/^#+/, ""))
    .filter(Boolean)
    .map((tag) => tag.replace(/[^\p{L}\p{N}_-]/gu, ""))
    .filter(Boolean);
  return [...new Set(tags.map((tag) => tag.toLowerCase()))];
}

function hashtagsToInput(tags = []) {
  return normalizeHashtags(tags)
    .map((tag) => `#${tag}`)
    .join(" ");
}

function normalizeFlashcard(card = {}) {
  const validDifficulties = ["hard", "medium", "easy"];
  const difficulty = validDifficulties.includes(card.difficulty) ? card.difficulty : "medium";
  return {
    id: card.id || uid(),
    subjectId: typeof card.subjectId === "string" ? card.subjectId : "",
    topicId: card.topicId || "",
    front: normalizeRichText(card.front),
    back: normalizeRichText(card.back),
    priority: card.priority || "Média",
    difficulty,
    createdAt: card.createdAt || todayISO(),
    dueDate: card.dueDate || todayISO(),
    nextDueReviewNumber: Number(card.nextDueReviewNumber || 0),
    reviews: Number(card.reviews || 0),
    correct: Number(card.correct || 0),
    wrong: Number(card.wrong || 0),
    lastReviewed: card.lastReviewed || "",
    updatedAt: card.updatedAt || "",
    type: card.type === "cloze" ? "cloze" : "basic",
    clozeGroup: typeof card.clozeGroup === "string" ? card.clozeGroup : "",
    srs: card.srs ? 1 : 0,
    intervalDays: Math.max(0, Math.round(Number(card.intervalDays) || 0)),
    ease: Number(card.ease) || 0,
    lapses: Math.max(0, Math.round(Number(card.lapses) || 0)),
    reviewedAt: Number(card.reviewedAt) || 0,
  };
}

/** Cartão da regra antiga (por contagem de cartões): converte uma única vez para datas, a partir de hoje. */
function srsApplyLegacy(card, counter) {
  if (card.srs) return card;
  return Object.assign(card, srsMigrateLegacy(card, counter, todayISO()));
}

function normalizeCaseItem(item = {}) {
  return {
    id: item.id || uid(),
    subjectId: typeof item.subjectId === "string" ? item.subjectId : "",
    topicId: typeof item.topicId === "string" ? item.topicId : "",
    title: typeof item.title === "string" ? item.title : "Jurisprudência sem título",
    date: item.date || todayISO(),
    theme: typeof item.theme === "string" ? item.theme : "",
    summary: normalizeRichText(item.summary),
    tags: normalizeHashtags(item.tags || item.hashtags || ""),
    source: typeof item.source === "string" ? item.source : "",
  };
}

function normalizeSource(source = {}) {
  return {
    id: source.id || uid(),
    category: normalizeCategoryName(source.category) || "Sem categoria",
    title: source.title || "Fonte sem nome",
    url: source.url || "",
    content: sanitizeNoteHTML(source.content || ""),
    lastImportedContent: sanitizeNoteHTML(source.lastImportedContent || ""),
    pendingContent: sanitizeNoteHTML(source.pendingContent || ""),
    autoSync: Boolean(source.autoSync),
    lastSyncAttemptAt: source.lastSyncAttemptAt || "",
    lastSyncedAt: source.lastSyncedAt || "",
    lastSyncStatus: source.lastSyncStatus || "",
    lastSyncError: source.lastSyncError || "",
    lastSyncHash: source.lastSyncHash || "",
    appliedSyncHash: source.appliedSyncHash || "",
    pendingSyncHash: source.pendingSyncHash || "",
    pendingSyncedAt: source.pendingSyncedAt || "",
    createdAt: source.createdAt || todayISO(),
    updatedAt: source.updatedAt || new Date().toISOString(),
  };
}

function normalizeLegalMaterial(item = {}) {
  const validTypes = ["law", "table", "note", "image"];
  const title = typeof item.title === "string" ? item.title.trim() : "";
  const type = validTypes.includes(item.type) ? item.type : "law";
  const rawContent = typeof item.content === "string" ? item.content.trim() : "";
  return {
    id: item.id || uid(),
    type,
    subjectId: typeof item.subjectId === "string" ? item.subjectId : "",
    topicId: typeof item.topicId === "string" ? item.topicId : "",
    title: title || "Material sem título",
    reference: typeof item.reference === "string" ? item.reference.trim() : "",
    content: type === "image" ? rawContent : type === "table" && !looksLikeHTML(rawContent) ? rawContent : normalizeRichText(rawContent),
    source: typeof item.source === "string" ? item.source.trim() : "",
    createdAt: item.createdAt || todayISO(),
    updatedAt: item.updatedAt || new Date().toISOString(),
  };
}

function normalizeEditalItem(item = {}) {
  const subjectName = typeof item.subjectName === "string" ? item.subjectName.trim() : "";
  const topicName = typeof item.topicName === "string" ? item.topicName.trim() : "";
  return {
    id: item.id || uid(),
    subjectName: subjectName || "Conhecimentos gerais",
    topicName: topicName || "Assunto não identificado",
    order: Number(item.order) || 0,
  };
}

function normalizeEditalData(edital = {}) {
  const rawText = typeof edital.rawText === "string" ? edital.rawText.slice(0, SOURCE_TEXT_LIMIT) : "";
  const rawPdfText = looksLikeRawPdfText(rawText);
  const items = rawPdfText
    ? []
    : Array.isArray(edital.items)
      ? edital.items
          .map(normalizeEditalItem)
          .filter((item) => item.topicName && !looksLikeGarbledEditalLine(item.subjectName) && !looksLikeGarbledEditalLine(item.topicName))
      : [];
  return {
    examName: typeof edital.examName === "string" ? edital.examName.trim() : "",
    targetRole: typeof edital.targetRole === "string" ? edital.targetRole.trim() : "",
    examDate: typeof edital.examDate === "string" ? edital.examDate : "",
    weeklyHours: clamp(Number(edital.weeklyHours) || 15, 1, 80),
    sessionMinutes: clamp(Number(edital.sessionMinutes) || 50, 15, 240),
    rawText: rawPdfText ? "" : rawText,
    items,
    ignoredCount: Number(edital.ignoredCount) || 0,
    scopeNote: typeof edital.scopeNote === "string" ? edital.scopeNote : "",
    importedAt: edital.importedAt || "",
  };
}

function normalizeCompetition(item = {}) {
  const subjectIds = Array.isArray(item.subjectIds)
    ? [...new Set(item.subjectIds.map((subjectId) => String(subjectId || "").trim()).filter(Boolean))]
    : [];
  const name = typeof item.name === "string" ? item.name.trim() : "";
  return {
    id: item.id || uid(),
    name: name || "Concurso sem nome",
    date: typeof item.date === "string" ? item.date : "",
    notes: typeof item.notes === "string" ? item.notes.trim() : "",
    subjectIds,
    createdAt: item.createdAt || new Date().toISOString(),
    updatedAt: item.updatedAt || new Date().toISOString(),
  };
}

function normalizeState(candidate, fallbackProfileId = "") {
  const empty = createEmptyState({ id: fallbackProfileId || candidate.profile?.id, name: candidate.profile?.name, createdAt: candidate.profile?.createdAt });
  const normalized = {
    version: 2,
    meta: {
      localSavedAt: typeof candidate.meta?.localSavedAt === "string" ? candidate.meta.localSavedAt : "",
      tombstones: normalizeTombstones(candidate.meta?.tombstones),
      revivals: normalizeTombstones(candidate.meta?.revivals),
    },
    profile: makeProfile(candidate.profile || empty.profile),
    subjects: Array.isArray(candidate.subjects) ? candidate.subjects : empty.subjects,
    topics: Array.isArray(candidate.topics) ? candidate.topics : empty.topics,
    questionLogs: Array.isArray(candidate.questionLogs) ? candidate.questionLogs : empty.questionLogs,
    studyLogs: Array.isArray(candidate.studyLogs) ? candidate.studyLogs : empty.studyLogs,
    flashcards: Array.isArray(candidate.flashcards) ? candidate.flashcards.map((item) => srsApplyLegacy(normalizeFlashcard(item), Number(candidate.flashcardSettings?.reviewCounter || 0))) : empty.flashcards,
    sources: Array.isArray(candidate.sources) ? candidate.sources.map(normalizeSource) : empty.sources,
    notes: Array.isArray(candidate.notes) ? candidate.notes : empty.notes,
    categories: Array.isArray(candidate.categories) ? candidate.categories.map(normalizeCategoryName).filter(Boolean) : empty.categories,
    goals: Array.isArray(candidate.goals) ? candidate.goals : empty.goals,
    competitions: Array.isArray(candidate.competitions) ? candidate.competitions.map(normalizeCompetition) : empty.competitions,
    cases: {
      STJ: Array.isArray(candidate.cases?.STJ) ? candidate.cases.STJ.map(normalizeCaseItem) : [],
      STF: Array.isArray(candidate.cases?.STF) ? candidate.cases.STF.map(normalizeCaseItem) : [],
    },
    legalMaterials: Array.isArray(candidate.legalMaterials) ? candidate.legalMaterials.map(normalizeLegalMaterial) : empty.legalMaterials,
    revisions: Array.isArray(candidate.revisions) ? candidate.revisions.map(normalizeRevision) : empty.revisions,
    errorNotebook: Array.isArray(candidate.errorNotebook) ? candidate.errorNotebook.map(normalizeErrorEntry) : empty.errorNotebook,
    lawPlans: Array.isArray(candidate.lawPlans) ? candidate.lawPlans.map(normalizeLawPlan) : empty.lawPlans,
    pendingSessions: typeof sessionPendingNormalize === "function" ? sessionPendingNormalize(candidate.pendingSessions) : [],
    cycleSettings: normalizeCycleSettings(candidate.cycleSettings),
    edital: normalizeEditalData(candidate.edital || empty.edital),
    media: {
      url: typeof candidate.media?.url === "string" ? candidate.media.url : "",
    },
    account: {
      name: typeof candidate.account?.name === "string" ? candidate.account.name : "",
      email: typeof candidate.account?.email === "string" ? candidate.account.email : "",
    },
    settings: {
      focusMinutes: Number(candidate.settings?.focusMinutes) || 25,
      breakMinutes: Number(candidate.settings?.breakMinutes) || 5,
      longBreakMinutes: Number(candidate.settings?.longBreakMinutes) || 30,
      longBreakEveryMinutes: Number(candidate.settings?.longBreakEveryMinutes) || 120,
      cycles: Number(candidate.settings?.cycles) || 4,
      tickLofiEnabled: candidate.settings?.tickLofiEnabled !== false,
    },
    flashcardSettings: srsNormalizeSettings(candidate.flashcardSettings),
      ui: {
        view: candidate.ui?.view || "dashboard",
        theme: candidate.ui?.theme === "dark" ? "dark" : "light",
        caseCourt: ["STJ", "STF"].includes(candidate.ui?.caseCourt) ? candidate.ui.caseCourt : "STJ",
        caseFormCourt: ["STJ", "STF"].includes(candidate.ui?.caseFormCourt) ? candidate.ui.caseFormCourt : ["STJ", "STF"].includes(candidate.ui?.caseCourt) ? candidate.ui.caseCourt : "STJ",
        caseSearchScope: ["current", "all"].includes(candidate.ui?.caseSearchScope) ? candidate.ui.caseSearchScope : "all",
        caseSearch: typeof candidate.ui?.caseSearch === "string" ? candidate.ui.caseSearch : "",
        caseSubjectFilter: typeof candidate.ui?.caseSubjectFilter === "string" ? candidate.ui.caseSubjectFilter : "",
        caseTopicFilter: typeof candidate.ui?.caseTopicFilter === "string" ? candidate.ui.caseTopicFilter : "",
        legalMaterialSearch: typeof candidate.ui?.legalMaterialSearch === "string" ? candidate.ui.legalMaterialSearch : "",
        globalSearch: typeof candidate.ui?.globalSearch === "string" ? candidate.ui.globalSearch : "",
        legalMaterialSubjectFilter: typeof candidate.ui?.legalMaterialSubjectFilter === "string" ? candidate.ui.legalMaterialSubjectFilter : "",
        legalMaterialTopicFilter: typeof candidate.ui?.legalMaterialTopicFilter === "string" ? candidate.ui.legalMaterialTopicFilter : "",
        reportRange: ["day", "week", "month", "year", "total", "custom"].includes(candidate.ui?.reportRange) ? candidate.ui.reportRange : "day",
        questionPrecisionRange: ["day", "week", "month", "year"].includes(candidate.ui?.questionPrecisionRange) ? candidate.ui.questionPrecisionRange : "week",
        reportMode: ["timeline", "time"].includes(candidate.ui?.reportMode) ? candidate.ui.reportMode : "timeline",
        reportGroup: ["subjects", "topics"].includes(candidate.ui?.reportGroup) ? candidate.ui.reportGroup : "subjects",
        reportCompetitionId: typeof candidate.ui?.reportCompetitionId === "string" ? candidate.ui.reportCompetitionId : "",
        reportReferenceDate: candidate.ui?.reportReferenceDate || todayISO(),
        reportCustomStart: candidate.ui?.reportCustomStart || todayISO(),
        reportCustomEnd: candidate.ui?.reportCustomEnd || todayISO(),
      controlRange: candidate.ui?.controlRange || "week",
      controlDayDate: candidate.ui?.controlDayDate || todayISO(),
      controlWeekDate: candidate.ui?.controlWeekDate || todayISO(),
      controlMonth: candidate.ui?.controlMonth || todayISO().slice(0, 7),
      controlYear: Number(candidate.ui?.controlYear) || new Date().getFullYear(),
      activeFlashcardId: candidate.ui?.activeFlashcardId || "",
      flashcardAnswerOpen: Boolean(candidate.ui?.flashcardAnswerOpen),
      flashcardReviewOrder: candidate.ui?.flashcardReviewOrder === "due" ? "due" : "random",
      flashcardReviewQueue: ["today", "overdue", "hard", "allDue"].includes(candidate.ui?.flashcardReviewQueue) ? candidate.ui.flashcardReviewQueue : "today",
      flashcardReviewScope: ["all", "subject", "topic"].includes(candidate.ui?.flashcardReviewScope) ? candidate.ui.flashcardReviewScope : "all",
      flashcardReviewSubjectId: candidate.ui?.flashcardReviewSubjectId || "",
      flashcardReviewTopicId: candidate.ui?.flashcardReviewTopicId || "",
      activeSourceId: candidate.ui?.activeSourceId || "",
      activeSourceEditId: candidate.ui?.activeSourceEditId || "",
      activeNoteId: candidate.ui?.activeNoteId || "",
      activeCaseEditId: candidate.ui?.activeCaseEditId || "",
      activeCaseEditCourt: ["STJ", "STF"].includes(candidate.ui?.activeCaseEditCourt) ? candidate.ui.activeCaseEditCourt : "",
      activeFlashcardEditId: candidate.ui?.activeFlashcardEditId || "",
      activeStudyEditId: candidate.ui?.activeStudyEditId || "",
      activeQuestionEditId: candidate.ui?.activeQuestionEditId || "",
      activeLegalMaterialEditId: candidate.ui?.activeLegalMaterialEditId || "",
      activeSubjectEditId: candidate.ui?.activeSubjectEditId || "",
      activeTopicEditId: candidate.ui?.activeTopicEditId || "",
    },
  };
  mergeAttachIds(normalized);
  return normalized;
}

function createEmptyState(profile = {}) {
  const normalized = {
    version: 2,
    meta: { localSavedAt: "", tombstones: {}, revivals: {} },
    profile: makeProfile(profile),
    subjects: [],
    topics: [],
    questionLogs: [],
    studyLogs: [],
    flashcards: [],
    sources: [],
    notes: [],
    categories: [],
    goals: [],
    competitions: [],
    cases: { STJ: [], STF: [] },
    legalMaterials: [],
    revisions: [],
    errorNotebook: [],
    lawPlans: [],
    pendingSessions: [],
    cycleSettings: normalizeCycleSettings(),
    edital: normalizeEditalData(),
    media: { url: "" },
    account: { name: "", email: "" },
    settings: { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 30, longBreakEveryMinutes: 120, cycles: 4, tickLofiEnabled: true },
    flashcardSettings: { reviewCounter: 0, srsVersion: 1, intervals: { hard: 1, medium: 2, easy: 3 } },
      ui: {
        view: "hoje",
        theme: "light",
        caseCourt: "STJ",
        caseFormCourt: "STJ",
        caseSearchScope: "all",
        caseSearch: "",
        caseSubjectFilter: "",
        caseTopicFilter: "",
        legalMaterialSearch: "",
        globalSearch: "",
        legalMaterialSubjectFilter: "",
        legalMaterialTopicFilter: "",
        reportRange: "day",
        questionPrecisionRange: "week",
        reportMode: "timeline",
        reportGroup: "subjects",
        reportCompetitionId: "",
        reportReferenceDate: todayISO(),
        reportCustomStart: todayISO(),
        reportCustomEnd: todayISO(),
      controlRange: "week",
      controlDayDate: todayISO(),
      controlWeekDate: todayISO(),
      controlMonth: todayISO().slice(0, 7),
      controlYear: new Date().getFullYear(),
      activeFlashcardId: "",
      flashcardAnswerOpen: false,
      flashcardReviewOrder: "random",
      flashcardReviewQueue: "today",
      flashcardReviewScope: "all",
      flashcardReviewSubjectId: "",
      flashcardReviewTopicId: "",
      activeSourceId: "",
      activeSourceEditId: "",
      activeNoteId: "",
      activeCaseEditId: "",
      activeCaseEditCourt: "",
      activeFlashcardEditId: "",
      activeStudyEditId: "",
      activeQuestionEditId: "",
      activeLegalMaterialEditId: "",
      activeSubjectEditId: "",
      activeTopicEditId: "",
    },
  };
  mergeAttachIds(normalized);
  return normalized;
}

function createSeedState() {
  const profile = state?.profile || {};
  const now = new Date();
  const s1 = uid();
  const s2 = uid();
  const s3 = uid();
  const t1 = uid();
  const t2 = uid();
  const t3 = uid();
  const t4 = uid();
  const t5 = uid();
  const day = (offset) => toISODate(addDays(now, offset));

  return {
    ...createEmptyState(profile),
    version: 2,
    subjects: [
      { id: s1, name: "Direito Constitucional", color: "#0f766e", goalHours: 5 },
      { id: s2, name: "Direito Administrativo", color: "#c2410c", goalHours: 4 },
      { id: s3, name: "Português", color: "#2563eb", goalHours: 3 },
    ],
    topics: [
      { id: t1, subjectId: s1, name: "Controle de constitucionalidade", priority: "Alta" },
      { id: t2, subjectId: s1, name: "Direitos fundamentais", priority: "Média" },
      { id: t3, subjectId: s2, name: "Atos administrativos", priority: "Alta" },
      { id: t4, subjectId: s2, name: "Improbidade administrativa", priority: "Média" },
      { id: t5, subjectId: s3, name: "Sintaxe do período composto", priority: "Alta" },
    ],
    questionLogs: [
      { id: uid(), topicId: t1, correct: 18, wrong: 6, date: day(-6), notes: "Revisar efeitos da decisão." },
      { id: uid(), topicId: t2, correct: 21, wrong: 4, date: day(-4), notes: "" },
      { id: uid(), topicId: t3, correct: 13, wrong: 9, date: day(-2), notes: "Confusão entre anulação e revogação." },
      { id: uid(), topicId: t5, correct: 16, wrong: 8, date: day(-1), notes: "Orações subordinadas." },
    ],
    studyLogs: [
      { id: uid(), topicId: t1, minutes: 50, date: day(-6), source: "Manual", note: "Lei seca e resumo." },
      { id: uid(), topicId: t2, minutes: 70, date: day(-5), source: "Pomodoro", note: "Questões comentadas." },
      { id: uid(), topicId: t3, minutes: 45, date: day(-3), source: "Manual", note: "" },
      { id: uid(), topicId: t4, minutes: 60, date: day(-2), source: "Pomodoro", note: "Jurisprudência." },
      { id: uid(), topicId: t5, minutes: 35, date: day(-1), source: "Manual", note: "" },
      { id: uid(), topicId: t1, minutes: 25, date: day(0), source: "Pomodoro", note: "Revisão rápida." },
    ],
    flashcards: [
      {
        id: uid(),
        topicId: t1,
        front: "Quando cabe controle concentrado de constitucionalidade?",
        back: "Quando a discussão recai diretamente sobre a validade constitucional de lei ou ato normativo perante a Constituição.",
        priority: "Alta",
        difficulty: "hard",
        createdAt: day(-3),
        dueDate: day(0),
        nextDueReviewNumber: 0,
        reviews: 0,
        correct: 0,
        wrong: 0,
        lastReviewed: "",
      },
      {
        id: uid(),
        topicId: t3,
        front: "Diferença entre anulação e revogação do ato administrativo.",
        back: "Anulação decorre de ilegalidade e pode ter efeitos retroativos; revogação decorre de conveniência e oportunidade.",
        priority: "Média",
        difficulty: "medium",
        createdAt: day(-2),
        dueDate: day(0),
        nextDueReviewNumber: 0,
        reviews: 0,
        correct: 0,
        wrong: 0,
        lastReviewed: "",
      },
    ],
    cases: {
      STJ: [
        {
          id: uid(),
          topicId: t4,
          title: "Improbidade administrativa e dolo específico",
          date: day(-10),
          theme: "Tema repetitivo",
          summary: "Registrar a tese, fundamentos centrais e impacto em questões sobre responsabilização.",
          source: "",
        },
      ],
      STF: [
        {
          id: uid(),
          topicId: t1,
          title: "Controle concentrado e efeitos da decisão",
          date: day(-8),
          theme: "ADI",
          summary: "Separar efeitos, modulação e legitimados para revisão antes do simulado.",
          source: "",
        },
      ],
    },
    media: { url: "" },
    settings: { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 30, longBreakEveryMinutes: 120, cycles: 4, tickLofiEnabled: true },
      ui: {
        view: "hoje",
        theme: state?.ui?.theme === "dark" ? "dark" : "light",
        caseCourt: "STJ",
        caseFormCourt: "STJ",
        caseSearchScope: "all",
        caseSearch: "",
        caseSubjectFilter: "",
        caseTopicFilter: "",
        legalMaterialSearch: "",
        globalSearch: "",
        legalMaterialSubjectFilter: "",
        legalMaterialTopicFilter: "",
        reportRange: "day",
        questionPrecisionRange: "week",
        reportMode: "timeline",
        reportGroup: "subjects",
        reportCompetitionId: "",
        reportReferenceDate: todayISO(),
        reportCustomStart: todayISO(),
        reportCustomEnd: todayISO(),
      controlRange: "week",
      activeFlashcardId: "",
      flashcardAnswerOpen: false,
      flashcardReviewOrder: "random",
      flashcardReviewQueue: "today",
      flashcardReviewScope: "all",
      flashcardReviewSubjectId: "",
      flashcardReviewTopicId: "",
    },
  };
}

/** Exclusões viram lápides (para outro aparelho não ressuscitar o item); o que voltou vira "revivido". */
function trackStateDeletions() {
  try {
    if (state.__ids) state.__ids = mergeRecordDeletions(state, state.__ids, new Date().toISOString());
    else mergeAttachIds(state);
  } catch (error) {
    console.warn("Falha ao registrar exclusões:", error);
  }
}

function saveState(options = {}) {
  state.profile = makeProfile(state.profile);
  const root = getProfilesRoot();
  const previousRecord = root.profiles.find((profile) => profile.id === state.profile.id) || {};
  const login = normalizeProfileLogin(state.profile.name || previousRecord.name);
  const remoteActive = isRemoteSessionActive();
  if (!login || (!state.profile.pinHash && !remoteActive)) return;
  const savedAt = new Date().toISOString();
  trackStateDeletions();
  state.meta = { ...(state.meta || {}), localSavedAt: savedAt };
  const profileRecord = {
    id: state.profile.id,
    name: state.profile.name || "Perfil sem nome",
    login,
    pinHash: state.profile.pinHash || previousRecord.pinHash || (remoteActive ? "supabase-auth" : ""),
    updatedAt: savedAt,
  };
  const profiles = root.profiles.filter((profile) => {
    const profileLogin = profile.login || normalizeProfileLogin(profile.name);
    return profile.id !== state.profile.id && profileLogin !== login;
  });
  profiles.push(profileRecord);
  profiles.sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const serializedState = JSON.stringify(state);
  const serializedRoot = JSON.stringify({ activeProfileId: "", profiles });
  const profileKey = profileStorageKey(state.profile.id);
  const backupKey = stateBackupStorageKey(state.profile.id);
  const meaningfulBackupKey = meaningfulStateBackupStorageKey(state.profile.id);
  const sessionWritten = safeStorageSet(sessionStorage, ACTIVE_SESSION_PROFILE_KEY, state.profile.id);
  const stateWritten = safeStorageSet(localStorage, profileKey, serializedState);
  const rootWritten = safeStorageSet(localStorage, PROFILE_ROOT_KEY, serializedRoot);
  safeStorageSet(sessionStorage, backupKey, serializedState);
  safeStorageSet(localStorage, backupKey, serializedState);
  if (stateHasMeaningfulData(state)) {
    safeStorageSet(localStorage, meaningfulBackupKey, serializedState);
    writeAuxiliaryBackupSnapshot(serializedState, savedAt);
  }
  if (!sessionWritten || !stateWritten || !rootWritten) {
    setSyncStatus("error", "Falha ao salvar localmente. Uma copia de seguranca foi tentada nesta sessao.");
    showToast("Falha ao salvar localmente. Confira espaco do navegador; tente exportar um backup.");
    return;
  }
  if (options.syncRemote !== false) queueRemoteSave();
  else if (!isRemoteSessionActive()) setSyncStatus("local");
}

function getSubject(id) {
  return state.subjects.find((subject) => subject.id === id);
}

function getCompetition(id) {
  return state.competitions.find((competition) => competition.id === id);
}

function getCompetitionLabel(id) {
  return getCompetition(id)?.name || "Sem concurso";
}

function getTopic(id) {
  return state.topics.find((topic) => topic.id === id);
}

function getTopicLabel(topicId) {
  const topic = getTopic(topicId);
  if (!topic) return "Assunto removido";
  const subject = getSubject(topic.subjectId);
  return `${subject?.name || "Sem matéria"}: ${topic.name}`;
}

function getEntrySubjectId(entry = {}) {
  return entry.subjectId || getTopic(entry.topicId)?.subjectId || "";
}

function getEntryScopeLabel(entry = {}) {
  if (entry.topicId && getTopic(entry.topicId)) return getTopicLabel(entry.topicId);
  const subject = getSubject(getEntrySubjectId(entry));
  return subject ? subject.name : "Sem vínculo";
}

function resolveSubjectTopic(subjectSelector, topicSelector) {
  const topicId = $(topicSelector)?.value || "";
  const topic = getTopic(topicId);
  return {
    subjectId: topic?.subjectId || $(subjectSelector)?.value || "",
    topicId,
  };
}

function getTopicColor(topicId) {
  const topic = getTopic(topicId);
  const subject = topic ? getSubject(topic.subjectId) : null;
  return subject?.color || "#0f766e";
}

function getTopicStats(topicId, questionLogs = state.questionLogs) {
  const logs = questionLogs.filter((log) => log.topicId === topicId);
  const correct = logs.reduce((sum, log) => sum + Number(log.correct || 0), 0);
  const wrong = logs.reduce((sum, log) => sum + Number(log.wrong || 0), 0);
  const guessed = logs.reduce((sum, log) => sum + Math.min(Number(log.correct || 0), Number(log.guessed || 0)), 0);
  const total = correct + wrong;
  return {
    correct,
    wrong,
    guessed,
    total,
    accuracy: total ? (correct / total) * 100 : 0,
    solidAccuracy: total ? ((correct - guessed) / total) * 100 : 0, // acertos sem contar os de chute
  };
}

function getSubjectStats(subjectId) {
  const questionLogs = state.questionLogs.filter((log) => getEntrySubjectId(log) === subjectId);
  const studyLogs = state.studyLogs.filter((log) => getEntrySubjectId(log) === subjectId);
  const correct = questionLogs.reduce((sum, log) => sum + Number(log.correct || 0), 0);
  const wrong = questionLogs.reduce((sum, log) => sum + Number(log.wrong || 0), 0);
  const minutes = studyLogs.reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const total = correct + wrong;
  return {
    minutes,
    correct,
    wrong,
    total,
    accuracy: total ? (correct / total) * 100 : 0,
  };
}

function getRangePredicate(range) {
  const today = parseISODate(todayISO());
  const year = today.getFullYear();
  const month = today.getMonth();
  const monday = addDays(today, -((today.getDay() + 6) % 7));

  if (range === "day") {
    const date = todayISO();
    return (log) => log.date === date;
  }

  if (range === "week") {
    return (log) => {
      const date = parseISODate(log.date);
      return date >= monday && date <= today;
    };
  }

  if (range === "month") {
    return (log) => {
      const date = parseISODate(log.date);
      return date.getFullYear() === year && date.getMonth() === month;
    };
  }

  return (log) => {
    const date = parseISODate(log.date);
    return date.getFullYear() === year;
  };
}

function getRangeLabel(range) {
  return { day: "hoje", week: "na semana", month: "no mês", year: "no ano" }[range] || "no período";
}

/** Relatórios sempre abrem no dia atual (a navegação por datas vale só enquanto você está na tela). */
function reportResetToToday() {
  const today = todayISO();
  state.ui.reportRange = "day";
  state.ui.reportReferenceDate = today;
  state.ui.reportCustomStart = today;
  state.ui.reportCustomEnd = today;
}

function setView(view, options = {}) {
  if (view === "relatorios" && state.ui.view !== "relatorios") reportResetToToday();
  state.ui.view = view;
  saveState();
  render();
  if (options.scrollTop) scrollToPageTop();
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(showToast.timeout);
  showToast.timeout = window.setTimeout(() => toast.classList.remove("show"), 2600);
}

function updateScrollTopButton() {
  $("#scrollTopBtn")?.classList.toggle("visible", window.scrollY > 420);
}

function scrollToPageTop() {
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
}

function getSearchExcerpt(value, query, maxLength = 170) {
  const text = richTextToPlain(value).replace(/\s+/g, " ").trim();
  if (!text) return "";
  const search = normalizeSearchText(query);
  const normalized = normalizeSearchText(text);
  const hitIndex = search ? normalized.indexOf(search) : -1;
  const start = hitIndex > 40 ? Math.max(0, hitIndex - 40) : 0;
  const excerpt = text.slice(start, start + maxLength).trim();
  return `${start > 0 ? "... " : ""}${excerpt}${text.length > start + maxLength ? " ..." : ""}`;
}

function makeGlobalSearchResult(section, title, text, view, data = {}) {
  return {
    section,
    title: title || "Sem titulo",
    text: text || "",
    view,
    data,
  };
}

function resultMatchesQuery(result, query) {
  const search = normalizeSearchText(query);
  if (!search) return false;
  return normalizeSearchText([result.section, result.title, result.text, ...Object.values(result.data || {})].join(" ")).includes(search);
}

function buildGlobalSearchResults(query) {
  const results = [];
  const add = (result) => {
    if (results.length >= GLOBAL_SEARCH_LIMIT) return;
    if (resultMatchesQuery(result, query)) results.push(result);
  };

  state.subjects.forEach((subject) => {
    add(
      makeGlobalSearchResult(
        "Materias",
        subject.name,
        `Meta ${subject.goalHours || 0}h. ${state.topics.filter((topic) => topic.subjectId === subject.id).length} assuntos.`,
        "plano",
        { type: "subject", id: subject.id, subjectId: subject.id }
      )
    );
  });

  state.topics.forEach((topic) => {
    const subject = getSubject(topic.subjectId);
    add(
      makeGlobalSearchResult(
        "Assuntos",
        topic.name,
        `${subject?.name || "Sem materia"} - ${topic.total || 0} questoes, ${topic.correct || 0} acertos, ${topic.wrong || 0} erros.`,
        "plano",
        { type: "topic", id: topic.id, subjectId: topic.subjectId, topicId: topic.id }
      )
    );
  });

  state.flashcards.forEach((card) => {
    add(
      makeGlobalSearchResult(
        "Flashcards",
        getSearchExcerpt(card.front, query, 90) || "Flashcard",
        `${getEntryScopeLabel(card)}. ${getSearchExcerpt(card.back, query, 190)} ${card.priority || ""} ${card.difficulty || ""}`,
        "flashcards",
        { type: "flashcard", id: card.id, subjectId: getEntrySubjectId(card), topicId: card.topicId || "" }
      )
    );
  });

  state.sources.forEach((source) => {
    add(
      makeGlobalSearchResult(
        "Fontes",
        source.title,
        `${source.category || "Sem categoria"} ${source.url || ""} ${getSearchExcerpt(source.content, query)}`,
        "anotacoes",
        { type: "source", id: source.id }
      )
    );
  });

  state.notes.forEach((note) => {
    const source = getSource(note.sourceId);
    add(
      makeGlobalSearchResult(
        "Anotacoes",
        note.title,
        `${note.category || "Sem categoria"} ${source?.title || ""} ${getSearchExcerpt(note.content, query)}`,
        "anotacoes",
        { type: "note", id: note.id, sourceId: note.sourceId || "" }
      )
    );
  });

  Object.entries(state.cases || {}).forEach(([court, cases]) => {
    cases.forEach((item) => {
      add(
        makeGlobalSearchResult(
          `Jurisprudencia ${court}`,
          item.title,
          `${getEntryScopeLabel(item)} ${formatDate(item.date)} ${hashtagsToInput(item.tags)} ${getSearchExcerpt(item.summary, query)}`,
          "jurisprudencias",
          { type: "case", id: item.id, court, subjectId: getEntrySubjectId(item), topicId: item.topicId || "" }
        )
      );
    });
  });

  (state.legalMaterials || []).forEach((item) => {
    add(
      makeGlobalSearchResult(
        "Leis e tabelas",
        item.title,
        `${legalMaterialTypeLabel(item.type)} ${item.reference || ""} ${getEntryScopeLabel(item)} ${item.source || ""} ${item.type === "image" ? "" : getSearchExcerpt(item.content, query)}`,
        "jurisprudencias",
        { type: "legalMaterial", id: item.id, subjectId: getEntrySubjectId(item), topicId: item.topicId || "" }
      )
    );
  });

  (state.errorNotebook || []).forEach((entry) => {
    add(
      makeGlobalSearchResult(
        "Caderno de erros",
        getSearchExcerpt(entry.statement, query, 90) || "Erro registrado",
        `${getEntryScopeLabel(entry)} ${entry.source || ""} ${entry.foundation || ""} ${hashtagsToInput(entry.tags)} ${getSearchExcerpt(entry.correctAnswer, query, 160)} ${getSearchExcerpt(entry.rule, query, 160)} ${getSearchExcerpt(typeof erroNotesText === "function" ? erroNotesText(entry.notes) : "", query, 160)}`,
        "erros",
        { type: "errorEntry", id: entry.id, subjectId: getEntrySubjectId(entry), topicId: entry.topicId || "" }
      )
    );
  });

  (state.lawPlans || []).forEach((plan) => {
    add(
      makeGlobalSearchResult(
        "Lei seca",
        plan.title,
        `${plan.unitLabel} ${plan.startUnit}-${plan.endUnit} ${getSubject(plan.subjectId)?.name || ""} ${plan.url || ""}`,
        "leiseca",
        { type: "lawPlan", id: plan.id, subjectId: plan.subjectId || "" }
      )
    );
  });

  (state.edital?.items || []).forEach((item) => {
    add(
      makeGlobalSearchResult(
        "Edital",
        item.topicName,
        `${item.subjectName || "Conhecimentos gerais"} ${state.edital.examName || ""} ${state.edital.targetRole || ""}`,
        "edital",
        { type: "edital", id: String(item.order || ""), subjectName: item.subjectName || "" }
      )
    );
  });

  return results;
}

function renderGlobalSearch() {
  const input = $("#globalSearchInput");
  const resultsBox = $("#globalSearchResults");
  const clearButton = $("#globalSearchClearBtn");
  if (!input || !resultsBox || !clearButton) return;

  const query = state.ui.globalSearch || "";
  if (document.activeElement !== input) input.value = query;
  clearButton.hidden = !query.trim();

  if (query.trim().length < 2) {
    resultsBox.classList.remove("open");
    resultsBox.innerHTML = "";
    return;
  }

  const results = buildGlobalSearchResults(query);
  resultsBox.classList.add("open");
  resultsBox.innerHTML = results.length
    ? results
        .map((result) => {
          const dataset = Object.entries({ ...result.data, view: result.view })
            .map(([key, value]) => {
              const attr = key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
              return `data-${attr}="${escapeHTML(String(value ?? ""))}"`;
            })
            .join(" ");
          return `
            <button class="global-result" data-global-result="true" ${dataset} type="button">
              <small>${escapeHTML(result.section)}</small>
              <strong>${escapeHTML(result.title)}</strong>
              ${result.text ? `<span>${escapeHTML(result.text)}</span>` : ""}
            </button>
          `;
        })
        .join("")
    : `<div class="empty-state">Nenhum resultado encontrado.</div>`;
}

function openGlobalSearchResult(button) {
  const type = button.dataset.type || "";
  const id = button.dataset.id || "";
  const view = button.dataset.view || "dashboard";

  if (type === "flashcard") {
    state.ui.flashcardReviewScope = button.dataset.topicId ? "topic" : button.dataset.subjectId ? "subject" : "all";
    state.ui.flashcardReviewSubjectId = button.dataset.subjectId || state.ui.flashcardReviewSubjectId;
    state.ui.flashcardReviewTopicId = button.dataset.topicId || state.ui.flashcardReviewTopicId;
    state.ui.activeFlashcardId = id;
    state.ui.flashcardAnswerOpen = false;
  }

  if (type === "source") {
    state.ui.activeSourceId = id;
  }

  if (type === "note") {
    state.ui.activeNoteId = id;
    if (button.dataset.sourceId) state.ui.activeSourceId = button.dataset.sourceId;
  }

  if (type === "case") {
    estruturaUI.jurisSection = "cases";
    state.ui.caseCourt = button.dataset.court || state.ui.caseCourt || "STJ";
    state.ui.caseSearchScope = "current";
    state.ui.caseSearch = "";
    state.ui.caseSubjectFilter = button.dataset.subjectId || "";
    state.ui.caseTopicFilter = button.dataset.topicId || "";
  }

  if (type === "legalMaterial") {
    estruturaUI.jurisSection = "material";
    estruturaUI.materialType = "all";
    const item = state.legalMaterials.find((material) => material.id === id);
    state.ui.legalMaterialSearch = item?.title || "";
    state.ui.legalMaterialSubjectFilter = button.dataset.subjectId || "";
    state.ui.legalMaterialTopicFilter = button.dataset.topicId || "";
  }

  state.ui.globalSearch = "";
  setView(view, { scrollTop: true });
}

function compactSelectLabel(value, maxLength = 52) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(12, maxLength - 3)).trim()}...`;
}

function renderTopicOption(topic, { includeSubject = false, maxLength = 52 } = {}) {
  const subject = getSubject(topic.subjectId);
  const fullLabel = includeSubject ? `${subject?.name || "Sem materia"} - ${topic.name}` : topic.name;
  return `<option value="${topic.id}" title="${escapeHTML(fullLabel)}">${escapeHTML(compactSelectLabel(fullLabel, maxLength))}</option>`;
}

function populateTopicSelect(select, { includeEmpty = false, subjectId = "", emptyLabel = "Sem vínculo" } = {}) {
  if (!select) return;
  const current = select.value;
  const options = state.topics
    .filter((topic) => !subjectId || topic.subjectId === subjectId)
    .map((topic) => {
      const subject = getSubject(topic.subjectId);
      return `<option value="${topic.id}">${escapeHTML(subject?.name || "Sem matéria")} - ${escapeHTML(topic.name)}</option>`;
    })
    .join("");
  const compactOptions = state.topics
    .filter((topic) => !subjectId || topic.subjectId === subjectId)
    .map((topic) => renderTopicOption(topic, { includeSubject: !subjectId, maxLength: subjectId ? 34 : 52 }))
    .join("");
  const topicIsAvailable = state.topics.some((topic) => topic.id === current && (!subjectId || topic.subjectId === subjectId));
  select.innerHTML = `${includeEmpty ? `<option value="">${escapeHTML(emptyLabel)}</option>` : ""}${compactOptions}`;
  if (topicIsAvailable || (includeEmpty && current === "")) {
    select.value = current;
  }
}

function populateSubjectSelect(select, { includeEmpty = false, emptyLabel = "Sem matéria" } = {}) {
  if (!select) return;
  const current = select.value;
  const options = state.subjects.map((subject) => `<option value="${subject.id}">${escapeHTML(subject.name)}</option>`).join("");
  select.innerHTML = `${includeEmpty ? `<option value="">${escapeHTML(emptyLabel)}</option>` : ""}${options}`;
  if (state.subjects.some((subject) => subject.id === current)) {
    select.value = current;
  } else if (includeEmpty) {
    select.value = "";
  }
}

function populateCompetitionSelect(select, { includeEmpty = true, emptyLabel = "Sem concurso" } = {}) {
  if (!select) return;
  const current = select.value;
  const options = state.competitions
    .map((competition) => {
      const label = compactSelectLabel(competition.name, 52);
      return `<option value="${competition.id}" title="${escapeHTML(competition.name)}">${escapeHTML(label)}</option>`;
    })
    .join("");
  select.innerHTML = `${includeEmpty ? `<option value="">${escapeHTML(emptyLabel)}</option>` : ""}${options}`;
  if (state.competitions.some((competition) => competition.id === current)) {
    select.value = current;
  } else if (includeEmpty) {
    select.value = "";
  }
}

function populateFlashcardReviewSelectors() {
  const orderSelect = $("#flashcardReviewOrder");
  const queueSelect = $("#flashcardReviewQueue");
  const scopeSelect = $("#flashcardReviewScope");
  const subjectSelect = $("#flashcardReviewSubject");
  const topicSelect = $("#flashcardReviewTopic");
  if (!orderSelect || !queueSelect || !scopeSelect || !subjectSelect || !topicSelect) return;

  state.ui.flashcardReviewOrder = state.ui.flashcardReviewOrder === "due" ? "due" : "random";
  state.ui.flashcardReviewQueue = ["today", "overdue", "hard", "allDue"].includes(state.ui.flashcardReviewQueue) ? state.ui.flashcardReviewQueue : "today";
  state.ui.flashcardReviewScope = ["all", "subject", "topic"].includes(state.ui.flashcardReviewScope) ? state.ui.flashcardReviewScope : "all";

  if (!state.subjects.some((subject) => subject.id === state.ui.flashcardReviewSubjectId)) {
    state.ui.flashcardReviewSubjectId = state.subjects[0]?.id || "";
  }
  if (!state.topics.some((topic) => topic.id === state.ui.flashcardReviewTopicId)) {
    state.ui.flashcardReviewTopicId = state.topics[0]?.id || "";
  }

  orderSelect.value = state.ui.flashcardReviewOrder;
  queueSelect.value = state.ui.flashcardReviewQueue;
  scopeSelect.value = state.ui.flashcardReviewScope;
  subjectSelect.innerHTML = state.subjects.map((subject) => `<option value="${subject.id}">${escapeHTML(subject.name)}</option>`).join("");
  topicSelect.innerHTML = state.topics
    .map((topic) => {
      const subject = getSubject(topic.subjectId);
      return `<option value="${topic.id}">${escapeHTML(subject?.name || "Sem matéria")} - ${escapeHTML(topic.name)}</option>`;
    })
    .join("");
  topicSelect.innerHTML = state.topics.map((topic) => renderTopicOption(topic, { includeSubject: true, maxLength: 52 })).join("");
  subjectSelect.value = state.ui.flashcardReviewSubjectId;
  topicSelect.value = state.ui.flashcardReviewTopicId;

  const scope = state.ui.flashcardReviewScope;
  subjectSelect.closest("label").hidden = scope !== "subject";
  topicSelect.closest("label").hidden = scope !== "topic";
  subjectSelect.disabled = scope !== "subject" || state.subjects.length === 0;
  topicSelect.disabled = scope !== "topic" || state.topics.length === 0;
}

function populateCaseFilterSelectors() {
  // O menu "Matérias e assuntos" (estrutura.js) substituiu os seletores: aqui só a caixa de busca da aba.
  const searchInput = $("#caseSearch");
  if (searchInput && document.activeElement !== searchInput) searchInput.value = state.ui.caseSearch || "";
}

function populateLegalMaterialFilterSelectors() {
  const searchInput = $("#legalMaterialSearch");
  if (searchInput && document.activeElement !== searchInput) searchInput.value = state.ui.legalMaterialSearch || "";
}

function ensureFormDefaults() {
  $("#questionDate").value ||= todayISO();
  $("#studyDate").value ||= todayISO();
  $("#caseDate").value ||= todayISO();
  $("#focusMinutes").value = state.settings.focusMinutes;
  $("#breakMinutes").value = state.settings.breakMinutes;
  $("#longBreakMinutes").value = state.settings.longBreakMinutes || 30;
  $("#longBreakEveryMinutes").value = state.settings.longBreakEveryMinutes || 120;
  $("#cycleTotal").value = state.settings.cycles;
  $("#musicUrl").value = state.media.url;
  $("#hardInterval").value = state.flashcardSettings.intervals.hard;
  $("#mediumInterval").value = state.flashcardSettings.intervals.medium;
  $("#easyInterval").value = state.flashcardSettings.intervals.easy;
  $("#controlDayDate").value = state.ui.controlDayDate || todayISO();
  $("#controlWeekDate").value = state.ui.controlWeekDate || todayISO();
  $("#controlMonthInput").value = state.ui.controlMonth || todayISO().slice(0, 7);
  $("#controlYearInput").value = state.ui.controlYear || new Date().getFullYear();
  $("#goalDate").value ||= todayISO();
  $("#accountName").value = state.account.name || state.profile.name || "";
  $("#accountEmail").value = state.account.email || "";
}

function applyTheme() {
  const isDark = state.ui.theme === "dark";
  document.body.classList.toggle("theme-dark", isDark);
}

function isProfileAuthenticated() {
  return Boolean(sessionStorage.getItem(ACTIVE_SESSION_PROFILE_KEY));
}

function applyProfileLock() {
  document.body.classList.toggle("profile-locked", !isProfileAuthenticated());
}

function render() {
  applyTheme();
  applyProfileLock();
  ensureFormDefaults();
  renderNavigation();
  renderProfilePanel();
  renderSelectors();
  renderDashboard();
  drawStudyCanvas();
  renderDailyReview();
  renderControl();
  renderGoals();
  renderPlan();
  renderCompetitions();
  renderEdital();
  renderQuestions();
  renderFlashcards();
  renderNotes();
  renderCases();
  renderCycle();
  renderPomodoro();
  renderReports();
  renderAccountPanel();
  restoreUnsavedFormDrafts();
  restorePomodoroCheckpointOnce();
}

function renderNavigation() {
  $$(".view").forEach((view) => view.classList.toggle("active", view.id === state.ui.view));
  $$(".nav-button, .topbar-actions .button, .quick-actions .button").forEach((button) => {
    if (button.dataset.view) button.classList.toggle("active", button.dataset.view === state.ui.view);
  });
  $("#pageTitle").textContent = titles[state.ui.view] || "Painel";
  $("#currentDate").textContent = new Date().toLocaleDateString("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const themeToggle = $("#themeToggleBtn");
  if (themeToggle) {
    const isDark = state.ui.theme === "dark";
    themeToggle.textContent = isDark ? "Modo claro" : "Modo escuro";
    themeToggle.setAttribute("aria-pressed", String(isDark));
  }
  renderSyncStatus();
  renderGlobalSearch();
}

function renderProfilePanel() {
  const isAuthenticated = isProfileAuthenticated();
  const onlineMode = isSupabaseConfigured();
  const name = state.profile?.name?.trim();
  $("#profileLabel").textContent = isAuthenticated && name ? `Perfil: ${name}` : onlineMode ? "Entrar na conta online" : "Entrar no meu perfil";
  $("#profileName").placeholder = onlineMode ? "seu@email.com" : "Ex.: Ana, Joao, Yury";
  $("#profilePin").placeholder = onlineMode ? "Senha forte da conta online" : "Crie ou digite seu PIN";
  $("#profilePin").inputMode = onlineMode ? "text" : "numeric";
  if (document.activeElement !== $("#profileName")) {
    $("#profileName").value = isAuthenticated ? (onlineMode ? state.account?.email || name || "" : name || "") : "";
  }
  if (document.activeElement !== $("#profilePin")) $("#profilePin").value = "";
  $("#profileAccessBtn").textContent = isAuthenticated ? "Salvar acesso" : "Entrar";
  $("#profileSignupBtn").textContent = onlineMode ? "Criar conta" : "Criar perfil";
  $("#profileSignupBtn").disabled = isAuthenticated;
  $("#logoutProfileBtn").disabled = !isAuthenticated;
  $("#profileStatus").textContent = isAuthenticated && name
    ? onlineMode
      ? `Conta online ativa. Somente os dados de ${name} sao sincronizados para este login.`
      : `Somente os dados de ${name} estao abertos nesta sessao. Use Sair ao terminar.`
    : onlineMode
      ? "Use Entrar para conta existente ou Criar conta para e-mail novo. Todo cadastro novo exige confirmacao por e-mail."
      : "Use Entrar para abrir um perfil existente ou Criar perfil para começar zerado.";
  if (remoteStore.recoveryMode) {
    $("#profileStatus").textContent = "Link de recuperacao aceito. Abra a aba Conta e defina uma nova senha.";
  }
  $("#forgotPasswordBtn").hidden = !onlineMode;
  $("#forgotPasswordBtn").disabled = !onlineMode;
  $("#forgotPasswordBtn").textContent = remoteStore.recoveryMode ? "Reenviar recuperacao" : "Esqueci a senha";
  const passwordControlsEnabled = onlineMode && isAuthenticated;
  $("#newPasswordInput").disabled = !passwordControlsEnabled;
  $("#updatePasswordBtn").disabled = !passwordControlsEnabled;
  $("#sendRecoveryFromAccountBtn").disabled = !onlineMode;
}

function renderAccountPanel() {
  const list = $("#accountStatusList");
  if (!list) return;
  const authenticated = isProfileAuthenticated();
  const online = isRemoteSessionActive();
  const configured = isSupabaseConfigured();
  const syncLabel = remoteStore.syncStatus === "saved" && remoteStore.lastSyncAt
    ? `Ultimo salvamento: ${new Date(remoteStore.lastSyncAt).toLocaleString("pt-BR")}`
    : remoteStore.lastSyncError || (configured ? "Aguardando login online" : "Modo local");

  const rows = [
    ["Conta", authenticated ? state.account?.email || state.profile?.name || "Perfil aberto" : "Nenhum perfil aberto"],
    ["Armazenamento", online ? "Supabase com dados isolados por usuario" : configured ? "Supabase configurado, mas sem sessao online" : "Somente este navegador"],
    ["Sincronizacao", syncLabel],
    ["Backup", "Use Gerar backup antes de apagar dados ou trocar de navegador"],
  ];

  list.innerHTML = rows
    .map(
      ([label, value]) => `
        <div class="account-status-row">
          <span>${escapeHTML(label)}</span>
          <strong>${escapeHTML(value)}</strong>
        </div>
      `
    )
    .join("");

  const forceSyncBtn = $("#forceSyncBtn");
  const deleteBtn = $("#deleteAccountDataBtn");
  if (forceSyncBtn) forceSyncBtn.disabled = !authenticated;
  if (deleteBtn) deleteBtn.disabled = !authenticated;
  renderLocalRecoveryList();
  renderCloudVersions();
}

function getRecoveryDataCounts(candidate) {
  const keys = {
    subjects: "materias",
    topics: "assuntos",
    studyLogs: "estudos",
    questionLogs: "questoes",
    flashcards: "flashcards",
    notes: "anotacoes",
    sources: "fontes",
    cases: "jurisprudencias",
    legalMaterials: "leis/tabelas",
    editalItems: "edital",
    competitions: "concursos",
    errorNotebook: "erros",
    revisions: "revisoes",
    lawPlans: "lei seca",
  };
  return Object.entries(keys).map(([key, label]) => ({
    key,
    label,
    count: Array.isArray(candidate?.[key]) ? candidate[key].length : 0,
  }));
}

function getRecoveryDataTotal(candidate) {
  return getRecoveryDataCounts(candidate).reduce((sum, item) => sum + item.count, 0);
}

function getRecoveryStateFromStorageKey(key) {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  const payload = parsed?.data ? parsed.data : parsed;
  if (!payload || typeof payload !== "object") return null;
  return normalizeState(payload, payload.profile?.id);
}

function makeRecoveryCandidate(key, candidateState, sourceLabel = "Navegador") {
  const total = getRecoveryDataTotal(candidateState);
  return {
    key,
    state: candidateState,
    total,
    sourceLabel,
    updatedAt: candidateState.meta?.localSavedAt || "",
    label: candidateState.account?.email || candidateState.profile?.name || key.replace(/^ymEstudos\./, ""),
    counts: getRecoveryDataCounts(candidateState).filter((item) => item.count > 0),
  };
}

function mergeRecoveryCandidates(candidates) {
  const byKey = new Map();
  candidates.forEach((candidate) => {
    if (!candidate?.key || !stateHasMeaningfulData(candidate.state)) return;
    const current = byKey.get(candidate.key);
    if (!current || candidate.total > current.total || timestampMs(candidate.updatedAt) > timestampMs(current.updatedAt)) {
      byKey.set(candidate.key, candidate);
    }
  });
  return Array.from(byKey.values()).sort((a, b) => b.total - a.total || timestampMs(b.updatedAt) - timestampMs(a.updatedAt));
}

function getAuxiliaryBackupIndex() {
  const index = readJSON(AUXILIARY_BACKUP_INDEX_KEY);
  return Array.isArray(index?.items) ? index.items : [];
}

function saveAuxiliaryBackupIndex(items) {
  safeStorageSet(
    localStorage,
    AUXILIARY_BACKUP_INDEX_KEY,
    JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), items: items.slice(0, 80) })
  );
}

function shouldCreateAuxiliaryBackup(profileId, savedAt, options = {}) {
  if (options.force) return true;
  const savedMs = timestampMs(savedAt) || Date.now();
  let lastMs = 0;
  try {
    lastMs = Number(localStorage.getItem(`${AUXILIARY_BACKUP_LAST_KEY_PREFIX}${profileId}`)) || 0;
  } catch {
    lastMs = 0;
  }
  return savedMs - lastMs >= AUXILIARY_BACKUP_MIN_INTERVAL_MS;
}

function trimAuxiliaryLocalBackups(profileId, items) {
  const profileItems = items
    .filter((item) => item.profileId === profileId)
    .sort((a, b) => Number(b.createdMs || 0) - Number(a.createdMs || 0));
  const keep = new Set(profileItems.slice(0, AUXILIARY_BACKUP_LOCAL_FALLBACK_MAX).map((item) => item.key));
  const nextItems = items.filter((item) => {
    if (item.profileId !== profileId || keep.has(item.key)) return true;
    safeStorageRemove(localStorage, item.key);
    return false;
  });
  saveAuxiliaryBackupIndex(nextItems);
}

/**
 * Guarda uma cópia do estado no cofre auxiliar (IndexedDB, que tem muito mais espaço que o localStorage).
 * Só cai no localStorage, com poucas cópias, se o navegador não tiver IndexedDB.
 * kind: "auto" (a cada alguns minutos), "manual" ou "antes-de-restaurar". Devolve o item guardado ou null.
 */
async function writeAuxiliaryBackupSnapshot(serializedState, savedAt, options = {}) {
  try {
    if (!state.profile?.id || !stateHasMeaningfulData(state) || !shouldCreateAuxiliaryBackup(state.profile.id, savedAt, options)) return null;
    const profileId = state.profile.id;
    const kind = Object.prototype.hasOwnProperty.call(AUXILIARY_KIND_LABELS, options.kind) ? options.kind : "auto";
    const createdMs = timestampMs(savedAt) || Date.now();
    const key = `${AUXILIARY_BACKUP_KEY_PREFIX}${profileId}.${createdMs}.v1`;
    const item = {
      key,
      profileId,
      label: state.account?.email || state.profile?.name || "Perfil",
      updatedAt: savedAt,
      createdMs,
      total: getRecoveryDataTotal(state),
      kind,
    };
    safeStorageSet(localStorage, `${AUXILIARY_BACKUP_LAST_KEY_PREFIX}${profileId}`, String(createdMs));
    if (await writeAuxiliaryIndexedBackupSnapshot(item, serializedState)) return item;
    const items = getAuxiliaryBackupIndex().filter((backup) => backup.key !== key);
    if (safeStorageSet(localStorage, key, serializedState)) {
      items.unshift(item);
      trimAuxiliaryLocalBackups(profileId, items);
      return item;
    }
    return null;
  } catch (error) {
    console.warn("Falha ao gravar o cofre auxiliar:", error);
    return null;
  }
}

async function createAuxiliaryBackupNow() {
  if (!state.profile?.id || !isProfileAuthenticated()) {
    showToast("Entre na conta antes de criar o backup auxiliar.");
    return;
  }
  if (!stateHasMeaningfulData(state)) {
    showToast("Ainda nao ha dados de estudo para guardar no backup auxiliar.");
    return;
  }
  const savedAt = new Date().toISOString();
  state.meta = { ...(state.meta || {}), localSavedAt: savedAt };
  const serializedState = JSON.stringify(state);
  safeStorageSet(localStorage, meaningfulStateBackupStorageKey(state.profile.id), serializedState);
  const item = await writeAuxiliaryBackupSnapshot(serializedState, savedAt, { force: true, kind: "manual" });
  renderLocalRecoveryList();
  showToast(item ? "Backup auxiliar criado neste navegador." : "Nao foi possivel criar o backup auxiliar. Baixe um backup em arquivo.");
}

/**
 * Cópias auxiliares antigas ficavam no localStorage (até 5 por perfil, além das outras cópias do estado),
 * o que gastava a cota do navegador. Leva todas para o IndexedDB e libera o espaço.
 */
async function migrateAuxiliaryBackupsToIndexedDB() {
  try {
    if (!globalThis.indexedDB) return;
    const items = getAuxiliaryBackupIndex();
    const keys = new Set(items.map((item) => item.key));
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith(AUXILIARY_BACKUP_KEY_PREFIX) && key !== AUXILIARY_BACKUP_INDEX_KEY) keys.add(key);
    }
    for (const key of keys) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        JSON.parse(raw);
      } catch {
        safeStorageRemove(localStorage, key); // cópia corrompida: não serve para recuperar nada
        continue;
      }
      let record = items.find((item) => item.key === key);
      if (!record) {
        const found = /^ymEstudos\.auxBackup\.(.+)\.(\d+)\.v1$/.exec(key);
        if (!found) continue;
        record = { key, profileId: found[1], label: "Perfil", updatedAt: new Date(Number(found[2])).toISOString(), createdMs: Number(found[2]), total: 0 };
      }
      if (!(await writeAuxiliaryIndexedBackupSnapshot({ ...record, kind: record.kind || "auto" }, raw))) return; // sem IndexedDB: mantém as cópias locais
      safeStorageRemove(localStorage, key);
    }
    safeStorageRemove(localStorage, AUXILIARY_BACKUP_INDEX_KEY);
  } catch (error) {
    console.warn("Falha ao mover cópias auxiliares para o IndexedDB:", error);
  }
}

function openAuxiliaryBackupDB() {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(AUXILIARY_BACKUP_DB_NAME, AUXILIARY_BACKUP_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(AUXILIARY_BACKUP_STORE)) {
        const store = db.createObjectStore(AUXILIARY_BACKUP_STORE, { keyPath: "key" });
        store.createIndex("profileId", "profileId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function waitForTransaction(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function waitForRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writeAuxiliaryIndexedBackupSnapshot(item, serializedState) {
  try {
    const db = await openAuxiliaryBackupDB();
    if (!db) return false;
    const transaction = db.transaction(AUXILIARY_BACKUP_STORE, "readwrite");
    const complete = waitForTransaction(transaction);
    transaction.objectStore(AUXILIARY_BACKUP_STORE).put({
      ...item,
      state: JSON.parse(serializedState),
      sourceLabel: AUXILIARY_KIND_LABELS[item.kind] || AUXILIARY_KIND_LABELS.auto,
    });
    await complete;
    db.close();
    trimAuxiliaryIndexedBackups(item.profileId);
    return true;
  } catch (error) {
    console.warn("Falha ao gravar cofre auxiliar IndexedDB:", error);
    return false;
  }
}

async function trimAuxiliaryIndexedBackups(profileId) {
  try {
    const db = await openAuxiliaryBackupDB();
    if (!db) return;
    const readTransaction = db.transaction(AUXILIARY_BACKUP_STORE, "readonly");
    const readComplete = waitForTransaction(readTransaction);
    const all = await waitForRequest(readTransaction.objectStore(AUXILIARY_BACKUP_STORE).getAll());
    await readComplete;
    const mine = all.filter((item) => item.profileId === profileId).sort((a, b) => Number(b.createdMs || 0) - Number(a.createdMs || 0));
    // As cópias manuais e as de "antes de restaurar" têm cota própria: as automáticas não as empurram para fora.
    const extras = [...mine.filter((item) => (item.kind || "auto") === "auto").slice(AUXILIARY_BACKUP_MAX_PER_PROFILE), ...mine.filter((item) => (item.kind || "auto") !== "auto").slice(AUXILIARY_BACKUP_MAX_SPECIAL)];
    if (extras.length) {
      const writeTransaction = db.transaction(AUXILIARY_BACKUP_STORE, "readwrite");
      const writeComplete = waitForTransaction(writeTransaction);
      const store = writeTransaction.objectStore(AUXILIARY_BACKUP_STORE);
      extras.forEach((item) => store.delete(item.key));
      await writeComplete;
    }
    db.close();
  } catch (error) {
    console.warn("Falha ao limpar backups antigos do IndexedDB:", error);
  }
}

async function getIndexedRecoveryCandidates() {
  try {
    const db = await openAuxiliaryBackupDB();
    if (!db) return [];
    const transaction = db.transaction(AUXILIARY_BACKUP_STORE, "readonly");
    const complete = waitForTransaction(transaction);
    const records = await waitForRequest(transaction.objectStore(AUXILIARY_BACKUP_STORE).getAll());
    await complete;
    db.close();
    return records
      .map((record) => {
        const candidateState = normalizeState(record.state || record.data, record.state?.profile?.id || record.profileId);
        if (!stateHasMeaningfulData(candidateState)) return null;
        return {
          ...makeRecoveryCandidate(record.key, candidateState, record.sourceLabel || "Cofre auxiliar IndexedDB"),
          updatedAt: record.updatedAt || candidateState.meta?.localSavedAt || "",
        };
      })
      .filter(Boolean);
  } catch (error) {
    console.warn("Falha ao ler cofre auxiliar IndexedDB:", error);
    return [];
  }
}

function getLocalRecoveryCandidates() {
  const prefixes = [PROFILE_KEY_PREFIX, STATE_BACKUP_KEY_PREFIX, MEANINGFUL_STATE_BACKUP_KEY_PREFIX, AUXILIARY_BACKUP_KEY_PREFIX];
  const candidates = [];
  const seen = new Set();
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key || !prefixes.some((prefix) => key.startsWith(prefix)) || seen.has(key)) continue;
      seen.add(key);
      try {
        const candidateState = getRecoveryStateFromStorageKey(key);
        if (!stateHasMeaningfulData(candidateState)) continue;
        candidates.push(makeRecoveryCandidate(key, candidateState, key.startsWith(AUXILIARY_BACKUP_KEY_PREFIX) ? "Cofre auxiliar local" : "Navegador"));
      } catch (error) {
        console.warn("Backup local ignorado:", key, error);
      }
    }
  } catch (error) {
    console.warn("Falha ao listar backups locais:", error);
  }

  localRecoveryCandidateCache = mergeRecoveryCandidates([...localRecoveryCandidateCache, ...candidates]);
  return localRecoveryCandidateCache;
}

function findLocalRecoveryCandidate(key) {
  return localRecoveryCandidateCache.find((candidate) => candidate.key === key) || getLocalRecoveryCandidates().find((candidate) => candidate.key === key) || null;
}

function renderLocalRecoveryList(candidates = null) {
  const list = $("#localRecoveryList");
  if (!list) return;
  const items = candidates || getLocalRecoveryCandidates();
  list.innerHTML = items.length
    ? items
        .map((candidate) => {
          const updatedAt = candidate.updatedAt ? new Date(candidate.updatedAt).toLocaleString("pt-BR") : "sem data";
          const counts = candidate.counts.map((item) => `${item.label}: ${item.count}`).join(" | ");
          return `
            <article class="local-recovery-card">
              <div>
                <strong>${escapeHTML(candidate.label)}</strong>
                <small>${escapeHTML(candidate.sourceLabel)} - ${escapeHTML(updatedAt)} - ${candidate.total} itens encontrados</small>
                <span>${escapeHTML(counts)}</span>
              </div>
              <div class="inline-actions">
                <button class="mini-button" data-action="downloadLocalRecovery" data-id="${escapeHTML(candidate.key)}" type="button">Baixar</button>
                <button class="mini-button success" data-action="restoreLocalRecovery" data-id="${escapeHTML(candidate.key)}" type="button">Restaurar</button>
              </div>
            </article>
          `;
        })
        .join("")
    : `<div class="empty-state">Nenhuma copia local com dados foi encontrada neste navegador.</div>`;
}

async function scanLocalRecoveryCandidates() {
  const localCandidates = getLocalRecoveryCandidates();
  renderLocalRecoveryList(localCandidates);
  const indexedCandidates = await getIndexedRecoveryCandidates();
  localRecoveryCandidateCache = mergeRecoveryCandidates([...localCandidates, ...indexedCandidates]);
  renderLocalRecoveryList(localRecoveryCandidateCache);
  showToast(
    localRecoveryCandidateCache.length
      ? `${localRecoveryCandidateCache.length} copia(s) local(is) encontrada(s). Baixe antes de restaurar.`
      : "Nenhuma copia local com dados foi encontrada neste navegador."
  );
}

function downloadLocalRecoveryCandidate(key) {
  const candidate = findLocalRecoveryCandidate(key);
  if (!candidate) {
    showToast("Backup local nao encontrado neste navegador.");
    return;
  }
  const payload = JSON.stringify(
    {
      app: "estudos-track",
      version: 2,
      exportedAt: new Date().toISOString(),
      recoverySource: key,
      data: candidate.state,
    },
    null,
    2
  );
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `estudos-track-recuperacao-${todayISO()}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
  showToast("Backup local baixado.");
}

async function restoreLocalRecoveryCandidate(key) {
  const candidate = findLocalRecoveryCandidate(key);
  if (!candidate) {
    showToast("Backup local nao encontrado neste navegador.");
    return;
  }
  const confirmed = window.confirm(`Restaurar esta copia local com ${candidate.total} itens? Ela substitui o estado aberto neste login. Antes, o app guarda uma copia dos dados atuais no cofre automatico.`);
  if (!confirmed) return;
  if (stateHasMeaningfulData(state)) {
    const safety = await writeAuxiliaryBackupSnapshot(JSON.stringify(state), new Date().toISOString(), { force: true, kind: "antes-de-restaurar" });
    if (!safety && !window.confirm("Nao consegui guardar uma copia dos dados atuais antes de restaurar. Continuar mesmo assim?")) return;
  }

  const currentProfile = makeProfile(state.profile);
  const currentAccount = { ...(state.account || {}) };
  const restored = normalizeState(candidate.state, currentProfile.id);
  restored.profile = {
    ...restored.profile,
    ...currentProfile,
    name: currentProfile.name || restored.profile?.name || candidate.label,
    pinHash: currentProfile.pinHash || restored.profile?.pinHash || (isRemoteSessionActive() ? "supabase-auth" : ""),
  };
  restored.account = {
    ...restored.account,
    ...currentAccount,
    name: currentAccount.name || restored.account?.name || restored.profile.name,
    email: currentAccount.email || restored.account?.email || "",
  };

  state = restored;
  saveState({ syncRemote: false });
  const synced = isRemoteSessionActive() ? await saveRemoteStateNow() : false;
  resetTimer();
  render();
  showToast(synced ? "Copia local restaurada e reenviada ao Supabase." : "Copia local restaurada neste navegador.");
}

/* ---------- Versões na nuvem (histórico mantido pelo Supabase, ver supabase-history.sql) ---------- */

const CLOUD_HISTORY_KIND_LABELS = { auto: "Automática", "antes-de-restaurar": "Cópia de antes de restaurar" };
const cloudHistory = { loading: false, loaded: false, items: [], message: "" };

function cloudHistoryTable() {
  return `${getSupabaseSettings().table}_history`;
}

function cloudHistoryErrorMessage(error) {
  const text = `${error?.code || ""} ${error?.message || ""}`;
  if (error?.code === "PGRST205" || error?.code === "42P01" || Number(error?.status) === 404 || /schema cache|does not exist|find the table/i.test(text)) {
    return "O histórico ainda não está ativado na sua conta do Supabase. Rode o arquivo supabase-history.sql no SQL Editor (uma vez) e tente de novo.";
  }
  return "Não foi possível buscar as versões agora. Tente de novo em instantes.";
}

function renderCloudVersions() {
  const list = $("#cloudVersionsList");
  if (!list) return;
  if (cloudHistory.loading) {
    list.innerHTML = `<div class="empty-state">Buscando as versões salvas…</div>`;
    return;
  }
  if (!cloudHistory.items.length) {
    list.innerHTML = cloudHistory.message ? `<div class="empty-state">${escapeHTML(cloudHistory.message)}</div>` : "";
    return;
  }
  list.innerHTML = cloudHistory.items
    .map(
      (item) => `
        <article class="local-recovery-card">
          <div>
            <strong>${escapeHTML(new Date(item.saved_at).toLocaleString("pt-BR"))}</strong>
            <small>${escapeHTML(CLOUD_HISTORY_KIND_LABELS[item.kind] || CLOUD_HISTORY_KIND_LABELS.auto)}</small>
          </div>
          <div class="inline-actions">
            <button class="mini-button success" data-action="restoreCloudVersion" data-id="${escapeHTML(String(item.id))}" type="button">Voltar a esta versão</button>
          </div>
        </article>`
    )
    .join("");
}

async function loadCloudVersions() {
  if (!isRemoteSessionActive() || !remoteStore.user) {
    cloudHistory.items = [];
    cloudHistory.message = "Entre com e-mail e senha para ver as versões salvas na nuvem.";
    renderCloudVersions();
    return;
  }
  cloudHistory.loading = true;
  renderCloudVersions();
  try {
    const client = getSupabaseClient();
    const { data, error } = await client.from(cloudHistoryTable()).select("id,saved_at,kind").eq("user_id", remoteStore.user.id).order("saved_at", { ascending: false }).limit(60);
    if (error) throw error;
    cloudHistory.items = Array.isArray(data) ? data : [];
    cloudHistory.message = cloudHistory.items.length ? "" : "Ainda não há versões guardadas. Elas aparecem conforme você usa o site (no máximo uma a cada 2 horas).";
  } catch (error) {
    console.warn("Falha ao buscar versões na nuvem:", error);
    cloudHistory.items = [];
    cloudHistory.message = cloudHistoryErrorMessage(error);
  }
  cloudHistory.loading = false;
  cloudHistory.loaded = true;
  renderCloudVersions();
}

/**
 * Volta a conta para uma versão guardada no Supabase. Diferente de importar um backup (que se junta ao que há
 * na nuvem), aqui o que a versão não tem sai também dos outros aparelhos. Antes, guarda uma cópia do que está
 * aberto agora no cofre do navegador e no histórico da nuvem.
 */
async function restoreCloudVersion(versionId) {
  if (!isRemoteSessionActive() || !remoteStore.user) {
    showToast("Entre com e-mail e senha para voltar a uma versão da nuvem.");
    return;
  }
  const client = getSupabaseClient();
  const table = cloudHistoryTable();
  let row = null;
  try {
    const { data, error } = await client.from(table).select("id,saved_at,kind,state").eq("user_id", remoteStore.user.id).eq("id", versionId).maybeSingle();
    if (error) throw error;
    row = data;
  } catch (error) {
    showToast(cloudHistoryErrorMessage(error));
    return;
  }
  if (!row?.state) {
    showToast("Essa versão não foi encontrada. Atualize a lista.");
    return;
  }
  const restored = normalizeState(row.state, state.profile?.id);
  if (!stateHasMeaningfulData(restored)) {
    showToast("Essa versão está vazia. Escolha outra.");
    return;
  }
  const counts = getRecoveryDataCounts(restored).filter((item) => item.count > 0).map((item) => `${item.label}: ${item.count}`).join(", ");
  const confirmed = window.confirm(
    `Voltar a conta para a versão de ${new Date(row.saved_at).toLocaleString("pt-BR")}?\n\nConteudo: ${counts}.\n\nO que existe agora e nao esta nessa versao sai da conta e dos seus outros aparelhos (${getRecoveryDataTotal(state)} itens abertos agora). Antes, o app guarda uma copia do que esta aberto, no navegador e na nuvem, para voce poder voltar atras.`
  );
  if (!confirmed) return;

  const safetyLocal = stateHasMeaningfulData(state) ? await writeAuxiliaryBackupSnapshot(JSON.stringify(state), new Date().toISOString(), { force: true, kind: "antes-de-restaurar" }) : true;
  let safetyCloud = !stateHasMeaningfulData(state);
  if (!safetyCloud) {
    try {
      const { error } = await client.from(table).insert({ user_id: remoteStore.user.id, state: JSON.parse(JSON.stringify(state)), kind: "antes-de-restaurar" });
      safetyCloud = !error;
    } catch {
      safetyCloud = false;
    }
  }
  if (!safetyLocal && !safetyCloud && !window.confirm("Nao consegui guardar uma copia do que esta aberto agora. Continuar mesmo assim?")) return;

  const previous = state;
  restored.profile = previous.profile;
  restored.account = previous.account;
  restored.ui = previous.ui;
  mergeCarryForwardForRestore(restored, previous);
  state = restored;
  saveState({ syncRemote: false });
  clearTimeout(remoteStore.saveTimer);
  remoteStore.saveTimer = null;
  const synced = await saveRemoteStateNow();
  resetTimer();
  render();
  showToast(synced ? "Conta restaurada para essa versão. Os outros aparelhos recebem a mudança ao abrir o site." : "Versão restaurada neste navegador. O envio para a nuvem será tentado de novo.");
  loadCloudVersions();
}

async function accessProfileByNameAndPin(name, pin, options = {}) {
  if (isSupabaseConfigured()) {
    await accessSupabaseProfile(name, pin, options);
    return;
  }

  accessLocalProfileByNameAndPin(name, pin, options);
}

function getSupabaseAuthMessage(error) {
  const directMessage = error?.message || error?.error_description || error?.msg || error?.details || error?.hint;
  if (directMessage) return String(directMessage).trim();
  if (typeof error === "string") return error.trim();
  try {
    const serialized = JSON.stringify(error);
    return serialized && serialized !== "{}" ? serialized : "";
  } catch {
    return "";
  }
}

function isSupabaseEmailUnconfirmedError(error) {
  const message = getSupabaseAuthMessage(error).toLowerCase();
  return message.includes("email not confirmed") || message.includes("not confirmed");
}

function isSupabaseInvalidCredentialsError(error) {
  const message = getSupabaseAuthMessage(error).toLowerCase();
  return message.includes("invalid login credentials") || message.includes("invalid credentials");
}

function getFriendlySupabaseAuthError(error, operation = "acesso") {
  const message = getSupabaseAuthMessage(error).toLowerCase();
  if (!message) {
    return operation === "cadastro"
      ? "O Supabase recusou o cadastro sem detalhe. Confira Authentication > Logs no Supabase e os logs SMTP da Brevo."
      : "O Supabase recusou o acesso sem detalhe. Confira a configuracao do projeto e tente novamente.";
  }
  if (isSupabaseEmailUnconfirmedError(error)) {
    return "Conta criada, mas o e-mail ainda nao foi confirmado. Confira sua caixa de entrada e spam.";
  }
  if (message.includes("error sending confirmation") || message.includes("confirmation email")) {
    return "O cadastro chegou ao Supabase, mas o e-mail de confirmacao nao foi enviado. Confira o SMTP no Supabase e os logs da Brevo.";
  }
  if (message.includes("unauthorized ip") || message.includes("5.7.1") || (message.includes("smtp") && message.includes("unauthorized"))) {
    return "A Brevo bloqueou o envio por IP nao autorizado. Em Brevo > Seguranca > IPs autorizados, autorize o IP detectado ou desative o bloqueio para chaves SMTP.";
  }
  if (message.includes("password should contain") || message.includes("weak password") || (message.includes("password") && message.includes("character of each"))) {
    return ONLINE_PASSWORD_HINT;
  }
  if (message.includes("rate limit")) {
    return "O Supabase limitou os envios por enquanto. Aguarde alguns minutos e tente novamente.";
  }
  if (message.includes("signups not allowed") || message.includes("signup") && message.includes("disabled")) {
    return "Cadastro por e-mail esta desativado no Supabase. Ative Authentication > Sign In / Providers > Email.";
  }
  if (message.includes("invalid api key") || message.includes("jwt")) {
    return "A chave publica do Supabase parece incorreta. Confira o arquivo supabase-config.js no GitHub.";
  }
  if (message.includes("already registered") || message.includes("user already registered")) {
    return "Este e-mail ja tem conta. Use a senha correta ou clique em Esqueci a senha.";
  }
  if (isSupabaseInvalidCredentialsError(error)) {
    return "E-mail ou senha incorretos. Se a conta for nova, confirme o e-mail antes de entrar.";
  }
  if (message.includes("fetch") || message.includes("failed to fetch") || message.includes("network")) {
    return "Nao foi possivel conectar ao Supabase. Confira se supabase-config.js foi publicado atualizado, limpe o cache e teste sem bloqueador de anuncios/VPN.";
  }
  return `Erro do Supabase: ${getSupabaseAuthMessage(error)}`;
}

async function resendSignupConfirmation(client, email) {
  const { error } = await client.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: getAuthRedirectUrl() },
  });
  if (error) throw error;
}

async function accessSupabaseProfile(email, password, options = {}) {
  const client = getSupabaseClient();
  if (!client) {
    showToast("Supabase configurado, mas o SDK nao carregou. Confira a conexao e o script do site.");
    return;
  }

  const emailAddress = cleanEmail(email);
  const cleanPassword = String(password || "").trim();
  if (!isValidEmail(emailAddress)) {
    showToast("Informe um e-mail valido para a conta online.");
    return;
  }
  if (!cleanPassword) {
    showToast("Digite a senha da conta online.");
    return;
  }
  const createAccount = Boolean(options.create);
  if (createAccount && !isStrongOnlinePassword(cleanPassword)) {
    showToast(ONLINE_PASSWORD_HINT);
    return;
  }

  $("#profileAccessBtn").disabled = true;
  $("#profileSignupBtn").disabled = true;
  $("#profileStatus").textContent = createAccount ? "Criando conta no Supabase..." : "Entrando no Supabase...";
  let finalStatus = "";
  try {
    if (!createAccount) {
      const login = await client.auth.signInWithPassword({ email: emailAddress, password: cleanPassword });
      if (!login.error && login.data?.user) {
        await loadSupabaseProfile(login.data.user);
        return;
      }
      if (login.error && isSupabaseEmailUnconfirmedError(login.error)) {
        try {
          await resendSignupConfirmation(client, emailAddress);
          finalStatus = "Conta aguardando confirmacao. Reenviamos o e-mail; confira entrada e spam.";
          showToast(finalStatus);
        } catch (resendError) {
          console.warn("Falha ao reenviar confirmacao Supabase:", resendError);
          finalStatus = "Conta aguardando confirmacao. Confira o e-mail ou os logs SMTP da Brevo.";
          showToast(finalStatus);
        }
        return;
      }
      if (login.error) throw login.error;
      return;
    }

    const displayName = emailAddress.split("@")[0];
    const signup = await client.auth.signUp({
      email: emailAddress,
      password: cleanPassword,
      options: {
        emailRedirectTo: getAuthRedirectUrl(),
        data: { display_name: displayName },
      },
    });
    if (signup.error) {
      finalStatus = getFriendlySupabaseAuthError(signup.error, "cadastro");
      showToast(finalStatus);
      return;
    }
    if (signup.data?.session?.user) {
      await loadSupabaseProfile(signup.data.session.user, { isNew: true });
      return;
    }

    finalStatus = "Conta criada. Abra o e-mail de confirmacao antes de entrar.";
    showToast(finalStatus);
  } catch (error) {
    console.warn("Falha no login Supabase:", error);
    finalStatus = getFriendlySupabaseAuthError(error, createAccount ? "cadastro" : "acesso");
    showToast(finalStatus);
  } finally {
    $("#profileAccessBtn").disabled = false;
    $("#profileSignupBtn").disabled = isProfileAuthenticated();
    renderProfilePanel();
    if (finalStatus) $("#profileStatus").textContent = finalStatus;
  }
}

function accessLocalProfileByNameAndPin(name, pin, options = {}) {
  const cleanName = String(name || "").trim().replace(/\s+/g, " ");
  const cleanPin = String(pin || "").trim();
  const createProfile = Boolean(options.create);
  if (!cleanName) {
    showToast("Informe o nome do perfil.");
    return;
  }
  if (cleanPin.length < 4) {
    showToast("Use um PIN com pelo menos 4 números ou caracteres.");
    return;
  }

  const root = getProfilesRoot();
  const record = findProfileRecordByName(root, cleanName);
  const pinHash = profilePinHash(cleanName, cleanPin);

  if (record) {
    if (!record.pinHash) {
      if (!createProfile) {
        showToast("Perfil encontrado sem PIN. Use Criar perfil para redefinir o acesso local.");
        return;
      }
      state = createEmptyState({ name: cleanName, pinHash });
      saveState();
      resetTimer();
      render();
      showToast("Perfil novo cadastrado zerado.");
      return;
    }

    if (record.pinHash !== pinHash) {
      showToast("Nome ou PIN inválido.");
      return;
    }

    const savedProfile = readJSON(profileStorageKey(record.id));
    state = savedProfile
      ? normalizeState(savedProfile, record.id)
      : createEmptyState({ id: record.id, name: record.name || cleanName, pinHash: record.pinHash });
    state.profile.name = record.name || cleanName;
    state.profile.pinHash = record.pinHash;
    saveState();
    resetTimer();
    render();
    showToast("Perfil carregado.");
    return;
  }

  if (!createProfile) {
    showToast("Perfil não encontrado. Clique em Criar perfil para começar zerado.");
    return;
  }
  state = createEmptyState({ name: cleanName, pinHash });
  saveState();
  resetTimer();
  render();
  showToast("Perfil novo cadastrado zerado.");
}

async function logoutProfile() {
  if (isRemoteSessionActive()) {
    clearTimeout(remoteStore.saveTimer);
    remoteStore.saveTimer = null;
    remoteStore.pendingSave = false;
    try {
      await saveRemoteStateNow();
      const client = getSupabaseClient();
      if (client) await client.auth.signOut();
    } catch (error) {
      console.warn("Falha ao sair do Supabase:", error);
    }
    remoteStore.user = null;
    remoteStore.baseUpdatedAt = "";
  }
  sessionStorage.removeItem(ACTIVE_SESSION_PROFILE_KEY);
  pauseTimer();
  state = createEmptyState();
  resetTimer();
  render();
  showToast("Perfil fechado nesta sessão.");
}

function renderSelectors() {
  populateSubjectSelect($("#topicSubject"));
  populateSubjectSelect($("#questionSubject"));
  populateSubjectSelect($("#timerSubject"));
  populateSubjectSelect($("#studySubject"));
  populateSubjectSelect($("#flashcardSubject"));
  populateSubjectSelect($("#caseSubject"), { includeEmpty: true, emptyLabel: "Sem matéria" });
  populateSubjectSelect($("#legalMaterialSubject"), { includeEmpty: true, emptyLabel: "Sem matéria" });
  populateSubjectSelect($("#competitionSubjectSelect"));
  populateCompetitionSelect($("#timerCompetition"));
  populateCompetitionSelect($("#studyCompetition"));
  populateCompetitionSelect($("#competitionSelect"), { includeEmpty: false });
  populateCompetitionSelect($("#reportCompetitionFilter"), { includeEmpty: true, emptyLabel: "Todos os concursos" });

  populateTopicSelect($("#questionTopic"), { subjectId: $("#questionSubject")?.value || "" });
  populateTopicSelect($("#timerTopic"), { includeEmpty: true, subjectId: $("#timerSubject")?.value || "", emptyLabel: "Sem assunto específico" });
  populateTopicSelect($("#studyTopic"), { includeEmpty: true, subjectId: $("#studySubject")?.value || "", emptyLabel: "Sem assunto específico" });
  populateTopicSelect($("#flashcardTopic"), { includeEmpty: true, subjectId: $("#flashcardSubject")?.value || "", emptyLabel: "Sem assunto específico" });
  populateTopicSelect($("#caseTopic"), { includeEmpty: true, subjectId: $("#caseSubject")?.value || "", emptyLabel: "Sem assunto específico" });
  populateTopicSelect($("#legalMaterialTopic"), { includeEmpty: true, subjectId: $("#legalMaterialSubject")?.value || "", emptyLabel: "Sem assunto específico" });
  if ($("#caseCourtSelect") && !state.ui.activeCaseEditId) {
    $("#caseCourtSelect").value = normalizeCaseCourtValue(state.ui.caseFormCourt || state.ui.caseCourt);
    updateCaseCourtFormLabel();
  }
  populateFlashcardReviewSelectors();
  populateCaseFilterSelectors();

  const subjectsDisabled = state.subjects.length === 0;
  const topicsDisabled = state.topics.length === 0;
  $("#questionSubject").disabled = subjectsDisabled;
  $("#questionTopic").disabled = topicsDisabled || !state.topics.some((topic) => topic.subjectId === $("#questionSubject")?.value);
  ["#timerSubject", "#studySubject", "#flashcardSubject"].forEach((selector) => {
    $(selector).disabled = subjectsDisabled;
  });
  ["#timerTopic", "#studyTopic", "#flashcardTopic", "#caseTopic", "#legalMaterialTopic"].forEach((selector) => {
    $(selector).disabled = topicsDisabled;
  });
  $("#caseSubject").disabled = subjectsDisabled;
  $("#legalMaterialSubject").disabled = subjectsDisabled;
  $("#topicSubject").disabled = state.subjects.length === 0;
  if ($("#competitionSubjectSelect")) $("#competitionSubjectSelect").disabled = subjectsDisabled;
  if ($("#competitionSelect")) $("#competitionSelect").disabled = state.competitions.length === 0;
  ["#timerCompetition", "#studyCompetition"].forEach((selector) => {
    if ($(selector)) $(selector).disabled = state.competitions.length === 0;
  });
  if ($("#reportCompetitionFilter")) $("#reportCompetitionFilter").disabled = state.competitions.length === 0;
}

function syncScopedTopicSelect(subjectSelector, topicSelector, options = {}) {
  const subjectId = $(subjectSelector)?.value || "";
  const topicSelect = $(topicSelector);
  populateTopicSelect(topicSelect, {
    includeEmpty: options.includeEmpty !== false,
    subjectId,
    emptyLabel: options.emptyLabel || "Sem assunto específico",
  });
  if (options.includeEmpty === false && topicSelect) {
    topicSelect.disabled = !state.topics.some((topic) => topic.subjectId === subjectId);
  }
}

function renderDashboard() {
  const todayMinutes = state.studyLogs.filter(getRangePredicate("day")).reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const weekMinutes = state.studyLogs.filter(getRangePredicate("week")).reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const monthMinutes = state.studyLogs.filter(getRangePredicate("month")).reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const correct = state.questionLogs.reduce((sum, log) => sum + Number(log.correct || 0), 0);
  const wrong = state.questionLogs.reduce((sum, log) => sum + Number(log.wrong || 0), 0);
  const totalQuestions = correct + wrong;
  const accuracy = totalQuestions ? (correct / totalQuestions) * 100 : 0;
  const guessedTotal = state.questionLogs.reduce((sum, log) => sum + Math.min(Number(log.correct || 0), Number(log.guessed || 0)), 0);
  const solidAccuracy = totalQuestions ? ((correct - guessedTotal) / totalQuestions) * 100 : 0;
  const rankedWithQuestions = getRankedTopics().filter((item) => item.total > 0);
  const weak = rankedWithQuestions[rankedWithQuestions.length - 1];

  $("#sideTodayHours").textContent = formatMinutes(todayMinutes);
  $("#sideTodayMeta").textContent = `${formatMinutes(weekMinutes)} acumulados na semana.`;

  $("#statGrid").innerHTML = [
    statCard("Hoje", formatMinutes(todayMinutes), "tempo registrado"),
    statCard("Semana", formatMinutes(weekMinutes), `${formatMinutes(monthMinutes)} no mês`),
    statCard("Questões", String(totalQuestions), `${correct} acertos e ${wrong} erros`),
    statCard("Precisão", percent(accuracy), guessedTotal ? `${percent(solidAccuracy)} sem os chutes` : weak ? `Reforçar ${weak.name}` : "sem ponto fraco ainda"),
  ].join("");

  renderWeekChart();
  renderStrengthList();
}

function renderDailyReview() {
  const list = $("#dailyReviewList");
  if (!list) return;
  const todayMinutes = state.studyLogs.filter(getRangePredicate("day")).reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const dueFlashcards = state.flashcards.filter((card) => flashcardIsDue(card));
  const ranked = getRankedTopics().filter((topic) => topic.total > 0);
  const weakTopic = [...ranked].sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong || b.total - a.total)[0];
  const schedule = buildEditalSchedule(state.edital);
  const currentWeek = schedule[0];
  const nextTasks = currentWeek?.tasks?.slice(0, 3) || [];
  const weekLogs = state.studyLogs.filter(getRangePredicate("week"));
  const today = parseISODate(todayISO());
  const nearestCompetition = state.competitions
    .filter((competition) => competition.date && parseISODate(competition.date) >= today)
    .sort((a, b) => a.date.localeCompare(b.date))[0] || state.competitions[0];
  const competitionSubjectIds = nearestCompetition ? getCompetitionSubjectIds(nearestCompetition) : [];
  const competitionFocusSubject = competitionSubjectIds
    .map((subjectId) => {
      const subject = getSubject(subjectId);
      const minutes = weekLogs.filter((log) => getEntrySubjectId(log) === subjectId).reduce((sum, log) => sum + Number(log.minutes || 0), 0);
      return subject ? { subject, minutes } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.minutes - b.minutes || a.subject.name.localeCompare(b.subject.name))[0];
  const staleSubject = state.subjects
    .map((subject) => {
      const logs = state.studyLogs.filter((log) => getEntrySubjectId(log) === subject.id && log.date);
      const lastDate = logs.map((log) => log.date).sort().at(-1) || "";
      const days = lastDate ? daysBetween(lastDate, todayISO()) : 9999;
      return { subject, lastDate, days };
    })
    .sort((a, b) => b.days - a.days || a.subject.name.localeCompare(b.subject.name))[0];

  const baseCards = [
    weakTopic && {
      label: weakTopic.accuracy < 60 ? "Prioridade alta" : "Reforco",
      title: `Revisar ${weakTopic.name}`,
      meta: `${percent(weakTopic.accuracy)} de precisao em ${weakTopic.subjectName}`,
      view: "questoes",
    },
    dueFlashcards.length && {
      label: "Flashcards",
      title: `${dueFlashcards.length} cartoes vencidos`,
      meta: dueFlashcards[0] ? getEntryScopeLabel(dueFlashcards[0]) : "Fila de revisao pronta",
      view: "flashcards",
    },
    nearestCompetition && competitionFocusSubject && {
      label: "Concurso",
      title: nearestCompetition.name,
      meta: `Priorize ${competitionFocusSubject.subject.name}: ${formatMinutes(competitionFocusSubject.minutes)} na semana`,
      view: "pomodoro",
    },
    nextTasks.length && {
      label: "Edital",
      title: nextTasks[0].text,
      meta: `${nextTasks.length} tarefas sugeridas nesta semana`,
      view: "edital",
    },
    staleSubject && {
      label: "Retomar",
      title: staleSubject.subject.name,
      meta: staleSubject.lastDate ? `Sem registro ha ${staleSubject.days} dias` : "Ainda sem estudo registrado",
      view: "pomodoro",
    },
    {
      label: "Hoje",
      title: `${formatMinutes(todayMinutes)} registrados`,
      meta: todayMinutes ? "Continue preservando o ritmo" : "Ainda sem tempo registrado hoje",
      view: "controle",
    },
  ].filter(Boolean);
  const cycleCards = typeof getCycleDailyCards === "function" ? getCycleDailyCards() : [];
  const cards = [...cycleCards, ...baseCards].slice(0, 6);

  list.innerHTML = cards
    .map(
      (card) => `
        <button class="daily-review-card" data-view="${card.view}" type="button">
          <span class="eyebrow">${escapeHTML(card.label)}</span>
          <strong>${escapeHTML(card.title)}</strong>
          <small>${escapeHTML(card.meta)}</small>
        </button>
      `
    )
    .join("");
}

function statCard(label, value, caption) {
  return `
    <article class="stat-card">
      <span>${escapeHTML(label)}</span>
      <strong>${escapeHTML(value)}</strong>
      <small>${escapeHTML(caption)}</small>
    </article>
  `;
}

function renderControl() {
  const range = state.ui.controlRange || "week";
  $$(".segment[data-control-range]").forEach((button) => button.classList.toggle("active", button.dataset.controlRange === range));
  $$("[data-period-field]").forEach((field) => field.classList.toggle("active", field.dataset.periodField === range));

  const meta = getControlPeriodMeta(range);
  const studyLogs = state.studyLogs.filter((log) => isDateBetween(log.date, meta.start, meta.end));
  const questionLogs = state.questionLogs.filter((log) => isDateBetween(log.date, meta.start, meta.end));
  const minutes = studyLogs.reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const correct = questionLogs.reduce((sum, log) => sum + Number(log.correct || 0), 0);
  const wrong = questionLogs.reduce((sum, log) => sum + Number(log.wrong || 0), 0);
  const total = correct + wrong;
  const activeDays = new Set(studyLogs.map((log) => log.date)).size;
  const average = activeDays ? Math.round(minutes / activeDays) : 0;
  const weakTopic = getWeakTopicForLogs(questionLogs);

  $("#controlStats").innerHTML = [
    statCard("Período", meta.label, meta.caption),
    statCard("Tempo", formatMinutes(minutes), `${activeDays} dias com estudo`),
    statCard("Média", formatMinutes(average), "por dia ativo"),
    statCard("Questões", String(total), weakTopic ? `Reforçar ${weakTopic.name}` : `${correct} acertos e ${wrong} erros`),
  ].join("");

  $("#controlTimelineTitle").textContent = meta.timelineTitle;
  renderControlTimeline(meta, studyLogs, questionLogs);
  renderControlGoals(range, studyLogs);
  renderControlHistory(studyLogs, questionLogs);
}

function getControlPeriodMeta(range) {
  const today = parseISODate(todayISO());

  if (range === "day") {
    const selected = parseISODate(state.ui.controlDayDate || todayISO());
    return {
      start: selected,
      end: selected,
      label: formatDate(toISODate(selected)),
      caption: "dia selecionado",
      timelineTitle: "Resumo do dia",
      unit: "day",
    };
  }

  if (range === "month") {
    const [year, month] = String(state.ui.controlMonth || todayISO().slice(0, 7)).split("-").map(Number);
    const monthStart = new Date(year || today.getFullYear(), (month || today.getMonth() + 1) - 1, 1);
    const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0);
    return {
      start: monthStart,
      end: monthEnd,
      label: monthStart.toLocaleDateString("pt-BR", { month: "long" }),
      caption: String(monthStart.getFullYear()),
      timelineTitle: "Dias do mês selecionado",
      unit: "day",
    };
  }

  if (range === "year") {
    const selectedYear = Number(state.ui.controlYear) || today.getFullYear();
    const yearStart = new Date(selectedYear, 0, 1);
    const yearEnd = new Date(selectedYear, 11, 31);
    return {
      start: yearStart,
      end: yearEnd,
      label: String(selectedYear),
      caption: "ano selecionado",
      timelineTitle: "Meses do ano selecionado",
      unit: "month",
    };
  }

  const weekReference = parseISODate(state.ui.controlWeekDate || todayISO());
  const startOfWeek = addDays(weekReference, -((weekReference.getDay() + 6) % 7));
  return {
    start: startOfWeek,
    end: addDays(startOfWeek, 6),
    label: "Semana",
    caption: `${formatShortDate(toISODate(startOfWeek))} a ${formatShortDate(toISODate(addDays(startOfWeek, 6)))}`,
    timelineTitle: "Dias da semana",
    unit: "day",
  };
}

function isDateBetween(value, start, end) {
  const date = parseISODate(value);
  return date >= start && date <= end;
}

function getWeakTopicForLogs(questionLogs) {
  const byTopic = new Map();
  questionLogs.forEach((log) => {
    const current = byTopic.get(log.topicId) || { correct: 0, wrong: 0 };
    current.correct += Number(log.correct || 0);
    current.wrong += Number(log.wrong || 0);
    byTopic.set(log.topicId, current);
  });

  return Array.from(byTopic.entries())
    .map(([topicId, stats]) => {
      const total = stats.correct + stats.wrong;
      const topic = getTopic(topicId);
      return {
        id: topicId,
        name: topic?.name || "Assunto removido",
        total,
        accuracy: total ? (stats.correct / total) * 100 : 0,
      };
    })
    .filter((item) => item.total > 0)
    .sort((a, b) => a.accuracy - b.accuracy)[0];
}

function renderControlTimeline(meta, studyLogs, questionLogs) {
  const rows = getControlTimelineRows(meta, studyLogs, questionLogs);
  const maxMinutes = Math.max(1, ...rows.map((row) => row.minutes));
  $("#controlTimeline").innerHTML = rows.length
    ? rows
        .map(
          (row) => `
        <article class="control-row">
          <div class="control-row-top">
            <strong>${escapeHTML(row.label)}</strong>
            <span class="tag">${formatMinutes(row.minutes)}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="--progress:${clamp((row.minutes / maxMinutes) * 100, 0, 100)}%; --fill:#0f766e"></div>
          </div>
          <div class="control-metrics">
            <span>${row.sessions} sessões</span>
            <span>${row.questions} questões</span>
            <span>${percent(row.accuracy)} precisão</span>
          </div>
        </article>
      `
        )
        .join("")
    : `<div class="empty-state">Nenhuma atividade no período.</div>`;
}

function getControlTimelineRows(meta, studyLogs, questionLogs) {
  if (meta.unit === "month") {
    return Array.from({ length: 12 }, (_, index) => {
      const label = new Date(meta.start.getFullYear(), index, 1).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
      const studies = studyLogs.filter((log) => parseISODate(log.date).getMonth() === index);
      const questions = questionLogs.filter((log) => parseISODate(log.date).getMonth() === index);
      return buildControlTimelineRow(label, studies, questions);
    });
  }

  const totalDays = Math.round((meta.end - meta.start) / 86400000) + 1;
  return Array.from({ length: totalDays }, (_, index) => {
    const date = addDays(meta.start, index);
    const iso = toISODate(date);
    const label = meta.start.getTime() === meta.end.getTime() ? "Hoje" : formatShortDate(iso);
    const studies = studyLogs.filter((log) => log.date === iso);
    const questions = questionLogs.filter((log) => log.date === iso);
    return buildControlTimelineRow(label, studies, questions);
  });
}

function buildControlTimelineRow(label, studies, questions) {
  const minutes = studies.reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const correct = questions.reduce((sum, log) => sum + Number(log.correct || 0), 0);
  const wrong = questions.reduce((sum, log) => sum + Number(log.wrong || 0), 0);
  const total = correct + wrong;
  return {
    label,
    minutes,
    sessions: studies.length,
    questions: total,
    accuracy: total ? (correct / total) * 100 : 0,
  };
}

function renderControlGoals(range, studyLogs) {
  const multiplier = { day: 1 / 7, week: 1, month: 4, year: 52 }[range] || 1;
  const rows = state.subjects.map((subject) => {
    const minutes = studyLogs
      .filter((log) => getEntrySubjectId(log) === subject.id)
      .reduce((sum, log) => sum + Number(log.minutes || 0), 0);
    const goalMinutes = Math.max(1, Math.round(Number(subject.goalHours || 0) * 60 * multiplier));
    return { subject, minutes, goalMinutes, progress: clamp((minutes / goalMinutes) * 100, 0, 100) };
  });

  $("#controlGoals").innerHTML = rows.length
    ? rows
        .map(
          (row) => `
        <article class="control-row">
          <div class="control-row-top">
            <strong>${escapeHTML(row.subject.name)}</strong>
            <span class="tag">${formatMinutes(row.minutes)} / ${formatMinutes(row.goalMinutes)}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="--progress:${row.progress}%; --fill:${row.subject.color}"></div>
          </div>
          <div class="control-metrics">
            <span>${percent(row.progress)} da meta</span>
          </div>
        </article>
      `
        )
        .join("")
    : `<div class="empty-state">Cadastre matérias para acompanhar metas.</div>`;
}

function renderGoals() {
  const today = parseISODate(todayISO());
  $("#goalList").innerHTML = state.goals.length
    ? [...state.goals]
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .map((goal) => {
          const target = parseISODate(goal.date);
          const days = Math.ceil((target - today) / 86400000);
          const label = days > 0 ? `${days} dias` : days === 0 ? "Hoje" : `${Math.abs(days)} dias atrás`;
          const status = days > 0 ? "faltam" : days === 0 ? "é hoje" : "passou";
          return `
            <article class="goal-card">
              <div class="goal-card-top">
                <div>
                  <span class="tag">${escapeHTML(goal.category || "Objetivo")}</span>
                  <strong>${escapeHTML(goal.title)}</strong>
                </div>
                <span class="tag">${formatDate(goal.date)}</span>
              </div>
              <div class="goal-days">${escapeHTML(label)}</div>
              <div class="control-metrics">
                <span>${escapeHTML(status)}</span>
              </div>
              <div class="inline-actions">
                <button class="mini-button bad" data-action="deleteGoal" data-id="${goal.id}" type="button">Excluir</button>
              </div>
            </article>
          `;
        })
        .join("")
    : `<div class="empty-state">Cadastre a data da prova ou outro objetivo para ver a contagem regressiva.</div>`;
}

function renderControlHistory(studyLogs, questionLogs) {
  const items = [
    ...studyLogs.map((log) => ({
      date: log.date,
      type: "Tempo",
      subjectId: log.subjectId || "",
      topicId: log.topicId,
      result: `${formatMinutes(log.minutes)} (${log.source || "Manual"})`,
    })),
    ...questionLogs.map((log) => ({
      date: log.date,
      type: "Questões",
      subjectId: log.subjectId || "",
      topicId: log.topicId,
      result: `${Number(log.correct || 0)} acertos, ${Number(log.wrong || 0)} erros`,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date) || a.type.localeCompare(b.type));

  $("#controlHistory").innerHTML = items.length
    ? items
        .map(
          (item) => `
        <tr>
          <td>${formatDate(item.date)}</td>
          <td>${escapeHTML(item.type)}</td>
          <td>${escapeHTML(getEntryScopeLabel(item))}</td>
          <td>${escapeHTML(item.result)}</td>
        </tr>
      `
        )
        .join("")
    : `<tr><td colspan="4">Nenhuma atividade registrada neste período.</td></tr>`;
}

function normalizeExternalKey(value) {
  return normalizeSearchText(value).replace(/\s+/g, " ").trim();
}

function findOrCreateSubjectByName(name) {
  const cleanName = String(name || "").trim() || "Importado";
  const key = normalizeExternalKey(cleanName);
  let subject = state.subjects.find((item) => normalizeExternalKey(item.name) === key);
  if (!subject) {
    subject = { id: uid(), name: cleanName, color: "#0f766e", goalHours: 0 };
    state.subjects.push(subject);
  }
  return subject;
}

function findOrCreateTopicByName(subjectId, name) {
  const cleanName = String(name || "").trim();
  if (!cleanName) return "";
  const key = normalizeExternalKey(cleanName);
  let topic = state.topics.find((item) => item.subjectId === subjectId && normalizeExternalKey(item.name) === key);
  if (!topic) {
    topic = { id: uid(), subjectId, name: cleanName, priority: "MÃ©dia" };
    state.topics.push(topic);
  }
  return topic.id;
}

function parseExternalDate(value) {
  const text = String(value || "").trim();
  if (!text) return todayISO();
  const iso = text.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) return `${iso[1]}-${String(iso[2]).padStart(2, "0")}-${String(iso[3]).padStart(2, "0")}`;
  const br = text.match(/\b(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?\b/);
  if (br) {
    const year = br[3] ? Number(br[3].length === 2 ? `20${br[3]}` : br[3]) : new Date().getFullYear();
    const month = String(clamp(Number(br[2]) || 1, 1, 12)).padStart(2, "0");
    const day = String(clamp(Number(br[1]) || 1, 1, 31)).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  return todayISO();
}

function parseExternalMinutes(value) {
  const text = String(value || "").toLowerCase().replace(",", ".");
  if (!text) return 0;
  const clock = text.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\b/);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const hours = text.match(/(\d+(?:\.\d+)?)\s*(?:h|hora|horas)\b/);
  const minutes = text.match(/(\d+)\s*(?:m|min|mins|minuto|minutos)\b/);
  const total = (hours ? Math.round(Number(hours[1]) * 60) : 0) + (minutes ? Number(minutes[1]) : 0);
  if (total > 0) return total;
  if (/\d{1,2}[\/.-]\d{1,2}/.test(text)) return 0;
  const onlyNumber = text.trim().match(/^(\d{1,4})$/);
  return onlyNumber ? Number(onlyNumber[1]) : 0;
}

function getExternalField(row, names) {
  const entries = Object.entries(row || {});
  for (const [key, value] of entries) {
    const normalized = normalizeExternalKey(key);
    if (names.some((name) => normalized === normalizeExternalKey(name))) return value;
  }
  return "";
}

function guessExternalStudyRow(row) {
  const rawText = String(row.rawText || row.text || row.linha || Object.values(row || {}).join(" | ")).trim();
  const subject = getExternalField(row, ["subject", "subjectName", "materia", "matÃ©ria", "disciplina"]) || row.subject || "";
  const topic = getExternalField(row, ["topic", "topicName", "assunto", "conteudo", "conteÃºdo", "atividade"]) || row.topic || "";
  const date = getExternalField(row, ["date", "data", "dia", "startedAt", "inicio", "inÃ­cio"]) || rawText;
  const duration = getExternalField(row, ["minutes", "minutos", "duration", "duracao", "duraÃ§Ã£o", "tempo", "time"]) || rawText;
  const note = getExternalField(row, ["note", "nota", "observacao", "observaÃ§Ã£o"]) || rawText;
  const fallbackParts = rawText
    .split(/\n|\|| - | - | -- /)
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !parseExternalMinutes(part) && !/\d{1,2}[\/.-]\d{1,2}/.test(part));

  return {
    externalId: String(row.id || row.externalId || row.hash || rawText).slice(0, 220),
    date: parseExternalDate(date),
    minutes: parseExternalMinutes(duration),
    subjectName: String(subject || fallbackParts[0] || "Aprovado").trim(),
    topicName: String(topic || fallbackParts[1] || "").trim(),
    note: String(note || rawText || "Importado do Aprovado").trim().slice(0, 500),
    rawText,
  };
}

function parseDelimitedExternalRows(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const delimiter = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ";" : ",";
  const split = (line) => line.split(delimiter).map((part) => part.replace(/^"|"$/g, "").trim());
  const headers = split(lines[0]);
  return lines.slice(1).map((line) => {
    const values = split(line);
    return headers.reduce((row, header, index) => {
      row[header || `campo${index + 1}`] = values[index] || "";
      return row;
    }, {});
  });
}

function parseExternalStudyImport(text, fileName = "") {
  const raw = String(text || "").trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : Array.isArray(parsed.rawRows) ? parsed.rawRows.map((rawText) => ({ rawText })) : [];
    return items.map(guessExternalStudyRow).filter((item) => item.minutes > 0);
  } catch {
    const rows = /\.csv$/i.test(fileName) || raw.includes(";") || raw.includes(",") ? parseDelimitedExternalRows(raw) : raw.split(/\r?\n/).map((rawText) => ({ rawText }));
    return rows.map(guessExternalStudyRow).filter((item) => item.minutes > 0);
  }
}

function externalImportDuplicateKey(item, subjectId, topicId) {
  return [item.externalId || "", item.date, item.minutes, subjectId, topicId, normalizeExternalKey(item.note)].join("::");
}

function importExternalStudyRows(rows, source = "Aprovado") {
  const existingKeys = new Set(
    state.studyLogs.map((log) =>
      [log.externalId || "", log.date, Number(log.minutes || 0), log.subjectId || "", log.topicId || "", normalizeExternalKey(log.note || "")].join("::")
    )
  );
  const imported = [];
  let skipped = 0;

  rows.forEach((item) => {
    const subject = findOrCreateSubjectByName(item.subjectName);
    const topicId = findOrCreateTopicByName(subject.id, item.topicName);
    const key = externalImportDuplicateKey(item, subject.id, topicId);
    if (existingKeys.has(key)) {
      skipped += 1;
      return;
    }
    existingKeys.add(key);
    const log = {
      id: uid(),
      subjectId: subject.id,
      topicId,
      minutes: Math.round(item.minutes),
      date: item.date,
      source,
      note: item.note || `Importado de ${source}`,
      externalId: item.externalId,
      createdAt: new Date().toISOString(),
    };
    state.studyLogs.push(log);
    imported.push({ ...log, subjectName: subject.name, topicName: getTopic(topicId)?.name || "" });
  });

  return { imported, skipped };
}

function renderExternalImportPreview(result) {
  const preview = $("#externalImportPreview");
  if (!preview) return;
  if (!result) {
    preview.textContent = "Nenhum arquivo importado ainda.";
    return;
  }
  preview.innerHTML = `
    <strong>${result.imported.length} registros importados</strong>
    <span>${result.skipped ? ` - ${result.skipped} duplicados ignorados` : ""}</span>
    <ul>
      ${result.imported
        .slice(0, 8)
        .map((item) => `<li>${formatDate(item.date)} - ${escapeHTML(item.subjectName)}${item.topicName ? `: ${escapeHTML(item.topicName)}` : ""} - ${formatMinutes(item.minutes)}</li>`)
        .join("")}
    </ul>
  `;
}

function importExternalStudyFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const rows = parseExternalStudyImport(String(reader.result || ""), file.name);
      if (!rows.length) {
        renderExternalImportPreview({ imported: [], skipped: 0 });
        showToast("Nenhum periodo de estudo foi identificado no arquivo.");
        return;
      }
      const result = importExternalStudyRows(rows, /aprovado/i.test(file.name) ? "Aprovado" : "Importado");
      saveState();
      render();
      renderExternalImportPreview(result);
      showToast(`${result.imported.length} registros importados.`);
    } catch (error) {
      console.warn("Falha ao importar estudos externos:", error);
      showToast("Nao foi possivel importar este arquivo.");
    }
  };
  reader.readAsText(file);
  event.target.value = "";
}

function renderWeekChart() {
  const today = parseISODate(todayISO());
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, index - 6);
    const iso = toISODate(date);
    const minutes = state.studyLogs.filter((log) => log.date === iso).reduce((sum, log) => sum + Number(log.minutes || 0), 0);
    return { iso, minutes, label: formatShortDate(iso) };
  });
  const max = Math.max(1, ...days.map((day) => day.minutes));

  $("#weekChart").innerHTML = days
    .map((day) => {
      const height = clamp((day.minutes / max) * 100, day.minutes ? 12 : 2, 100);
      return `
        <div class="bar-item">
          <div class="bar" style="height:${height}%; --bar-color:#0f766e"></div>
          <strong>${formatMinutes(day.minutes)}</strong>
          <span>${escapeHTML(day.label)}</span>
        </div>
      `;
    })
    .join("");
}

function getRankedTopics(questionLogs = state.questionLogs) {
  return state.topics
    .map((topic) => {
      const stats = getTopicStats(topic.id, questionLogs);
      const subject = getSubject(topic.subjectId);
      return {
        ...topic,
        subjectName: subject?.name || "Sem matéria",
        color: subject?.color || "#0f766e",
        ...stats,
      };
    })
    .sort((a, b) => {
      if (b.total !== a.total) return b.accuracy - a.accuracy;
      return b.total - a.total;
    });
}

function renderStrengthList() {
  const ranked = getRankedTopics().filter((topic) => topic.total > 0);
  const best = ranked[0];
  const weak = [...ranked].sort((a, b) => a.accuracy - b.accuracy)[0];
  const priority = [...ranked].sort((a, b) => {
    const priorityWeight = { Alta: 3, Média: 2, Baixa: 1 };
    return (priorityWeight[b.priority] || 0) - (priorityWeight[a.priority] || 0) || a.accuracy - b.accuracy;
  })[0];

  const insights = [
    best && { label: "Ponto forte", topic: best, caption: `${best.correct} acertos em ${best.total} questões` },
    weak && { label: "Ponto fraco", topic: weak, caption: `${weak.wrong} erros em ${weak.total} questões` },
    priority && { label: "Prioridade", topic: priority, caption: `Prioridade ${priority.priority.toLowerCase()} e ${percent(priority.accuracy)} de precisão` },
  ].filter(Boolean);

  $("#strengthList").innerHTML = insights.length
    ? insights
        .map(
          (item) => `
        <article class="insight-item">
          <div class="insight-top">
            <div>
              <span class="tag">${escapeHTML(item.label)}</span>
              <strong>${escapeHTML(item.topic.name)}</strong>
            </div>
            <strong>${percent(item.topic.accuracy)}</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="--progress:${clamp(item.topic.accuracy, 0, 100)}%; --fill:${item.topic.color}"></div>
          </div>
          <small>${escapeHTML(item.caption)}</small>
        </article>
      `
        )
        .join("")
    : `<div class="empty-state">Lance questões para visualizar pontos fortes e fracos.</div>`;
}

function updatePlanFormModes() {
  const subjectEditing = Boolean(state.ui.activeSubjectEditId);
  const topicEditing = Boolean(state.ui.activeTopicEditId);
  const subjectTitle = $("#subjectFormTitle");
  const subjectSubmit = $("#subjectSubmitBtn");
  const subjectCancel = $("#cancelSubjectEditBtn");
  const topicTitle = $("#topicFormTitle");
  const topicSubmit = $("#topicSubmitBtn");
  const topicCancel = $("#cancelTopicEditBtn");

  if (subjectTitle) subjectTitle.textContent = subjectEditing ? "Editar materia" : "Adicionar materia";
  if (subjectSubmit) subjectSubmit.textContent = subjectEditing ? "Salvar materia" : "Adicionar materia";
  if (subjectCancel) subjectCancel.classList.toggle("hidden", !subjectEditing);
  if (topicTitle) topicTitle.textContent = topicEditing ? "Editar assunto" : "Adicionar assunto";
  if (topicSubmit) topicSubmit.textContent = topicEditing ? "Salvar assunto" : "Adicionar assunto";
  if (topicCancel) topicCancel.classList.toggle("hidden", !topicEditing);
  updateSubjectColorPresetState();
}

function updateSubjectColorPresetState() {
  const selectedColor = ($("#subjectColor")?.value || "").toLowerCase();
  $$("[data-subject-color]").forEach((button) => {
    const isActive = String(button.dataset.subjectColor || "").toLowerCase() === selectedColor;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
}

function resetSubjectForm() {
  state.ui.activeSubjectEditId = "";
  $("#subjectForm")?.reset();
  if ($("#subjectGoal")) $("#subjectGoal").value = 3;
  if ($("#subjectColor")) $("#subjectColor").value = "#0f766e";
  updatePlanFormModes();
}

function resetTopicForm() {
  state.ui.activeTopicEditId = "";
  $("#topicForm")?.reset();
  const prioritySelect = $("#topicPriority");
  if (prioritySelect) prioritySelect.selectedIndex = Math.min(1, Math.max(0, prioritySelect.options.length - 1));
  updatePlanFormModes();
}

function fillSubjectForm(subject) {
  if (!subject) return;
  state.ui.activeSubjectEditId = subject.id;
  $("#subjectName").value = subject.name || "";
  $("#subjectGoal").value = Number(subject.goalHours || 0);
  $("#subjectColor").value = subject.color || "#0f766e";
  updatePlanFormModes();
}

function fillTopicForm(topic) {
  if (!topic) return;
  state.ui.activeTopicEditId = topic.id;
  $("#topicSubject").value = topic.subjectId || "";
  $("#topicName").value = topic.name || "";
  const prioritySelect = $("#topicPriority");
  const fallbackPriority = prioritySelect.options[1]?.value || prioritySelect.options[0]?.value || "";
  prioritySelect.value = topic.priority || fallbackPriority;
  if (prioritySelect.value !== (topic.priority || fallbackPriority)) prioritySelect.value = fallbackPriority;
  updatePlanFormModes();
}

function renderPlan() {
  if (state.ui.activeSubjectEditId && !state.subjects.some((subject) => subject.id === state.ui.activeSubjectEditId)) {
    state.ui.activeSubjectEditId = "";
  }
  if (state.ui.activeTopicEditId && !state.topics.some((topic) => topic.id === state.ui.activeTopicEditId)) {
    state.ui.activeTopicEditId = "";
  }
  updatePlanFormModes();
  $("#subjectBoard").innerHTML = state.subjects.length
    ? state.subjects.map(renderSubjectCard).join("")
    : `<div class="empty-state">Adicione uma matéria para começar sua planilha.</div>`;
}

function renderSubjectCard(subject) {
  const topics = state.topics.filter((topic) => topic.subjectId === subject.id);
  const stats = getSubjectStats(subject.id);
  const weekMinutes = state.studyLogs
    .filter(getRangePredicate("week"))
    .filter((log) => getEntrySubjectId(log) === subject.id)
    .reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const goalMinutes = Number(subject.goalHours || 0) * 60;
  const goalProgress = goalMinutes ? clamp((weekMinutes / goalMinutes) * 100, 0, 100) : 0;

  return `
    <article class="subject-card" style="--subject-color:${subject.color}">
      <div class="subject-card-header">
        <div>
          <p class="eyebrow">Matéria</p>
          <h3>${escapeHTML(subject.name)}</h3>
        </div>
        <div class="inline-actions subject-card-actions">
          <button class="mini-button" data-cycle-action="mergeSubject" data-id="${subject.id}" type="button">Mesclar</button>
          <button class="mini-button" data-action="editSubject" data-id="${subject.id}" type="button">Editar</button>
          <button class="mini-button bad" data-action="deleteSubject" data-id="${subject.id}" type="button">Excluir</button>
        </div>
      </div>
      <div>
        <div class="insight-top">
          <span>Meta semanal</span>
          <strong>${formatMinutes(weekMinutes)} / ${formatMinutes(goalMinutes)}</strong>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="--progress:${goalProgress}%; --fill:${subject.color}"></div>
        </div>
      </div>
      <div class="topic-meta">
        <span class="tag">${topics.length} assuntos</span>
        <span class="tag">${percent(stats.accuracy)} questões</span>
        <span class="tag">${formatMinutes(stats.minutes)}</span>
      </div>
      <div class="topic-list">
        ${
          topics.length
            ? topics.map((topic) => renderTopicItem(topic, subject.color)).join("")
            : `<div class="empty-state">Nenhum assunto cadastrado.</div>`
        }
      </div>
    </article>
  `;
}

function renderTopicItem(topic, color) {
  const stats = getTopicStats(topic.id);
  return `
    <div class="topic-item">
      <div class="topic-item-top">
        <strong class="topic-title">${escapeHTML(topic.name)}</strong>
        <span class="tag">${escapeHTML(topic.priority)}</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="--progress:${clamp(stats.accuracy, 0, 100)}%; --fill:${color}"></div>
      </div>
      <div class="topic-meta">
        <span>${stats.correct} acertos</span>
        <span>${stats.wrong} erros</span>
        <span>${percent(stats.accuracy)}</span>
      </div>
      <div class="inline-actions">
        <button class="mini-button good" data-action="quickQuestion" data-result="correct" data-id="${topic.id}" type="button">+ acerto</button>
        <button class="mini-button" data-action="quickQuestion" data-result="guess" data-id="${topic.id}" type="button" title="Acertei, mas no chute ou com dúvida">+ chute</button>
        <button class="mini-button bad" data-action="quickQuestion" data-result="wrong" data-id="${topic.id}" type="button">+ erro</button>
        <button class="mini-button" data-action="quickStudy" data-id="${topic.id}" type="button">+ 25 min</button>
        <button class="mini-button" data-cycle-action="mergeTopic" data-id="${topic.id}" type="button">Mesclar</button>
        <button class="mini-button" data-action="editTopic" data-id="${topic.id}" type="button">Editar</button>
        <button class="mini-button bad" data-action="deleteTopic" data-id="${topic.id}" type="button">Excluir</button>
      </div>
    </div>
  `;
}

function getCompetitionSubjectIds(competition) {
  const linkedIds = Array.isArray(competition.subjectIds) ? competition.subjectIds : [];
  const studiedIds = state.studyLogs
    .filter((log) => log.competitionId === competition.id)
    .map((log) => getEntrySubjectId(log))
    .filter(Boolean);
  return [...new Set([...linkedIds, ...studiedIds])].filter((subjectId) => getSubject(subjectId));
}

function renderCompetitions() {
  const board = $("#competitionBoard");
  if (!board) return;
  board.innerHTML = state.competitions.length
    ? state.competitions.map(renderCompetitionCard).join("")
    : `<div class="empty-state">Cadastre um concurso para acompanhar quantas horas foram estudadas em cada matéria dessa prova.</div>`;
}

function renderCompetitionCard(competition) {
  const logs = state.studyLogs.filter((log) => log.competitionId === competition.id);
  const totalMinutes = logs.reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const subjectIds = getCompetitionSubjectIds(competition);
  const rows = subjectIds
    .map((subjectId) => {
      const subject = getSubject(subjectId);
      const minutes = logs.filter((log) => getEntrySubjectId(log) === subjectId).reduce((sum, log) => sum + Number(log.minutes || 0), 0);
      return { subject, minutes, linked: competition.subjectIds.includes(subjectId) };
    })
    .sort((a, b) => b.minutes - a.minutes || a.subject.name.localeCompare(b.subject.name));
  const maxMinutes = Math.max(1, ...rows.map((row) => row.minutes));

  return `
    <article class="competition-card">
      <div class="competition-card-top">
        <div>
          <p class="eyebrow">Concurso</p>
          <h3>${escapeHTML(competition.name)}</h3>
          <small>${competition.date ? `Prova em ${formatShortDate(competition.date)}` : "Sem data de prova"}</small>
        </div>
        <div class="inline-actions subject-card-actions">
          <button class="mini-button bad" data-action="deleteCompetition" data-id="${competition.id}" type="button">Excluir</button>
        </div>
      </div>
      ${competition.notes ? `<p class="competition-note">${escapeHTML(competition.notes)}</p>` : ""}
      <div class="topic-meta">
        <span class="tag">${formatMinutes(totalMinutes)}</span>
        <span class="tag">${subjectIds.length} matérias</span>
        <span class="tag">${logs.length} sessões</span>
      </div>
      <div class="competition-subject-list">
        ${
          rows.length
            ? rows
                .map((row) => {
                  const progress = clamp((row.minutes / maxMinutes) * 100, 0, 100);
                  return `
                    <div class="competition-subject-row" style="--subject-color:${row.subject.color}">
                      <div class="competition-subject-main">
                        <span class="subject-color-dot" aria-hidden="true"></span>
                        <strong>${escapeHTML(row.subject.name)}</strong>
                        <small>${formatMinutes(row.minutes)} estudados</small>
                      </div>
                      <div class="progress-track">
                        <div class="progress-fill" style="--progress:${progress}%; --fill:${row.subject.color}"></div>
                      </div>
                      <div class="inline-actions">
                        <span class="tag">${row.linked ? "Vinculada" : "Registrada"}</span>
                        ${
                          row.linked
                            ? `<button class="mini-button" data-action="unlinkCompetitionSubject" data-id="${competition.id}" data-subject-id="${row.subject.id}" type="button">Remover vínculo</button>`
                            : ""
                        }
                      </div>
                    </div>
                  `;
                })
                .join("")
            : `<div class="empty-state">Vincule matérias ou registre um estudo selecionando este concurso.</div>`
        }
      </div>
    </article>
  `;
}

function cleanEditalLine(line) {
  return String(line || "")
    .replace(/\u00a0/g, " ")
    .replace(/^[\s\-–—•●▪*]+/, "")
    .replace(/^\d+(\.\d+)*[\s.)-]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function looksLikeRawPdfText(value) {
  const text = String(value || "").slice(0, 6000);
  if (/^\s*%PDF-\d/i.test(text)) return true;
  const pdfTokens = [
    /\/Type\s*\/(Catalog|Pages|Page|Font|XObject)/i,
    /\/Filter\s*\/FlateDecode/i,
    /\bendobj\b/i,
    /\bstartxref\b/i,
    /\bxref\b/i,
    /\bstream\b[\s\S]*\bendstream\b/i,
  ];
  const tokenCount = pdfTokens.filter((pattern) => pattern.test(text)).length;
  const brokenCount = (text.match(/�/g) || []).length;
  return tokenCount >= 2 || brokenCount > 20;
}

function looksLikeGarbledEditalLine(line) {
  const value = cleanEditalLine(line);
  if (!value) return true;
  if (/^%PDF-\d/i.test(value)) return true;
  if (/\/Type\/|\/Pages\b|\/Catalog\b|\/Filter\/|\/FlateDecode|\/XObject|\/Font|\/ProcSet|\/MediaBox|\/Contents\b/i.test(value)) return true;
  if (/\bendobj\b|\bobj\b|\bstream\b|\bendstream\b|\bxref\b|\bstartxref\b|\btrailer\b/i.test(value)) return true;
  if ((value.match(/\d+\s+\d+\s+R/g) || []).length >= 2) return true;
  const brokenCount = (value.match(/�/g) || []).length;
  if (brokenCount >= 2 || brokenCount / Math.max(1, value.length) > 0.04) return true;
  const letters = value.replace(/[^A-Za-zÀ-ÿ]/g, "").length;
  const symbols = value.replace(/[A-Za-zÀ-ÿ0-9\s.,;:()/-]/g, "").length;
  return value.length > 18 && letters < 4 && symbols > 4;
}

function editalSearchText(value) {
  return normalizeSearchText(value).replace(/\s+/g, " ").trim();
}

function editalKeywords(value) {
  const stopWords = new Set([
    "para",
    "cargo",
    "area",
    "área",
    "nivel",
    "nível",
    "classe",
    "padrao",
    "padrão",
    "especialidade",
    "do",
    "da",
    "de",
    "dos",
    "das",
    "e",
    "a",
    "o",
  ]);
  return editalSearchText(value)
    .split(" ")
    .map((word) => word.trim())
    .filter((word) => word.length >= 3 && !stopWords.has(word));
}

function editalLineMatchesTarget(line, targetRole) {
  const keywords = editalKeywords(targetRole);
  if (!keywords.length) return false;
  const normalizedLine = editalSearchText(line);
  const normalizedTarget = editalSearchText(targetRole);
  if (normalizedTarget && normalizedLine.includes(normalizedTarget)) return true;
  const hits = keywords.filter((keyword) => normalizedLine.includes(keyword)).length;
  return hits >= Math.max(1, Math.ceil(keywords.length * 0.55));
}

function isEditalContentStartLine(line) {
  const normalized = editalSearchText(line);
  return /(conteudo programatico|programa de prova|programa das provas|objetos de avaliacao|objetos de avaliação|conhecimentos basicos|conhecimentos especificos|conhecimentos gerais|disciplinas|materias cobradas|matérias cobradas)/i.test(normalized);
}

function isEditalRoleHeadingLine(line) {
  const normalized = editalSearchText(line);
  return /^(cargo|cargos|emprego|funcao|função|area|área|especialidade)\b/.test(normalized) || /\bcargo\s*:/.test(normalized);
}

function isEditalHardSectionEndLine(line) {
  const normalized = editalSearchText(line);
  return /(cronograma|inscricoes|inscrição|inscrições|isencao|isenção|taxa de inscricao|vagas|remuneracao|remuneração|requisitos|atribuicoes|atribuições|jornada|lotacao|lotação|prova objetiva|prova discursiva|avaliacao de titulos|avaliação de títulos|classificacao|classificação|recursos|resultado|convocacao|convocação|posse|matricula|matrícula|procedimentos|disposicoes finais|disposições finais|anexo\s+[ivxlcdm]+)$/i.test(normalized);
}

function isAdministrativeEditalLine(line) {
  const normalized = editalSearchText(line);
  if (!normalized) return true;
  if (isEditalHardSectionEndLine(line)) return true;
  return /(edital de abertura|concurso publico|concurso público|banca organizadora|organizadora|inscricao|inscrição|isencao|isenção|boleto|pagamento|taxa|salario|salário|remuneracao|remuneração|vencimento|vagas|cadastro reserva|requisito|escolaridade|jornada|carga horaria|carga horária|lotacao|lotação|atribuicao|atribuição|atribuicoes|atribuições|documentacao|documentação|recurso|resultado|gabarito|convocacao|convocação|posse|pericia|perícia|heteroidentificacao|heteroidentificação|deficiencia|deficiência|pessoa com deficiencia|prova objetiva|prova discursiva|prova pratica|prova prática|avaliacao de titulos|avaliação de títulos|data provavel|horario|horário|local de prova|cartao de confirmacao|cartão de confirmação|numero de questoes|número de questões|valor da questao|valor da questão|pontuacao|pontuação|eliminatorio|eliminatório|classificatorio|classificatório)/i.test(normalized);
}

function isProgrammaticTopicLine(line) {
  const value = cleanEditalLine(line);
  if (!value || value.length < 4) return false;
  if (isEditalRoleHeadingLine(value)) return false;
  if (looksLikeGarbledEditalLine(value) || isAdministrativeEditalLine(value)) return false;
  const letters = value.replace(/[^A-Za-zÀ-ÿ]/g, "").length;
  if (letters < 4) return false;
  if (/^(conteúdo programático|conteudo programatico|programa|programa de prova|conhecimentos|conhecimentos básicos|conhecimentos basicos|conhecimentos específicos|conhecimentos especificos|matérias cobradas|materias cobradas)$/i.test(value)) return false;
  if (/^\(?[a-e]\)?$/i.test(value)) return false;
  return true;
}

function extractScopedEditalLines(rawText, targetRole) {
  const lines = String(rawText || "")
    .replace(/\r/g, "\n")
    .split("\n")
    .map(cleanEditalLine)
    .filter((line) => line.length > 2 && !looksLikeGarbledEditalLine(line));
  const contentIndexes = lines.map((line, index) => (isEditalContentStartLine(line) ? index : -1)).filter((index) => index >= 0);
  const targetIndexes = targetRole
    ? lines.map((line, index) => (editalLineMatchesTarget(line, targetRole) ? index : -1)).filter((index) => index >= 0)
    : [];
  const blocks = [];
  let scopeNote = "";

  if (targetRole && targetIndexes.length) {
    targetIndexes.forEach((targetIndex, targetOrder) => {
      const nextTarget = targetIndexes[targetOrder + 1] || lines.length;
      const nextRole = lines.findIndex((line, index) => index > targetIndex && index < nextTarget && isEditalRoleHeadingLine(line) && !editalLineMatchesTarget(line, targetRole));
      const searchEnd = nextRole > -1 ? nextRole : Math.min(lines.length, targetIndex + 500);
      const contentStart = contentIndexes.find((index) => index >= targetIndex && index < searchEnd);
      const start = contentStart ?? targetIndex;
      const endSection = lines.findIndex((line, index) => index > start && index < searchEnd && isEditalHardSectionEndLine(line));
      blocks.push(...lines.slice(start, endSection > -1 ? endSection : searchEnd));
    });
    scopeNote = `Análise restrita ao cargo/área: ${targetRole}.`;
  } else if (targetRole) {
    scopeNote = `Cargo/área "${targetRole}" não foi localizado com segurança; análise restrita aos blocos de conteúdo programático encontrados.`;
  }

  if (!blocks.length && contentIndexes.length) {
    contentIndexes.forEach((startIndex) => {
      const endIndex = lines.findIndex((line, index) => index > startIndex && isEditalHardSectionEndLine(line));
      blocks.push(...lines.slice(startIndex, endIndex > -1 ? endIndex : Math.min(lines.length, startIndex + 500)));
    });
    if (!scopeNote) scopeNote = "Análise restrita aos blocos de conteúdo programático/conhecimentos encontrados.";
  }

  if (!blocks.length) {
    blocks.push(...lines);
    if (!scopeNote) scopeNote = "Não encontrei um bloco de conteúdo programático claro; usei apenas linhas com aparência de matéria/assunto cobrado.";
  }

  return { lines: blocks, scopeNote };
}

function titleCaseEdital(value) {
  const smallWords = new Set(["de", "da", "do", "das", "dos", "e", "em", "a", "o"]);
  return String(value || "")
    .toLowerCase()
    .split(" ")
    .filter(Boolean)
    .map((word, index) => (index > 0 && smallWords.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

function looksLikeEditalSubject(value) {
  const line = cleanEditalLine(value).replace(/[:.;]+$/, "");
  if (!line || line.length > 90) return false;
  const words = line.split(/\s+/).filter(Boolean);
  const subjectStart = /^(direito|língua|lingua|português|portugues|matemática|matematica|raciocínio|raciocinio|informática|informatica|noções|nocoes|conhecimentos|legislação|legislacao|administração|administracao|arquivologia|contabilidade|atualidades|ética|etica)/i;
  const letters = line.replace(/[^A-Za-zÀ-ÿ]/g, "");
  const upperLetters = letters.replace(/[^A-ZÀ-Ý]/g, "");
  const upperRatio = letters ? upperLetters.length / letters.length : 0;
  return words.length <= 7 && (subjectStart.test(line) || upperRatio > 0.68);
}

function splitEditalTopics(value) {
  const text = cleanEditalLine(value)
    .replace(/\s+[–—]\s+/g, "; ")
    .replace(/\s+\|\s+/g, "; ");
  if (!text) return [];
  const semicolonParts = text.split(/[;•●▪]/).map(cleanEditalLine).filter(Boolean);
  if (semicolonParts.length > 1) return semicolonParts;
  const commaParts = text.split(",").map(cleanEditalLine).filter(Boolean);
  if (commaParts.length >= 3 && commaParts.every((part) => part.length >= 8)) return commaParts;
  return [text];
}

function analyzeEditalText(rawText, targetRole = "") {
  if (looksLikeRawPdfText(rawText)) return { items: [], ignoredCount: 0, scopeNote: "O texto parecia código bruto de PDF e foi ignorado." };
  const { lines: rawLines, scopeNote } = extractScopedEditalLines(rawText, targetRole);
  const items = [];
  let ignoredCount = 0;
  let currentSubject = "Conhecimentos gerais";

  rawLines.forEach((line) => {
    if (isAdministrativeEditalLine(line) || !isProgrammaticTopicLine(line)) {
      ignoredCount += 1;
      return;
    }

    if (isEditalContentStartLine(line)) {
      const rest = cleanEditalLine(line.split(":").slice(1).join(":"));
      if (rest) {
        splitEditalTopics(rest).forEach((topic) => {
          if (isProgrammaticTopicLine(topic)) {
            items.push({ subjectName: currentSubject, topicName: topic });
          } else {
            ignoredCount += 1;
          }
        });
      }
      return;
    }

    const colonIndex = line.indexOf(":");
    if (colonIndex > 2 && colonIndex <= 80) {
      const possibleSubject = cleanEditalLine(line.slice(0, colonIndex));
      const rest = cleanEditalLine(line.slice(colonIndex + 1));
      if (looksLikeEditalSubject(possibleSubject)) {
        currentSubject = titleCaseEdital(possibleSubject);
        splitEditalTopics(rest).forEach((topic) => {
          if (isProgrammaticTopicLine(topic)) {
            items.push({ subjectName: currentSubject, topicName: topic });
          } else {
            ignoredCount += 1;
          }
        });
        return;
      }
    }

    if (line.endsWith(":") || looksLikeEditalSubject(line)) {
      currentSubject = titleCaseEdital(line.replace(/[:.]+$/, ""));
      return;
    }

    splitEditalTopics(line).forEach((topic) => {
      if (isProgrammaticTopicLine(topic)) {
        items.push({ subjectName: currentSubject, topicName: topic });
      } else {
        ignoredCount += 1;
      }
    });
  });

  const seen = new Set();
  const unique = items
    .map((item, index) => ({ ...item, order: index }))
    .filter((item) => {
      const key = `${normalizeSearchText(item.subjectName)}::${normalizeSearchText(item.topicName)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  return {
    items: unique.map((item, index) =>
    normalizeEditalItem({
      ...item,
      order: index,
    })
    ),
    ignoredCount,
    scopeNote,
  };
}

function parseEditalText(rawText, targetRole = "") {
  return analyzeEditalText(rawText, targetRole).items;
}

function groupEditalItems(items = []) {
  return items.reduce((groups, item) => {
    const key = item.subjectName || "Conhecimentos gerais";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
    return groups;
  }, new Map());
}

function getDaysUntilExam(examDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(examDate || ""))) return 0;
  const today = parseISODate(todayISO());
  const exam = parseISODate(examDate);
  return Math.max(0, Math.ceil((exam.getTime() - today.getTime()) / 86400000));
}

function buildEditalSchedule(edital = state.edital) {
  const items = Array.isArray(edital.items) ? edital.items : [];
  if (!items.length || !edital.examDate) return [];
  const days = getDaysUntilExam(edital.examDate);
  const weeks = Math.max(1, Math.ceil(Math.max(days, 1) / 7));
  const weeklyHours = clamp(Number(edital.weeklyHours) || 15, 1, 80);
  const sessionMinutes = clamp(Number(edital.sessionMinutes) || 50, 15, 240);
  const sessionsPerWeek = Math.max(1, Math.floor((weeklyHours * 60) / sessionMinutes));
  const ordered = [...items].sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  let itemIndex = 0;

  return Array.from({ length: weeks }, (_, weekIndex) => {
    const weekStart = toISODate(addDays(parseISODate(todayISO()), weekIndex * 7));
    const weekEnd = toISODate(addDays(parseISODate(weekStart), Math.min(6, Math.max(0, days - weekIndex * 7))));
    const isFinalWeek = weekIndex === weeks - 1;
    const tasks = [];
    const subjectCount = new Map();

    for (let session = 1; session <= sessionsPerWeek; session += 1) {
      const shouldReview = (session % 5 === 0 && itemIndex > 0) || (isFinalWeek && session > Math.ceil(sessionsPerWeek * 0.55));
      if (shouldReview) {
        const reviewed = ordered.slice(Math.max(0, itemIndex - 4), itemIndex).map((item) => item.subjectName);
        const reviewSubject = reviewed.length ? [...new Set(reviewed)].join(", ") : "assuntos anteriores";
        tasks.push({ type: "Revisão", text: `Questões e flashcards de ${reviewSubject}`, minutes: sessionMinutes });
        continue;
      }
      const item = ordered[itemIndex % ordered.length];
      itemIndex += 1;
      subjectCount.set(item.subjectName, (subjectCount.get(item.subjectName) || 0) + 1);
      tasks.push({ type: "Estudo", text: `${item.subjectName}: ${item.topicName}`, minutes: sessionMinutes });
    }

    const topSubjects = [...subjectCount.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([subject]) => subject);

    return {
      week: weekIndex + 1,
      start: weekStart,
      end: weekEnd,
      minutes: tasks.reduce((sum, task) => sum + task.minutes, 0),
      focus: topSubjects.length ? topSubjects.join(", ") : "Revisão",
      tasks,
    };
  });
}

function renderEdital() {
  const edital = normalizeEditalData(state.edital);
  state.edital = edital;
  const schedule = buildEditalSchedule(edital);
  const groups = groupEditalItems(edital.items);
  const days = getDaysUntilExam(edital.examDate);
  const weeks = schedule.length;
  const totalMinutes = schedule.reduce((sum, week) => sum + week.minutes, 0);

  [
    ["#editalExamName", edital.examName],
    ["#editalTargetRole", edital.targetRole],
    ["#editalExamDate", edital.examDate],
    ["#editalWeeklyHours", edital.weeklyHours],
    ["#editalSessionMinutes", edital.sessionMinutes],
    ["#editalText", edital.rawText],
  ].forEach(([selector, value]) => {
    const field = $(selector);
    if (field && document.activeElement !== field) field.value = value || "";
  });

  $("#editalImportPlanBtn").disabled = edital.items.length === 0;
  $("#copyEditalScheduleBtn").disabled = schedule.length === 0;
  $("#editalSummaryTitle").textContent = edital.examName ? `Matérias cobradas - ${edital.examName}` : "Matérias cobradas identificadas";

  $("#editalStats").innerHTML = [
    statCard("Até a prova", edital.examDate ? `${days} dias` : "Sem data", edital.examDate ? formatDate(edital.examDate) : "informe a data"),
    statCard("Semanas", String(weeks || 0), `${formatMinutes(totalMinutes)} planejados`),
    statCard("Matérias", String(groups.size), `${edital.items.length} assuntos cobrados`),
    statCard("Ritmo", `${edital.weeklyHours}h/sem`, `${edital.sessionMinutes} min por bloco`),
  ].join("");

  $("#editalAdvice").textContent = edital.items.length
    ? `${edital.scopeNote || "Análise restrita aos assuntos cobrados encontrados."} ${edital.ignoredCount ? `${edital.ignoredCount} linhas foram ignoradas por não parecerem matéria cobrada.` : ""}`.trim()
    : "Importe ou cole o edital para gerar um plano proporcional até a prova.";

  $("#editalDetectedList").innerHTML = edital.items.length
    ? [...groups.entries()]
        .map(([subject, subjectItems], index) => {
          const isOpen = groups.size <= 2 || index === 0;

          return `
            <details class="edital-subject-group" ${isOpen ? "open" : ""}>
              <summary>
                <strong>${escapeHTML(subject)}</strong>
                <span class="tag">${subjectItems.length} assuntos</span>
              </summary>
              <div class="edital-topic-chips">
                ${subjectItems
                  .map(
                    (item) => `
                      <span class="edital-topic-chip">
                        <b>Cobrado</b>
                        <span>${escapeHTML(item.topicName)}</span>
                        <button class="mini-button ghost danger" data-action="deleteEditalItem" data-id="${item.id}" type="button">Remover</button>
                      </span>
                    `
                  )
                  .join("")}
              </div>
            </details>
          `;
        })
        .join("")
    : `<div class="empty-state">Nenhum assunto importado ainda.</div>`;

  $("#editalScheduleList").innerHTML = schedule.length
    ? schedule.map(renderEditalScheduleWeek).join("")
    : `<div class="empty-state">Informe a data da prova e cole os assuntos cobrados para ver o cronograma.</div>`;
}

function renderEditalScheduleWeek(week) {
  return `
    <article class="edital-week-card">
      <div class="edital-week-header">
        <div>
          <p class="eyebrow">Semana ${week.week}</p>
          <h3>${formatShortDate(week.start)} a ${formatShortDate(week.end)}</h3>
        </div>
        <div class="topic-meta">
          <span class="tag">${formatMinutes(week.minutes)}</span>
          <span class="tag">${escapeHTML(week.focus)}</span>
        </div>
      </div>
      <ol class="edital-task-list">
        ${week.tasks
          .map(
            (task) => `
              <li>
                <span class="tag">${escapeHTML(task.type)}</span>
                <span>${escapeHTML(task.text)}</span>
                <small>${formatMinutes(task.minutes)}</small>
              </li>
            `
          )
          .join("")}
      </ol>
    </article>
  `;
}

function saveEditalFromForm() {
  const rawText = $("#editalText").value.trim();
  const targetRole = $("#editalTargetRole").value.trim();
  if (looksLikeRawPdfText(rawText)) {
    showToast("O texto importado parece código interno de PDF. Importe o .pdf novamente ou cole o conteúdo programático em texto.");
    return;
  }
  const analysis = analyzeEditalText(rawText, targetRole);
  state.edital = normalizeEditalData({
    examName: $("#editalExamName").value,
    targetRole,
    examDate: $("#editalExamDate").value,
    weeklyHours: $("#editalWeeklyHours").value,
    sessionMinutes: $("#editalSessionMinutes").value,
    rawText,
    items: analysis.items,
    ignoredCount: analysis.ignoredCount,
    scopeNote: analysis.scopeNote,
    importedAt: new Date().toISOString(),
  });
  saveState();
  render();
  showToast(analysis.items.length ? `${analysis.items.length} assuntos cobrados identificados.` : "Nenhuma matéria cobrada foi identificada com segurança.");
}

function loadExternalScript(src) {
  return new Promise((resolve, reject) => {
    const existing = Array.from(document.scripts).find((script) => script.src === src);
    if (existing) {
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", reject, { once: true });
      if (window.pdfjsLib) resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.addEventListener("load", resolve, { once: true });
    script.addEventListener("error", () => reject(new Error("Não foi possível carregar o leitor de PDF.")), { once: true });
    document.head.appendChild(script);
  });
}

async function ensurePdfJS() {
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
    return window.pdfjsLib;
  }
  if (!pdfJsLoadPromise) {
    pdfJsLoadPromise = loadExternalScript(PDFJS_URL).then(() => {
      if (!window.pdfjsLib) throw new Error("Leitor de PDF indisponível.");
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      return window.pdfjsLib;
    });
  }
  return pdfJsLoadPromise;
}

function pdfTextItemsToLines(items = []) {
  const positioned = items
    .filter((item) => String(item.str || "").trim())
    .map((item) => ({
      text: String(item.str || "").trim(),
      x: Number(item.transform?.[4] || 0),
      y: Math.round(Number(item.transform?.[5] || 0) * 2) / 2,
    }))
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  positioned.forEach((item) => {
    const current = lines[lines.length - 1];
    if (current && Math.abs(current.y - item.y) <= 2.5) {
      current.parts.push(item);
    } else {
      lines.push({ y: item.y, parts: [item] });
    }
  });
  return lines.map((line) => line.parts.sort((a, b) => a.x - b.x).map((part) => part.text).join(" ")).join("\n");
}

async function readPdfFileAsText(file) {
  const pdfjsLib = await ensurePdfJS();
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = pdfTextItemsToLines(content.items);
    if (text.trim()) pages.push(text);
  }
  const extracted = pages.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!extracted) {
    throw new Error("Esse PDF parece ser imagem/escaneado. Cole o conteúdo programático em texto ou use OCR antes de importar.");
  }
  if (looksLikeRawPdfText(extracted)) {
    throw new Error("Não consegui extrair texto limpo desse PDF. Cole o conteúdo programático em texto.");
  }
  return extracted;
}

async function readPlainEditalFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const content = String(reader.result || "");
      if (/\.html?$/i.test(file.name || "") || file.type === "text/html") {
        const wrapper = document.createElement("div");
        wrapper.innerHTML = content;
        resolve(wrapper.textContent || "");
        return;
      }
      resolve(content);
    });
    reader.addEventListener("error", () => reject(new Error("Não foi possível ler o arquivo do edital.")));
    reader.readAsText(file, "utf-8");
  });
}

async function readEditalFile(file) {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
  if (isPdf) return readPdfFileAsText(file);
  const text = await readPlainEditalFile(file);
  if (looksLikeRawPdfText(text)) {
    throw new Error("Esse arquivo parece um PDF lido como texto. Importe o arquivo .pdf diretamente ou cole o conteúdo programático em texto.");
  }
  return text;
}

function findSubjectByName(name) {
  const key = normalizeSearchText(name);
  return state.subjects.find((subject) => normalizeSearchText(subject.name) === key);
}

function findTopicByName(subjectId, name) {
  const key = normalizeSearchText(name);
  return state.topics.find((topic) => topic.subjectId === subjectId && normalizeSearchText(topic.name) === key);
}

function importEditalItemsToPlan() {
  const items = state.edital.items || [];
  if (!items.length) {
    showToast("Gere o cronograma antes de importar.");
    return;
  }
  const groups = groupEditalItems(items);
  const palette = ["#0f766e", "#2563eb", "#c2410c", "#7c3aed", "#15803d", "#a16207", "#be123c"];
  const subjectGoal = Math.max(1, Math.round((Number(state.edital.weeklyHours || 15) / Math.max(1, groups.size)) * 2) / 2);
  let createdSubjects = 0;
  let createdTopics = 0;

  [...groups.entries()].forEach(([subjectName, subjectItems], index) => {
    let subject = findSubjectByName(subjectName);
    if (!subject) {
      subject = { id: uid(), name: subjectName, color: palette[index % palette.length], goalHours: subjectGoal };
      state.subjects.push(subject);
      createdSubjects += 1;
    }
    subjectItems.forEach((item) => {
      if (findTopicByName(subject.id, item.topicName)) return;
      state.topics.push({ id: uid(), subjectId: subject.id, name: item.topicName, priority: "Média" });
      createdTopics += 1;
    });
  });

  saveState();
  render();
  showToast(`${createdSubjects} matérias e ${createdTopics} assuntos importados.`);
}

function editalScheduleToText() {
  const schedule = buildEditalSchedule(state.edital);
  if (!schedule.length) return "";
  const header = state.edital.examName ? `Cronograma - ${state.edital.examName}` : "Cronograma do edital";
  return [
    header,
    state.edital.targetRole ? `Cargo/área: ${state.edital.targetRole}` : "",
    state.edital.examDate ? `Prova: ${formatDate(state.edital.examDate)}` : "",
    `Ritmo: ${state.edital.weeklyHours}h/semana, blocos de ${state.edital.sessionMinutes}min`,
    "",
    ...schedule.map((week) => {
      const tasks = week.tasks.map((task, index) => `  ${index + 1}. [${task.type}] ${task.text} - ${formatMinutes(task.minutes)}`).join("\n");
      return `Semana ${week.week} (${formatDate(week.start)} a ${formatDate(week.end)})\nFoco: ${week.focus}\n${tasks}`;
    }),
  ]
    .filter(Boolean)
    .join("\n\n");
}

function renderQuestions() {
  updateQuestionFormMode();
  const recent = [...state.questionLogs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  $("#questionHistory").innerHTML = recent.length
    ? recent
        .map((log) => {
          const total = Number(log.correct || 0) + Number(log.wrong || 0);
          const accuracy = total ? (Number(log.correct || 0) / total) * 100 : 0;
          const guessedCount = Math.min(Number(log.correct || 0), Number(log.guessed || 0));
          return `
            <tr>
              <td>${formatDate(log.date)}</td>
              <td>${escapeHTML(getEntryScopeLabel(log))}</td>
              <td>${Number(log.correct || 0)}${guessedCount ? ` <small title="acertos no chute ou com dúvida">(${guessedCount} no chute)</small>` : ""}</td>
              <td>${Number(log.wrong || 0)}</td>
              <td>${percent(accuracy)}</td>
              <td>
                <div class="inline-actions table-actions">
                  ${Number(log.wrong || 0) > 0 ? `<button class="mini-button" data-cycle-action="errorFromQuestion" data-id="${log.id}" type="button">Anotar erro</button>` : ""}
                  <button class="mini-button" data-action="editQuestion" data-id="${log.id}" type="button">Editar</button>
                  <button class="mini-button bad" data-action="deleteQuestion" data-id="${log.id}" type="button">Excluir</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join("")
    : `<tr><td colspan="6">Nenhum lançamento de questões.</td></tr>`;

  const precisionRange = ["day", "week", "month", "year"].includes(state.ui.questionPrecisionRange)
    ? state.ui.questionPrecisionRange
    : "week";
  state.ui.questionPrecisionRange = precisionRange;
  $$(".segment[data-question-precision-range]").forEach((button) => {
    button.classList.toggle("active", button.dataset.questionPrecisionRange === precisionRange);
  });

  const precisionLogs = state.questionLogs.filter(getRangePredicate(precisionRange));
  const precisionCorrect = precisionLogs.reduce((sum, log) => sum + Number(log.correct || 0), 0);
  const precisionWrong = precisionLogs.reduce((sum, log) => sum + Number(log.wrong || 0), 0);
  const precisionTotal = precisionCorrect + precisionWrong;
  const precisionAccuracy = precisionTotal ? (precisionCorrect / precisionTotal) * 100 : 0;
  const summary = $("#questionPrecisionSummary");
  if (summary) {
    summary.textContent = precisionTotal
      ? `${percent(precisionAccuracy)} de precisão ${getRangeLabel(precisionRange)} (${precisionCorrect} acertos e ${precisionWrong} erros).`
      : `Sem questões ${getRangeLabel(precisionRange)}.`;
  }

  const ranked = getRankedTopics(precisionLogs).filter((topic) => topic.total > 0);
  $("#topicPerformance").innerHTML = ranked.length
    ? ranked
        .map(
          (topic) => `
        <article class="performance-row">
          <div class="performance-top">
            <div>
              <strong>${escapeHTML(topic.name)}</strong>
              <small>${escapeHTML(topic.subjectName)}</small>
            </div>
            <strong>${percent(topic.accuracy)}</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="--progress:${clamp(topic.accuracy, 0, 100)}%; --fill:${topic.color}"></div>
          </div>
          <div class="topic-meta">
            <span>${topic.correct} acertos</span>
            <span>${topic.wrong} erros</span>
            <span>${topic.total} questões</span>
          </div>
        </article>
      `
        )
        .join("")
    : `<div class="empty-state">Nenhum lançamento de questões ${getRangeLabel(precisionRange)}.</div>`;
  renderQuestionReviewReminders(precisionLogs, precisionRange);
}

function getWeakQuestionSubjects(questionLogs) {
  return state.subjects
    .map((subject) => {
      const logs = questionLogs.filter((log) => getEntrySubjectId(log) === subject.id);
      const correct = logs.reduce((sum, log) => sum + Number(log.correct || 0), 0);
      const wrong = logs.reduce((sum, log) => sum + Number(log.wrong || 0), 0);
      const total = correct + wrong;
      const accuracy = total ? (correct / total) * 100 : 0;
      const topics = state.topics
        .filter((topic) => topic.subjectId === subject.id)
        .map((topic) => ({ ...topic, ...getTopicStats(topic.id, questionLogs) }))
        .filter((topic) => topic.total > 0)
        .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong || b.total - a.total)
        .slice(0, 3);
      return { subject, correct, wrong, total, accuracy, topics };
    })
    .filter((item) => item.total > 0 && item.wrong > 0)
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong || b.total - a.total)
    .slice(0, 4);
}

function renderQuestionReviewReminders(questionLogs, range) {
  const container = $("#questionReviewReminders");
  if (!container) return;

  const reminders = getWeakQuestionSubjects(questionLogs);
  if (!reminders.length) {
    container.innerHTML = `<div class="empty-state">Nenhuma matéria com erro ${getRangeLabel(range)} para revisar.</div>`;
    return;
  }

  container.innerHTML = reminders
    .map((item) => {
      const targets = item.topics.length
        ? item.topics.map((topic) => `${escapeHTML(topic.name)} (${percent(topic.accuracy)})`).join("; ")
        : "Revise os erros gerais dessa matéria";
      const priority = item.accuracy < 50 ? "Prioridade alta" : item.accuracy < 75 ? "Reforço recomendado" : "Revisão leve";
      return `
        <article class="review-reminder-card">
          <div class="performance-top">
            <div>
              <strong>${escapeHTML(item.subject.name)}</strong>
              <small>${priority} ${getRangeLabel(range)}</small>
            </div>
            <strong>${percent(item.accuracy)}</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="--progress:${clamp(item.accuracy, 0, 100)}%; --fill:${item.subject.color || "#0f766e"}"></div>
          </div>
          <div class="topic-meta">
            <span>${item.correct} acertos</span>
            <span>${item.wrong} erros</span>
            <span>${item.total} questões</span>
          </div>
          <p class="review-reminder-note">Revisar: ${targets}</p>
        </article>
      `;
    })
    .join("");
}

function updateQuestionFormMode() {
  const isEditing = Boolean(state.ui.activeQuestionEditId);
  const title = $("#questionFormTitle");
  const submitButton = $("#questionSubmitBtn");
  const cancelButton = $("#questionCancelEditBtn");
  if (title) title.textContent = isEditing ? "Editar lançamento" : "Novo lançamento";
  if (submitButton) submitButton.textContent = isEditing ? "Salvar edição" : "Salvar questões";
  if (cancelButton) cancelButton.classList.toggle("hidden", !isEditing);
}

function resetQuestionForm() {
  state.ui.activeQuestionEditId = "";
  $("#questionForm").reset();
  syncScopedTopicSelect("#questionSubject", "#questionTopic", { includeEmpty: false });
  $("#questionCorrect").value = 0;
  $("#questionWrong").value = 0;
  $("#questionGuessed").value = 0;
  $("#questionDate").value = todayISO();
  updateQuestionFormMode();
}

function fillQuestionForm(log) {
  if (!log) return;
  state.ui.activeQuestionEditId = log.id;
  $("#questionSubject").value = getEntrySubjectId(log) || getTopic(log.topicId)?.subjectId || "";
  syncScopedTopicSelect("#questionSubject", "#questionTopic", { includeEmpty: false });
  $("#questionTopic").value = log.topicId || "";
  $("#questionCorrect").value = Number(log.correct || 0);
  $("#questionWrong").value = Number(log.wrong || 0);
  $("#questionGuessed").value = Number(log.guessed || 0);
  $("#questionDate").value = log.date || todayISO();
  $("#questionNotes").value = log.notes || "";
  updateQuestionFormMode();
}

function renderFlashcards() {
  populateFlashcardReviewSelectors();
  updateFlashcardFormMode();
  const scopedCards = getScopedFlashcards();
  const dueCards = getDueFlashcards();
  const today = todayISO();
  const dueToday = scopedCards.filter((card) => flashcardIsDue(card)).length;
  const overdueCards = scopedCards.filter((card) => srsIsOverdue(card, today)).length;
  const hardDueCards = scopedCards.filter((card) => card.difficulty === "hard" && flashcardIsDue(card)).length;
  $("#flashcardDueCount").textContent = `${dueCards.length} pendentes`;
  const summary = $("#flashcardReviewSummary");
  if (summary) {
    const orderLabel = state.ui.flashcardReviewOrder === "random" ? "sorteio aleatório" : "fila por vencimento";
    summary.textContent = `${dueCards.length} de ${scopedCards.length} cartões pendentes em ${getFlashcardScopeLabel()} - ${orderLabel}.`;
  }

  $("#flashcardDueCount").textContent = `${dueCards.length} na fila`;
  if (summary) {
    const orderLabel = state.ui.flashcardReviewOrder === "random" ? "sorteio aleatorio" : "fila por vencimento";
    summary.textContent = `${dueCards.length} em ${getFlashcardQueueLabel()} para ${getFlashcardScopeLabel()} - ${orderLabel}. Hoje: ${dueToday}; atrasados: ${overdueCards}; dificeis: ${hardDueCards}.`;
  }

  if (!state.flashcards.length) {
    $("#flashcardReview").innerHTML = `<div class="empty-state">Cadastre flashcards para iniciar suas revisões.</div>`;
    renderFlashcardLibrary();
    return;
  }

  const activeCard = getActiveFlashcard(dueCards);
  renderFlashcardReview(activeCard, dueCards.length, scopedCards.length);
  renderFlashcardLibrary();
}

function flashcardRuleSort(a, b) {
  const priorityWeight = { Alta: 3, Média: 2, Baixa: 1 };
  const difficultyWeight = { hard: 3, medium: 2, easy: 1 };
  // Data de revisão primeiro; quem acabou de ser visto (ex.: errei) fica para depois dos ainda não vistos.
  return (
    String(a.dueDate || "").localeCompare(String(b.dueDate || "")) ||
    Number(a.reviewedAt || 0) - Number(b.reviewedAt || 0) ||
    (difficultyWeight[b.difficulty] || 0) - (difficultyWeight[a.difficulty] || 0) ||
    (priorityWeight[b.priority] || 0) - (priorityWeight[a.priority] || 0) ||
    String(a.createdAt || "").localeCompare(String(b.createdAt || ""))
  );
}

function shuffleFlashcards(cards) {
  const shuffled = [...cards];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
}

function flashcardMatchesReviewScope(card) {
  const scope = state.ui.flashcardReviewScope || "all";
  if (scope === "subject") {
    const subjectId = state.ui.flashcardReviewSubjectId;
    return Boolean(subjectId) && getEntrySubjectId(card) === subjectId;
  }
  if (scope === "topic") {
    const topicId = state.ui.flashcardReviewTopicId;
    return Boolean(topicId) && card.topicId === topicId;
  }
  return true;
}

function getScopedFlashcards() {
  return state.flashcards.filter(flashcardMatchesReviewScope);
}

function flashcardIsDue(card) {
  return srsIsDue(card, todayISO());
}

function flashcardMatchesQueue(card, queue = state.ui.flashcardReviewQueue || "today") {
  if (queue === "overdue") return srsIsOverdue(card, todayISO());
  if (queue === "hard") return card.difficulty === "hard" && flashcardIsDue(card);
  return flashcardIsDue(card);
}

function getFlashcardQueueLabel(queue = state.ui.flashcardReviewQueue || "today") {
  return {
    today: "revisar hoje",
    overdue: "atrasados",
    hard: "difíceis",
    allDue: "todos pendentes",
  }[queue] || "revisar hoje";
}

function getDueFlashcards(cards = getScopedFlashcards()) {
  return [...cards]
    .filter((card) => flashcardMatchesQueue(card))
    .sort(flashcardRuleSort);
}

function getFlashcardReviewQueue(cards = getDueFlashcards(), excludeId = "") {
  const queue = cards.filter((card) => card.id !== excludeId);
  return state.ui.flashcardReviewOrder === "random" ? shuffleFlashcards(queue) : queue.sort(flashcardRuleSort);
}

function getActiveFlashcard(dueCards) {
  const active = dueCards.find((card) => card.id === state.ui.activeFlashcardId);
  if (active) return active;

  const next = getFlashcardReviewQueue(dueCards)[0];
  const nextId = next?.id || "";
  if (state.ui.activeFlashcardId !== nextId || state.ui.flashcardAnswerOpen) {
    state.ui.activeFlashcardId = nextId;
    state.ui.flashcardAnswerOpen = false;
    saveState();
  }
  return next;
}

function getFlashcardScopeLabel() {
  const scope = state.ui.flashcardReviewScope || "all";
  if (scope === "subject") {
    const subject = getSubject(state.ui.flashcardReviewSubjectId);
    return subject ? `matéria ${subject.name}` : "matéria selecionada";
  }
  if (scope === "topic") {
    return `assunto ${getTopicLabel(state.ui.flashcardReviewTopicId)}`;
  }
  return "todos os flashcards";
}

function difficultyLabel(value) {
  return { hard: "Difícil", medium: "Média", easy: "Fácil" }[value] || "Média";
}

function updateFlashcardFormMode() {
  const editing = Boolean(state.ui.activeFlashcardEditId);
  const submit = $("#flashcardSubmitBtn");
  const cancel = $("#flashcardCancelEditBtn");
  if (submit) submit.textContent = editing ? "Salvar alterações" : "Salvar flashcard";
  if (cancel) cancel.classList.toggle("hidden", !editing);
  if ($("#flashcardModalTitle")) $("#flashcardModalTitle").textContent = editing ? "Editar flashcard" : "Cadastrar flashcard";
}

/** Texto do cartão com lacuna de volta para o campo de edição (mantém as quebras de parágrafo). */
function clozeHtmlToText(html) {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n\n");
  return wrapper.textContent.replace(/\n{3,}/g, "\n\n").trim();
}

function updateClozeCount() {
  const label = $("#flashcardClozeCount");
  if (!label) return;
  const total = clozeCount($("#flashcardClozeText").value);
  label.textContent = total ? `${total} ${total === 1 ? "lacuna = 1 cartão" : `lacunas = ${total} cartões`}` : "Nenhuma lacuna ainda";
}

function syncFlashcardTypeUI() {
  const cloze = $("#flashcardType")?.value === "cloze";
  $("#flashcardFrontField")?.classList.toggle("hidden", cloze);
  $("#flashcardClozeField")?.classList.toggle("hidden", !cloze);
  if ($("#flashcardBackTitle")) $("#flashcardBackTitle").textContent = cloze ? "Comentário (opcional)" : "Verso";
  updateClozeCount();
}

function resetFlashcardForm() {
  $("#flashcardForm").reset();
  $("#flashcardFrontEditor").innerHTML = "";
  $("#flashcardBackEditor").innerHTML = "";
  $("#flashcardClozeText").value = "";
  state.ui.activeFlashcardEditId = "";
  syncFlashcardTypeUI();
  updateFlashcardFormMode();
}

function fillFlashcardForm(card) {
  state.ui.activeFlashcardEditId = card.id;
  $("#flashcardSubject").value = getEntrySubjectId(card);
  syncScopedTopicSelect("#flashcardSubject", "#flashcardTopic");
  $("#flashcardTopic").value = card.topicId || "";
  $("#flashcardType").value = card.type === "cloze" ? "cloze" : "basic";
  $("#flashcardFrontEditor").innerHTML = card.type === "cloze" ? "" : renderRichText(card.front || "");
  $("#flashcardClozeText").value = card.type === "cloze" ? clozeHtmlToText(renderRichText(card.front || "")) : "";
  $("#flashcardBackEditor").innerHTML = renderRichText(card.back || "");
  $("#flashcardPriority").value = card.priority || "Média";
  $("#flashcardDifficulty").value = card.difficulty || "medium";
  syncFlashcardTypeUI();
  updateFlashcardFormMode();
}

/** Texto simples da frente (lacuna aparece como [...]). */
function flashcardFrontPlain(card) {
  const plain = richTextToPlain(card.front);
  return card.type === "cloze" ? clozePlain(plain) : plain;
}

function flashcardDueTag(card) {
  return flashcardIsDue(card) ? "Pendente" : `Volta ${srsDueLabel(card, todayISO())}`;
}

function flashcardMetricsHTML(card) {
  const interval = Number(card.intervalDays || 0);
  return `
      <span>${Number(card.reviews || 0)} revisões</span>
      <span>${Number(card.correct || 0)} acertos</span>
      <span>${Number(card.wrong || 0)} erros</span>
      <span>${interval ? `Intervalo: ${srsIntervalLabel(interval)}` : "Cartão novo ou recém-errado"}</span>
      ${Number(card.lapses || 0) ? `<span>Esquecido ${Number(card.lapses)}×</span>` : ""}`;
}

function renderFlashcardReview(card, dueCount, scopeCount = 0) {
  if (!card) {
    $("#flashcardReview").innerHTML = scopeCount
      ? `<div class="empty-state">Nenhum flashcard pendente em ${escapeHTML(getFlashcardScopeLabel())}. Volte amanhã ou escolha outro filtro.</div>`
      : `<div class="empty-state">Nenhum flashcard encontrado em ${escapeHTML(getFlashcardScopeLabel())}.</div>`;
    return;
  }

  const isCloze = card.type === "cloze";
  const open = Boolean(state.ui.flashcardAnswerOpen);
  const hasBack = richTextHasContent(renderRichText(card.back));
  const frontHTML = isCloze ? clozeRenderHTML(renderRichText(card.front), open) : renderRichText(card.front);
  const answer =
    open && (!isCloze || hasBack)
      ? `
      <div class="flashcard-face flashcard-answer">
        <strong>${isCloze ? "Comentário" : "Resposta"}</strong>
        <div class="rich-card-content">${renderRichText(card.back)}</div>
      </div>
    `
      : "";
  const preview = srsPreview(card, todayISO(), state.flashcardSettings.intervals);
  const grade = (key, label, cls, result) =>
    `<button class="button ${cls}" data-action="reviewFlashcard" data-grade="${key}" data-result="${result}" data-id="${card.id}" type="button">${label}<small>${escapeHTML(preview[key])}</small></button>`;

  $("#flashcardReview").innerHTML = `
    <div class="flashcard-review-top">
      <div>
        <span class="tag">${escapeHTML(card.priority || "Média")}</span>
        <span class="tag">${escapeHTML(difficultyLabel(card.difficulty))}</span>
        ${isCloze ? '<span class="tag">Lacuna</span>' : ""}
        <strong>${escapeHTML(getEntryScopeLabel(card))}</strong>
      </div>
      <span class="tag">${dueCount > 1 ? `${dueCount} pendentes no filtro` : "Pendente no filtro"}</span>
    </div>
    <div class="flashcard-face">
      <strong>${isCloze ? "Complete a lacuna" : "Frente"}</strong>
      <div class="rich-card-content">${frontHTML}</div>
    </div>
    ${answer}
    <div class="flashcard-metrics">${flashcardMetricsHTML(card)}</div>
    <div class="flashcard-actions flashcard-grades">
      <button class="button secondary" data-action="showFlashcardAnswer" data-id="${card.id}" type="button">Mostrar resposta</button>
      ${grade("again", "Errei", "ghost danger", "wrong")}
      ${grade("hard", "Difícil", "ghost", "correct")}
      ${grade("good", "Bom", "primary", "correct")}
      ${grade("easy", "Fácil", "secondary", "correct")}
    </div>
    <div class="flashcard-actions">
      <button class="button ghost" data-action="nextFlashcard" type="button">Próximo</button>
      <button class="button ghost" data-action="editFlashcard" data-id="${card.id}" type="button">Editar</button>
      <button class="button ghost danger" data-action="deleteFlashcard" data-id="${card.id}" type="button">Excluir flashcard</button>
    </div>
    <div class="flashcard-actions">
      <span class="muted-note">Dificuldade do cartão (define o primeiro intervalo):</span>
      <button class="mini-button bad" data-action="setFlashcardDifficulty" data-difficulty="hard" data-id="${card.id}" type="button">Difícil</button>
      <button class="mini-button" data-action="setFlashcardDifficulty" data-difficulty="medium" data-id="${card.id}" type="button">Média</button>
      <button class="mini-button good" data-action="setFlashcardDifficulty" data-difficulty="easy" data-id="${card.id}" type="button">Fácil</button>
    </div>
  `;
}

function renderFlashcardCard(card) {
  const isDue = flashcardIsDue(card);
  const isCloze = card.type === "cloze";
  const back = isCloze && !richTextHasContent(renderRichText(card.back)) ? "" : `<div class="music-note rich-card-content">${renderRichText(card.back)}</div>`;
  return `
        <article class="flashcard-library-card">
          <div class="flashcard-card-top">
            <div>
              <span class="tag">${escapeHTML(card.priority || "Média")}</span>
              <span class="tag">${escapeHTML(difficultyLabel(card.difficulty))}</span>
              ${isCloze ? '<span class="tag">Lacuna</span>' : ""}
              <strong>${escapeHTML(flashcardFrontPlain(card))}</strong>
            </div>
            <span class="tag">${escapeHTML(flashcardDueTag(card))}</span>
          </div>
          ${back}
          <div class="flashcard-metrics">
            <span>${escapeHTML(getEntryScopeLabel(card))}</span>
            ${flashcardMetricsHTML(card)}
          </div>
          <div class="inline-actions">
            <button class="mini-button" data-action="studyFlashcard" data-id="${card.id}" type="button" ${isDue ? "" : "disabled"}>${isDue ? "Revisar" : "Aguardando"}</button>
            <button class="mini-button" data-action="editFlashcard" data-id="${card.id}" type="button">Editar</button>
            <button class="mini-button bad" data-action="deleteFlashcard" data-id="${card.id}" type="button">Excluir flashcard</button>
          </div>
        </article>
      `;
}

function renderFlashcardLibrary() {
  estruturaRenderFlashLibrary();
}

function updateFlashcardReviewSettings({ silent = false } = {}) {
  const nextOrder = $("#flashcardReviewOrder")?.value === "due" ? "due" : "random";
  const nextQueue = ["today", "overdue", "hard", "allDue"].includes($("#flashcardReviewQueue")?.value) ? $("#flashcardReviewQueue").value : "today";
  const nextScope = ["all", "subject", "topic"].includes($("#flashcardReviewScope")?.value) ? $("#flashcardReviewScope").value : "all";
  const nextSubjectId = $("#flashcardReviewSubject")?.value || state.ui.flashcardReviewSubjectId || "";
  const nextTopicId = $("#flashcardReviewTopic")?.value || state.ui.flashcardReviewTopicId || "";
  const changed =
    state.ui.flashcardReviewOrder !== nextOrder ||
    state.ui.flashcardReviewQueue !== nextQueue ||
    state.ui.flashcardReviewScope !== nextScope ||
    state.ui.flashcardReviewSubjectId !== nextSubjectId ||
    state.ui.flashcardReviewTopicId !== nextTopicId;

  state.ui.flashcardReviewOrder = nextOrder;
  state.ui.flashcardReviewQueue = nextQueue;
  state.ui.flashcardReviewScope = nextScope;
  state.ui.flashcardReviewSubjectId = nextSubjectId;
  state.ui.flashcardReviewTopicId = nextTopicId;

  if (changed) {
    state.ui.activeFlashcardId = "";
    state.ui.flashcardAnswerOpen = false;
  }

  saveState();
  renderFlashcards();
  if (!silent) showToast("Sessão de flashcards atualizada.");
}

function reviewFlashcard(cardId, gradeInput) {
  const card = state.flashcards.find((item) => item.id === cardId);
  if (!card) return null;
  const grade = typeof gradeInput === "boolean" ? (gradeInput ? "good" : "again") : SRS_GRADES.includes(gradeInput) ? gradeInput : "good";
  const today = todayISO();
  const next = srsSchedule(card, grade, today, state.flashcardSettings.intervals);

  card.reviews = Number(card.reviews || 0) + 1;
  card.correct = Number(card.correct || 0) + (grade === "again" ? 0 : 1);
  card.wrong = Number(card.wrong || 0) + (grade === "again" ? 1 : 0);
  card.lastReviewed = today;
  card.reviewedAt = Date.now();
  Object.assign(card, next, { srs: 1, nextDueReviewNumber: 0 });

  // Cartões irmãos (lacunas do mesmo texto) ficam para amanhã, para não aparecerem em sequência.
  if (card.clozeGroup) {
    const tomorrow = srsAddDays(today, 1);
    state.flashcards.forEach((sibling) => {
      if (sibling.id !== card.id && sibling.clozeGroup === card.clozeGroup && String(sibling.dueDate || "") <= today) sibling.dueDate = tomorrow;
    });
  }

  state.ui.flashcardAnswerOpen = false;
  state.ui.activeFlashcardId = getFlashcardReviewQueue(getDueFlashcards(), card.id)[0]?.id || "";
  saveState();
  renderFlashcards();
  if (typeof renderCycle === "function") renderCycle();
  if (typeof todayAfterAction === "function") todayAfterAction("flash");
  return { grade, ...next };
}

function resetAllStats() {
  state.questionLogs = [];
  state.studyLogs = [];
  state.flashcardSettings.reviewCounter = 0;
  state.flashcards = state.flashcards.map((card) => ({
    ...card,
    dueDate: todayISO(),
    nextDueReviewNumber: 0,
    srs: 1,
    intervalDays: 0,
    ease: 0,
    lapses: 0,
    reviewedAt: 0,
    reviews: 0,
    correct: 0,
    wrong: 0,
    lastReviewed: "",
  }));
  state.ui.flashcardAnswerOpen = false;
  state.ui.activeFlashcardId = "";
  pauseTimer();
  resetTimer();
}

function getSource(sourceId) {
  return state.sources.find((source) => source.id === sourceId);
}

function normalizeCategoryName(value) {
  return String(value || "").trim();
}

function getAllCategories() {
  const categories = [
    ...(Array.isArray(state.categories) ? state.categories : []),
    ...state.sources.map((source) => source.category),
    ...state.notes.map((note) => note.category),
  ]
    .map(normalizeCategoryName)
    .filter(Boolean);
  return [...new Set(categories)].sort((a, b) => a.localeCompare(b));
}

function ensureCategory(category) {
  const name = normalizeCategoryName(category);
  if (!name) return "";
  state.categories = Array.isArray(state.categories) ? state.categories : [];
  if (!state.categories.some((item) => item.toLowerCase() === name.toLowerCase())) {
    state.categories.push(name);
    state.categories.sort((a, b) => a.localeCompare(b));
  }
  return name;
}

function resolveCategory(selectSelector, inputSelector) {
  const typed = normalizeCategoryName($(inputSelector)?.value);
  const selected = normalizeCategoryName($(selectSelector)?.value);
  return ensureCategory(typed || selected);
}

function setCategoryFields(prefix, category) {
  const select = $(`#${prefix}CategorySelect`);
  const input = $(`#${prefix}CategoryNew`);
  if (!select || !input) return;
  const value = normalizeCategoryName(category);
  const hasOption = [...select.options].some((option) => option.value === value);
  select.value = hasOption ? value : "";
  input.value = hasOption ? "" : value;
}

function richTextHasContent(html) {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = html || "";
  return wrapper.textContent.trim().length > 0;
}

function hasHighlightMarkup(html) {
  return /background(?:-color)?\s*:/i.test(String(html || ""));
}

function plainTextFromHTML(html) {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = html || "";
  return wrapper.textContent.replace(/\s+/g, " ").trim();
}

function simpleHash(value) {
  let hash = 0;
  const text = String(value || "");
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  }
  return hash.toString(16);
}

function sourceContentHash(html) {
  return simpleHash(plainTextFromHTML(html));
}

function formatDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function sourceSyncSummary(source) {
  if (syncingSources.has(source.id)) return "Sincronizando agora";
  if (source.pendingContent) return `Atualização detectada${source.pendingSyncedAt ? ` em ${formatDateTime(source.pendingSyncedAt)}` : ""}`;
  if (source.lastSyncError) return `Falha na sincronização: ${source.lastSyncError}`;
  if (source.lastSyncedAt) return `Sincronizado em ${formatDateTime(source.lastSyncedAt)}`;
  return source.autoSync ? "Sincronização automática ativada" : "Sincronização manual";
}

function clipSourceText(text) {
  const clean = String(text || "").replace(/\r/g, "").trim();
  return clean.length > SOURCE_TEXT_LIMIT ? `${clean.slice(0, SOURCE_TEXT_LIMIT)}\n\n[Texto reduzido pelo limite de armazenamento do navegador.]` : clean;
}

function textToRichHTML(text) {
  return clipSourceText(text)
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeHTML(block).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function parseSourceDocument(rawText, contentType = "", fallbackTitle = "") {
  const text = String(rawText || "");
  const looksLikeHTML = /html/i.test(contentType) || /<\/?[a-z][\s\S]*>/i.test(text);
  if (!looksLikeHTML) {
    return { title: fallbackTitle, html: textToRichHTML(text) };
  }

  const documentHTML = new DOMParser().parseFromString(text, "text/html");
  documentHTML.querySelectorAll("script, style, noscript, svg, form, nav, header, footer").forEach((element) => element.remove());
  const title = documentHTML.querySelector("title")?.textContent.trim() || fallbackTitle;
  const container = documentHTML.querySelector("main, article, [role='main']") || documentHTML.body;
  return { title, html: textToRichHTML(container?.textContent || "") };
}

async function fetchSourceDocument(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const rawText = await response.text();
  return parseSourceDocument(rawText, response.headers.get("content-type") || "", url);
}

function sourceCanApplySync(source) {
  if (!richTextHasContent(source.content)) return true;
  if (hasHighlightMarkup(source.content)) return false;
  const currentHash = sourceContentHash(source.content);
  return !source.lastSyncHash || currentHash === source.lastSyncHash || currentHash === source.appliedSyncHash;
}

function applySyncedContent(source, html, hash) {
  source.content = sanitizeNoteHTML(html);
  source.appliedSyncHash = hash;
  source.pendingContent = "";
  source.pendingSyncHash = "";
  source.pendingSyncedAt = "";
}

async function syncSourceFromUrl(sourceId, options = {}) {
  const source = getSource(sourceId);
  if (!source || syncingSources.has(sourceId)) return;
  const safeUrl = getSafeExternalUrl(source.url);
  if (!safeUrl) {
    source.lastSyncError = "link inválido";
    source.lastSyncStatus = "Falha";
    saveState();
    renderNotes();
    return;
  }

  syncingSources.add(sourceId);
  source.lastSyncAttemptAt = new Date().toISOString();
  source.lastSyncStatus = "Sincronizando";
  source.lastSyncError = "";
  saveState();
  if (!options.silent) showToast("Tentando sincronizar a fonte pelo link.");

  try {
    const imported = await fetchSourceDocument(safeUrl);
    const html = sanitizeNoteHTML(imported.html || "");
    if (!richTextHasContent(html)) throw new Error("conteúdo vazio");
    const hash = sourceContentHash(html);
    const previousHash = source.lastSyncHash || "";
    const canApplyNow = sourceCanApplySync(source);
    source.lastImportedContent = html;
    source.lastSyncHash = hash;
    source.lastSyncedAt = new Date().toISOString();
    source.lastSyncError = "";
    source.updatedAt = new Date().toISOString();

    if (canApplyNow) {
      applySyncedContent(source, html, hash);
      source.lastSyncStatus = previousHash && previousHash !== hash ? "Atualizado automaticamente" : "Sincronizado";
    } else if (previousHash && previousHash !== hash) {
      source.pendingContent = html;
      source.pendingSyncHash = hash;
      source.pendingSyncedAt = new Date().toISOString();
      source.lastSyncStatus = "Atualização disponível";
    } else {
      source.lastSyncStatus = "Sincronizado";
    }

    if (imported.title && (!source.title || source.title === "Fonte sem nome")) {
      source.title = imported.title;
    }

    saveState();
    renderNotes();
    if (!options.silent) {
      showToast(source.pendingContent ? "Mudança detectada. Aplique quando quiser preservar ou refazer os grifos." : "Fonte sincronizada.");
    }
  } catch (error) {
    source.lastSyncStatus = "Falha";
    source.lastSyncError = "site bloqueou a leitura ou não retornou texto";
    saveState();
    renderNotes();
    if (!options.silent) showToast("Não foi possível sincronizar pelo link. Cole o texto manualmente no leitor.");
  } finally {
    syncingSources.delete(sourceId);
    renderNotes();
  }
}

function queueAutoSyncSources() {
  state.sources.forEach((source) => {
    if (!source.autoSync || syncingSources.has(source.id)) return;
    const lastAttempt = Date.parse(source.lastSyncAttemptAt || source.lastSyncedAt || "") || 0;
    if (Date.now() - lastAttempt < SOURCE_SYNC_INTERVAL_MS) return;
    window.setTimeout(() => syncSourceFromUrl(source.id, { silent: true }), 0);
  });
}

async function importCurrentSourceUrlToForm() {
  const safeUrl = getSafeExternalUrl($("#sourceUrl").value.trim());
  if (!safeUrl) {
    showToast("Informe um link válido para importar.");
    return;
  }

  $("#importSourceUrlBtn").disabled = true;
  showToast("Importando texto do link.");
  try {
    const imported = await fetchSourceDocument(safeUrl);
    const html = sanitizeNoteHTML(imported.html || "");
    if (!richTextHasContent(html)) throw new Error("conteúdo vazio");
    $("#sourceContentEditor").innerHTML = html;
    if (imported.title && !$("#sourceTitle").value.trim()) $("#sourceTitle").value = imported.title;
    showToast("Texto importado para o leitor da fonte.");
  } catch {
    showToast("Este site bloqueou a importação. Cole o texto manualmente no leitor.");
  } finally {
    $("#importSourceUrlBtn").disabled = false;
  }
}

function renderNotes() {
  renderCategorySelectors();
  renderCategoryList();
  updateNoteFormMode();
  renderSourceFormState();
  renderSourceSelectors();
  renderSourceLibrary();
  renderSourcePreview();
  renderNoteLibrary();
  queueAutoSyncSources();
}

function updateNoteFormMode() {
  const isEditing = Boolean(state.ui.activeNoteId);
  const title = $("#noteFormTitle");
  const submitButton = $("#noteSubmitBtn");
  const cancelButton = $("#noteCancelEditBtn");
  if (title) title.textContent = isEditing ? "Editar anotação" : "Nova anotação";
  if (submitButton) submitButton.textContent = isEditing ? "Salvar edição" : "Salvar anotação";
  if (cancelButton) cancelButton.classList.toggle("hidden", !isEditing);
}

function resetNoteForm() {
  state.ui.activeNoteId = "";
  $("#noteForm").reset();
  $("#noteEditor").innerHTML = "";
  updateNoteFormMode();
}

function renderCategorySelectors() {
  const options = getAllCategories()
    .map((category) => `<option value="${escapeHTML(category)}">${escapeHTML(category)}</option>`)
    .join("");
  const emptyOption = `<option value="">Escolher categoria</option>`;
  $("#sourceCategorySelect").innerHTML = emptyOption + options;
  $("#noteCategorySelect").innerHTML = emptyOption + options;
}

function renderCategoryList() {
  const categories = getAllCategories();
  $("#categoryList").innerHTML = categories.length
    ? categories
        .map(
          (category) => `
        <article class="category-card">
          <span class="tag">${escapeHTML(category)}</span>
          <button class="mini-button bad" data-action="deleteCategory" data-category="${escapeHTML(category)}" type="button">Excluir</button>
        </article>
      `
        )
        .join("")
    : `<div class="empty-state">Crie categorias para organizar fontes, leis e anotações.</div>`;
}

function renderSourceFormState() {
  const editing = Boolean(state.ui.activeSourceEditId);
  $("#sourceSubmitBtn").textContent = editing ? "Salvar alterações da fonte" : "Salvar fonte";
  $("#cancelSourceEditBtn").classList.toggle("hidden", !editing);
}

function resetSourceForm() {
  $("#sourceForm").reset();
  $("#sourceContentEditor").innerHTML = "";
  $("#sourceAutoSync").checked = false;
  setCategoryFields("source", "");
}

function fillSourceForm(source) {
  if (!source) return;
  $("#sourceTitle").value = source.title || "";
  $("#sourceUrl").value = source.url || "";
  $("#sourceAutoSync").checked = Boolean(source.autoSync);
  $("#sourceContentEditor").innerHTML = sanitizeNoteHTML(source.content || "");
  setCategoryFields("source", source.category || "");
  renderSourceFormState();
}

function renderSourceSelectors() {
  const options = state.sources
    .map((source) => `<option value="${source.id}">${escapeHTML(source.category || "Sem categoria")} - ${escapeHTML(source.title)}</option>`)
    .join("");
  const emptyOption = `<option value="">Sem fonte vinculada</option>`;
  $("#activeSourceSelect").innerHTML = emptyOption + options;
  $("#noteSource").innerHTML = emptyOption + options;
  if (state.sources.some((source) => source.id === state.ui.activeSourceId)) {
    $("#activeSourceSelect").value = state.ui.activeSourceId;
  }
}

function renderSourceLibrary() {
  $("#sourceLibrary").innerHTML = state.sources.length
    ? [...state.sources]
        .sort((a, b) => String(a.category).localeCompare(String(b.category)) || String(a.title).localeCompare(String(b.title)))
        .map(
          (source) => `
        <article class="source-card">
          <div class="source-card-top">
            <div>
              <span class="tag">${escapeHTML(source.category || "Sem categoria")}</span>
              <strong>${escapeHTML(source.title)}</strong>
            </div>
            <span class="tag">${richTextHasContent(source.content) ? "Com grifos" : "Sem texto"}</span>
          </div>
          <p class="music-note">${escapeHTML(source.url)}</p>
          <div class="flashcard-metrics">
            <span>${source.autoSync ? "Sync automática" : "Sync manual"}</span>
            <span>${escapeHTML(sourceSyncSummary(source))}</span>
          </div>
          <div class="inline-actions">
            <button class="mini-button" data-action="selectSource" data-id="${source.id}" type="button">Usar</button>
            <button class="mini-button" data-action="syncSource" data-id="${source.id}" type="button">Sincronizar</button>
            ${richTextHasContent(source.content) || source.pendingContent ? `<button class="mini-button bad" data-action="clearSourceContent" data-id="${source.id}" type="button">Limpar texto</button>` : ""}
            <button class="mini-button" data-action="editSource" data-id="${source.id}" type="button">Editar</button>
            <button class="mini-button bad" data-action="deleteSource" data-id="${source.id}" type="button">Excluir fonte</button>
          </div>
        </article>
      `
        )
        .join("")
    : `<div class="empty-state">Cadastre sites como Planalto, tribunais ou páginas de lei para usar como fonte.</div>`;
}

function renderSourcePreview() {
  const source = getSource(state.ui.activeSourceId);
  if (!source) {
    $("#sourcePreview").innerHTML = `<div class="empty-state">Selecione uma fonte para visualizar ou abrir o site base.</div>`;
    return;
  }

  const safeUrl = getSafeExternalUrl(source.url);
  if (!safeUrl) {
    $("#sourcePreview").innerHTML = `<div class="empty-state">O link desta fonte não é válido.</div>`;
    return;
  }

  $("#sourcePreview").innerHTML = `
    <div class="source-preview-actions">
      <a class="button secondary" href="${escapeHTML(safeUrl)}" target="_blank" rel="noopener noreferrer">Abrir site base</a>
      <button class="button secondary" data-action="syncSource" data-id="${source.id}" type="button">Sincronizar agora</button>
      <button class="button ghost" data-action="useSourceInNote" data-id="${source.id}" type="button">Usar na anotação</button>
      <button class="button ghost" data-action="editSource" data-id="${source.id}" type="button">Editar fonte</button>
      <button class="button ghost danger" data-action="deleteSource" data-id="${source.id}" type="button">Excluir fonte</button>
    </div>
    <iframe src="${escapeHTML(safeUrl)}" title="${escapeHTML(source.title)}" loading="lazy"></iframe>
    <p class="music-note">${escapeHTML(sourceSyncSummary(source))}. Alguns sites oficiais bloqueiam visualização ou sincronização dentro do app; se isso acontecer, cole o trecho no leitor interno abaixo.</p>
    <section class="source-reader">
      <div class="source-card-top">
        <div>
          <span class="tag">${escapeHTML(source.category || "Sem categoria")}</span>
          <strong>Texto e grifos salvos nesta fonte</strong>
        </div>
        <span class="tag">${source.pendingContent ? "Atualização disponível" : "Vinculado ao link"}</span>
      </div>
      ${
        source.pendingContent
          ? `<div class="sync-alert">
              <strong>O site parece ter mudado.</strong>
              <span>A versão nova foi importada, mas seus grifos atuais foram preservados. Aplique a atualização quando quiser substituir o texto do leitor.</span>
              <button class="mini-button" data-action="applySourceSync" data-id="${source.id}" type="button">Aplicar texto atualizado</button>
            </div>`
          : ""
      }
      <div class="highlight-toolbar" aria-label="Marca-texto do leitor da fonte">
        <button class="mini-button marker-yellow" data-reader-highlight="yellow" type="button">Amarelo</button>
        <button class="mini-button marker-green" data-reader-highlight="green" type="button">Verde</button>
        <button class="mini-button marker-blue" data-reader-highlight="blue" type="button">Azul</button>
        <label class="color-control">
          Cor
          <input id="readerHighlightColor" type="color" value="#fff59d" />
        </label>
        <button class="mini-button" data-reader-highlight="custom" type="button">Cor escolhida</button>
        <button class="mini-button marker-clear" data-reader-highlight="clear" type="button">Limpar</button>
      </div>
      <div id="activeSourceReader" class="note-editor law-editor" contenteditable="true" role="textbox" aria-multiline="true">${sanitizeNoteHTML(source.content || "")}</div>
      <p class="music-note">Edite ou cole aqui o texto da lei. Depois selecione trechos, aplique o marca-texto e salve os grifos da fonte.</p>
      <div class="inline-actions">
        <button class="button primary" data-action="saveSourceReader" data-id="${source.id}" type="button">Salvar grifos da fonte</button>
        <button class="button ghost danger" data-action="clearSourceContent" data-id="${source.id}" type="button">Limpar texto da fonte</button>
      </div>
    </section>
  `;
}

function renderNoteLibrary() {
  $("#noteLibrary").innerHTML = state.notes.length
    ? [...state.notes]
        .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))
        .map((note) => {
          const source = getSource(note.sourceId);
          return `
            <article class="note-card">
              <div class="note-card-top">
                <div>
                  <span class="tag">${escapeHTML(note.category)}</span>
                  <strong>${escapeHTML(note.title)}</strong>
                </div>
                <span class="tag">${formatDate((note.updatedAt || note.createdAt || todayISO()).slice(0, 10))}</span>
              </div>
              <div class="note-content">${sanitizeNoteHTML(note.content || "")}</div>
              <div class="flashcard-metrics">
                ${source ? `<span>Fonte: ${escapeHTML(source.title)}</span>` : `<span>Sem fonte vinculada</span>`}
              </div>
              <div class="inline-actions">
                <button class="mini-button" data-action="editNote" data-id="${note.id}" type="button">Editar</button>
                ${source ? `<button class="mini-button" data-action="selectSource" data-id="${source.id}" type="button">Abrir fonte</button>` : ""}
                <button class="mini-button bad" data-action="deleteNote" data-id="${note.id}" type="button">Excluir</button>
              </div>
            </article>
          `;
        })
        .join("")
    : `<div class="empty-state">Suas anotações com marca-texto aparecerão aqui.</div>`;
}

function applyHighlight(kind) {
  applyHighlightToEditor("#noteEditor", kind, "#noteHighlightColor");
}

function getRichEditorFromControl(control) {
  const selector = control.closest("[data-editor]")?.dataset.editor;
  const editor = selector ? $(selector) : null;
  if (editor) editor.focus();
  return editor;
}

function applyRichEditorCommand(control) {
  const editor = getRichEditorFromControl(control);
  if (!editor) return;
  const command = control.dataset.richCommand;
  if (command === "spacer") {
    document.execCommand("insertHTML", false, '<p style="margin-top: 0.85em; margin-bottom: 0.85em;"><br></p>');
    return;
  }
  if (command === "insertParagraph") {
    document.execCommand("formatBlock", false, "p");
    return;
  }
  document.execCommand(command, false, null);
}

function applyRichEditorHighlight(control) {
  const editor = getRichEditorFromControl(control);
  if (!editor) return;
  const colors = { red: "#fecaca", yellow: "#fff59d", green: "#bbf7d0", blue: "#bfdbfe" };
  document.execCommand("backColor", false, colors[control.dataset.richHighlight] || colors.yellow);
}

function applyRichEditorColor(control) {
  const editor = getRichEditorFromControl(control);
  if (!editor) return;
  const color = $(control.dataset.richColor)?.value || "#0f172a";
  document.execCommand("foreColor", false, color);
}

function applyRichEditorPresetColor(control) {
  const editor = getRichEditorFromControl(control);
  if (!editor) return;
  const colors = {
    red: "#dc2626",
    green: "#15803d",
    yellow: "#ca8a04",
    blue: "#2563eb",
    original: "#263341",
  };
  document.execCommand("foreColor", false, colors[control.dataset.richPresetColor] || colors.original);
}

function isSafeImageSource(value) {
  const source = String(value || "").trim();
  return /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=]+$/i.test(source) || Boolean(getSafeExternalUrl(source));
}

function cssColorToRGB(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s*!important\s*$/i, "");
  if (normalized === "black") return { r: 0, g: 0, b: 0 };
  if (normalized === "white") return { r: 255, g: 255, b: 255 };
  const hex = normalized.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const raw = hex[1].length === 3 ? hex[1].split("").map((char) => char + char).join("") : hex[1];
    return {
      r: Number.parseInt(raw.slice(0, 2), 16),
      g: Number.parseInt(raw.slice(2, 4), 16),
      b: Number.parseInt(raw.slice(4, 6), 16),
    };
  }
  const rgb = normalized.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (rgb) {
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) };
  }
  return null;
}

function isDarkInlineColor(value) {
  const rgb = cssColorToRGB(value);
  if (!rgb) return false;
  return rgb.r * 0.299 + rgb.g * 0.587 + rgb.b * 0.114 < 92;
}

function isWhiteInlineBackground(value) {
  const rgb = cssColorToRGB(value);
  if (!rgb) return false;
  return rgb.r > 244 && rgb.g > 244 && rgb.b > 244;
}

function normalizeSafeStylePart(part) {
  const match = /^([a-z-]+)\s*:\s*(.+)$/i.exec(part);
  if (!match) return "";
  const property = match[1].toLowerCase();
  const value = match[2].trim();
  const allowed = /^(background|background-color|border|border-color|border-collapse|border-spacing|border-style|border-width|color|font-family|font-size|font-weight|font-style|height|line-height|margin|margin-top|margin-right|margin-bottom|margin-left|padding|padding-top|padding-right|padding-bottom|padding-left|text-decoration|text-align|text-indent|vertical-align|width)$/i;
  if (!allowed.test(property)) return "";
  if (property === "color" && isDarkInlineColor(value)) return "color: #263341";
  if ((property === "background" || property === "background-color") && isWhiteInlineBackground(value)) return `${property}: transparent`;
  return `${property}: ${value}`;
}

function applyHighlightToEditor(editorSelector, kind, colorSelector) {
  const colors = { yellow: "#fff59d", green: "#bbf7d0", blue: "#bfdbfe" };
  const editor = $(editorSelector);
  if (!editor) return;
  editor.focus();
  if (kind === "clear") {
    document.execCommand("removeFormat", false, null);
    return;
  }
  const customColor = $(colorSelector)?.value;
  document.execCommand("backColor", false, kind === "custom" && customColor ? customColor : colors[kind] || colors.yellow);
}

function sanitizeNoteHTML(html) {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = html || "";
  wrapper.querySelectorAll("script, style, iframe, object, embed, link, meta").forEach((element) => element.remove());
  wrapper.querySelectorAll("*").forEach((element) => {
    Array.from(element.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on")) element.removeAttribute(attribute.name);
      if (name === "href" || name === "srcset" || name === "formaction") element.removeAttribute(attribute.name);
      if (name === "src") {
        const tagName = element.tagName.toLowerCase();
        if (tagName === "img" && isSafeImageSource(attribute.value)) {
          element.setAttribute(attribute.name, attribute.value.trim());
        } else {
          element.removeAttribute(attribute.name);
        }
      }
      if (name === "style") {
        const safeStyle = attribute.value
          .split(";")
          .map((part) => part.trim())
          .map(normalizeSafeStylePart)
          .filter(Boolean)
          .join("; ");
        if (safeStyle) {
          element.setAttribute("style", safeStyle);
        } else {
          element.removeAttribute(attribute.name);
        }
      }
    });
  });
  // Imagens guardadas à parte (IndexedDB/Storage): fica só o id; o src é preenchido ao exibir.
  wrapper.querySelectorAll("img[data-img-id]").forEach((img) => {
    const id = typeof erroSafeId === "function" ? erroSafeId(img.getAttribute("data-img-id")) : "";
    if (id) img.setAttribute("data-img-id", id);
    else img.removeAttribute("data-img-id");
  });
  return wrapper.innerHTML;
}

function normalizeCaseCourtValue(value) {
  return ["STJ", "STF"].includes(value) ? value : "STJ";
}

function updateCaseCourtFormLabel() {
  const label = $("#caseCourtLabel");
  if (!label) return;
  const selectedCourt = normalizeCaseCourtValue($("#caseCourtSelect")?.value || state.ui.activeCaseEditCourt || state.ui.caseFormCourt || state.ui.caseCourt);
  label.textContent = state.ui.activeCaseEditId ? `Editando ${selectedCourt}` : `Salvar em ${selectedCourt}`;
}

function renderCases() {
  const court = normalizeCaseCourtValue(state.ui.caseCourt);
  const scope = state.ui.caseSearchScope === "all" ? "all" : "current";
  state.ui.caseCourt = court;
  state.ui.caseSearchScope = scope;
  estruturaSanitizeJuris();

  $$(".segment[data-case-tab]").forEach((button) => {
    const active = scope === "current" && button.dataset.caseTab === court;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  $$("[data-case-search-scope]").forEach((button) => {
    const active = button.dataset.caseSearchScope === scope;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });

  updateCaseCourtFormLabel();
  $("#caseListScopeLabel").textContent = scope === "all" ? "Todos os tribunais" : "Só este tribunal";
  $("#caseListTitle").textContent = scope === "all" ? "STJ + STF" : court;
  populateCaseFilterSelectors();

  const allItems =
    scope === "all"
      ? ["STJ", "STF"].flatMap((courtName) => (state.cases[courtName] || []).map((item) => ({ item, court: courtName })))
      : (state.cases[court] || []).map((item) => ({ item, court }));
  // A busca vale para o menu (contagens) e para a lista; matéria/assunto só para a lista.
  const searched = allItems.filter(({ item, court: itemCourt }) => caseMatchesSearch(item, itemCourt));
  estruturaUI.casesSearched = searched.map(({ item }) => item);
  const items = searched
    .filter(({ item }) => estruturaScopeOk(item, state.ui.caseSubjectFilter, state.ui.caseTopicFilter, state.subjects, state.topics))
    .sort((a, b) => String(b.item.date || "").localeCompare(String(a.item.date || "")));
  const summary = $("#caseFilterSummary");
  if (summary) {
    const otherCourt = court === "STJ" ? "STF" : "STJ";
    const otherCount = scope === "all" ? 0 : (state.cases[otherCourt] || []).length;
    summary.textContent =
      caseFilterSummary(items.length, allItems.length, scope === "all" ? "STJ + STF" : court) +
      (otherCount ? ` Há mais ${otherCount} no ${otherCourt}: use "Todos".` : "");
  }
  updateCaseFormMode();
  $("#caseList").innerHTML = estruturaCaseListHTML(items, allItems.length);
  renderLegalMaterials();
}

function normalizeSearchText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Busca de texto da aba (não olha matéria/assunto: isso é o menu). */
function caseMatchesSearch(item, court = state.ui.caseCourt) {
  const topic = getTopic(item.topicId);
  const subject = getSubject(getEntrySubjectId(item));
  const search = normalizeSearchText(state.ui.caseSearch);
  if (!search) return true;

  const haystack = normalizeSearchText(
    [
      item.title,
      item.theme,
      richTextToPlain(item.summary),
      item.source,
      court,
      topic?.name,
      subject?.name,
      getEntryScopeLabel(item),
      normalizeHashtags(item.tags).map((tag) => `#${tag}`).join(" "),
    ].join(" ")
  );
  return haystack.includes(search);
}

function caseMatchesFilters(item, court = state.ui.caseCourt) {
  return caseMatchesSearch(item, court) && estruturaScopeOk(item, state.ui.caseSubjectFilter, state.ui.caseTopicFilter, state.subjects, state.topics);
}

function caseFilterSummary(resultCount, totalCount, court) {
  const filters = [
    state.ui.caseSearch ? "texto" : "",
    state.ui.caseSubjectFilter ? "matéria" : "",
    state.ui.caseTopicFilter ? "assunto" : "",
  ].filter(Boolean);
  const suffix = filters.length ? ` com filtro por ${filters.join(", ")}` : "";
  return `${resultCount} de ${totalCount} julgados em ${court}${suffix}.`;
}

function renderCaseTags(tags = []) {
  const normalized = normalizeHashtags(tags);
  return normalized.length
    ? `<div class="case-tags">${normalized.map((tag) => `<span class="hashtag">#${escapeHTML(tag)}</span>`).join("")}</div>`
    : "";
}

function updateCaseFormMode() {
  const editing = Boolean(state.ui.activeCaseEditId);
  const submit = $("#caseSubmitBtn");
  const cancel = $("#caseCancelEditBtn");
  if (submit) submit.textContent = editing ? "Salvar alterações" : "Salvar jurisprudência";
  if (cancel) cancel.classList.toggle("hidden", !editing);
  if ($("#caseModalTitle")) $("#caseModalTitle").textContent = editing ? "Editar jurisprudência" : "Nova jurisprudência";
}

function resetCaseForm(options = {}) {
  const nextCourt = normalizeCaseCourtValue(options.preserveCourt ? $("#caseCourtSelect")?.value || state.ui.caseFormCourt || state.ui.caseCourt : state.ui.caseCourt);
  $("#caseForm").reset();
  $("#caseSummaryEditor").innerHTML = "";
  $("#caseTags").value = "";
  $("#caseDate").value = todayISO();
  $("#caseCourtSelect").value = nextCourt;
  state.ui.caseFormCourt = nextCourt;
  state.ui.activeCaseEditId = "";
  state.ui.activeCaseEditCourt = "";
  updateCaseCourtFormLabel();
  updateCaseFormMode();
}

function fillCaseForm(item, court) {
  const selectedCourt = normalizeCaseCourtValue(court);
  state.ui.activeCaseEditId = item.id;
  state.ui.activeCaseEditCourt = selectedCourt;
  state.ui.caseFormCourt = selectedCourt;
  $("#caseTitle").value = item.title || "";
  $("#caseCourtSelect").value = selectedCourt;
  $("#caseSubject").value = getEntrySubjectId(item);
  syncScopedTopicSelect("#caseSubject", "#caseTopic");
  $("#caseTopic").value = item.topicId || "";
  $("#caseDate").value = item.date || todayISO();
  $("#caseTheme").value = item.theme || "";
  $("#caseSummaryEditor").innerHTML = renderRichText(item.summary || "");
  $("#caseTags").value = hashtagsToInput(item.tags || []);
  $("#caseSource").value = item.source || "";
  updateCaseCourtFormLabel();
  updateCaseFormMode();
}

function renderCaseCard(item, court) {
  const link = item.source
    ? `<a href="${escapeHTML(item.source)}" target="_blank" rel="noopener noreferrer">Fonte</a>`
    : "";
  return `
    <article class="case-card">
      <div class="case-meta">
        <span class="tag">${escapeHTML(court)}</span>
        <span class="tag">${formatDate(item.date)}</span>
        ${item.theme ? `<span class="tag">${escapeHTML(item.theme)}</span>` : ""}
      </div>
      <h3>${escapeHTML(item.title)}</h3>
      <div class="case-content rich-card-content">${renderRichText(item.summary)}</div>
      <div class="case-meta">
        ${getEntrySubjectId(item) || item.topicId ? `<span>${escapeHTML(getEntryScopeLabel(item))}</span>` : ""}
        ${link}
      </div>
      ${renderCaseTags(item.tags)}
      <div class="inline-actions">
        <button class="mini-button" data-estrutura="toFlash" data-kind="case" data-id="${item.id}" type="button">Virar flashcard</button>
        <button class="mini-button" data-action="editCase" data-court="${court}" data-id="${item.id}" type="button">Editar</button>
        <button class="mini-button bad" data-action="deleteCase" data-court="${court}" data-id="${item.id}" type="button">Excluir</button>
      </div>
    </article>
  `;
}

function legalMaterialTypeLabel(type) {
  if (type === "table") return "Tabela";
  if (type === "note") return "Anotação";
  if (type === "image") return "Imagem/foto";
  return "Lei";
}

function slugifyFileName(value, fallback = "material") {
  const clean = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean || fallback;
}

function parseLegalMaterialTable(content) {
  const raw = String(content || "");
  if (looksLikeHTML(raw)) {
    const documentHTML = new DOMParser().parseFromString(raw, "text/html");
    const table = documentHTML.querySelector("table");
    if (table) {
      return Array.from(table.rows)
        .map((row) => Array.from(row.cells).map((cell) => cell.textContent.replace(/\s+/g, " ").trim()))
        .filter((row) => row.some(Boolean));
    }
  }
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(splitLegalMaterialRow)
    .filter((row) => row.length > 1);
}

function legalMaterialTableToPlainText(content) {
  return parseLegalMaterialTable(content)
    .map((row) => row.join("\t"))
    .join("\n");
}

function legalMaterialTableToHTML(item) {
  if (looksLikeHTML(item.content)) {
    const documentHTML = new DOMParser().parseFromString(item.content, "text/html");
    const tables = Array.from(documentHTML.querySelectorAll("table"));
    if (tables.length) {
      return sanitizeNoteHTML(tables.map((table) => table.outerHTML).join(""));
    }
  }
  const rows = parseLegalMaterialTable(item.content);
  if (!rows.length) return `<p>${escapeHTML(item.content || "")}</p>`;
  const [header, ...body] = rows;
  const bodyRows = body.length ? body : [header.map(() => "")];
  return `
    <table>
      <thead>
        <tr>${header.map((cell) => `<th>${escapeHTML(cell)}</th>`).join("")}</tr>
      </thead>
      <tbody>
        ${bodyRows
          .map((row) => `<tr>${header.map((_, index) => `<td>${escapeHTML(row[index] || "")}</td>`).join("")}</tr>`)
          .join("")}
      </tbody>
    </table>
  `;
}

function escapeCSVCell(value) {
  const text = String(value ?? "");
  return /[",;\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function legalMaterialTableToCSV(content) {
  return parseLegalMaterialTable(content)
    .map((row) => row.map(escapeCSVCell).join(";"))
    .join("\n");
}

function htmlTableToPlainText(html) {
  const documentHTML = new DOMParser().parseFromString(String(html || ""), "text/html");
  const table = documentHTML.querySelector("table");
  if (!table) return "";
  return Array.from(table.rows)
    .map((row) =>
      Array.from(row.cells)
        .map((cell) => cell.textContent.replace(/\s+/g, " ").trim())
        .join("\t")
    )
    .filter(Boolean)
    .join("\n");
}

function extractTablesHTML(html) {
  const documentHTML = new DOMParser().parseFromString(String(html || ""), "text/html");
  const tables = Array.from(documentHTML.querySelectorAll("table"));
  return tables.length ? sanitizeNoteHTML(tables.map((table) => table.outerHTML).join("")) : "";
}

function normalizeTableDetectionText(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function looksLikeLegalArticleText(text) {
  const normalized = normalizeTableDetectionText(text);
  return (
    /\b(art\.?|artigo|arts\.?|lei|codigo|constituicao|caput|inciso|alineas?|paragrafo)\b/.test(normalized) ||
    /§+\s*\d*/.test(normalized) ||
    /\b(?:i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii|xiii|xiv|xv|xvi|xvii|xviii|xix|xx)\s*,\s*(?:i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/.test(normalized) ||
    /(^|\n)\s*(?:i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii|xiii|xiv|xv|xvi|xvii|xviii|xix|xx)\s*[-.)]/m.test(normalized)
  );
}

function splitPlainTableRow(line, separator) {
  const cells = String(line || "").split(separator).map((cell) => cell.trim());
  return separator === "|" ? cells.filter(Boolean) : cells;
}

function parsePlainTextTableRows(text) {
  const raw = String(text || "");
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const legalText = looksLikeLegalArticleText(raw);
  const candidates = [
    { separator: "\t", avoidLegal: false },
    { separator: "|", avoidLegal: false },
    { separator: ";", avoidLegal: true },
    { separator: ",", avoidLegal: true },
  ];

  for (const candidate of candidates) {
    if (candidate.avoidLegal && legalText) continue;
    const rows = lines
      .filter((line) => line.includes(candidate.separator))
      .map((line) => splitPlainTableRow(line, candidate.separator))
      .filter((row) => row.length > 1 && row.some(Boolean));
    if (rows.length < 2) continue;

    const counts = rows.map((row) => row.length);
    const dominantCount = counts
      .slice()
      .sort((a, b) => counts.filter((count) => count === b).length - counts.filter((count) => count === a).length)[0];
    const consistentRows = rows.filter((row) => row.length === dominantCount);
    if (dominantCount > 1 && consistentRows.length >= 2 && consistentRows.length / rows.length >= 0.75) {
      return consistentRows;
    }
  }

  return [];
}

function plainTextTableToHTML(text) {
  const rows = parsePlainTextTableRows(text);
  if (!rows.length) return "";
  const [header, ...body] = rows;
  return `
    <table>
      <thead>
        <tr>${header.map((cell) => `<th>${escapeHTML(cell)}</th>`).join("")}</tr>
      </thead>
      <tbody>
        ${body.map((row) => `<tr>${header.map((_, index) => `<td>${escapeHTML(row[index] || "")}</td>`).join("")}</tr>`).join("")}
      </tbody>
    </table>
  `;
}

function insertHTMLIntoEditor(editor, html) {
  if (!editor) return;
  editor.focus();
  document.execCommand("insertHTML", false, html);
}

function getLegalMaterial(id) {
  return state.legalMaterials.find((item) => item.id === id);
}

/** Id da imagem guardada à parte (content = "ymimg:ID"), ou "". */
function getLegalImageId(item) {
  const match = /^ymimg:([\w-]+)$/.exec(String(item?.content || "").trim());
  return match ? match[1] : "";
}

/** <img> de um arquivo colado/escolhido: guardado à parte (IndexedDB e nuvem); se o navegador não guardar, vai embutido. */
async function documentImageHTML(file) {
  const alt = escapeHTML(file.name || "Imagem");
  try {
    const stored = await docImgStoreFile(file);
    if (stored.stored) return `<img data-img-id="${stored.id}" alt="${alt}" />`;
    const embedded = await erroBlobToDataURL(stored.blob);
    if (embedded) return `<img src="${escapeHTML(embedded)}" alt="${alt}" />`;
  } catch {
    // cai no jeito antigo abaixo (que também avisa se a imagem for grande demais)
  }
  const dataUrl = await readImageFileAsDataURL(file);
  return `<img src="${escapeHTML(dataUrl)}" alt="${alt}" />`;
}

function getLegalImageSource(item) {
  const content = String(item?.content || "").trim();
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(content)) return content;
  return getSafeExternalUrl(content);
}

function getLegalImageExtension(src) {
  const type = /^data:image\/([^;]+)/i.exec(String(src || ""))?.[1] || "png";
  if (type === "jpeg") return "jpg";
  return type.replace(/[^a-z0-9]/gi, "") || "png";
}

function dataURLToBlob(dataUrl) {
  const [header, payload = ""] = String(dataUrl || "").split(",");
  const mime = /data:([^;]+)/i.exec(header)?.[1] || "application/octet-stream";
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mime });
}

function readImageFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith("image/")) {
      reject(new Error("Arquivo de imagem inválido."));
      return;
    }
    if (file.size > LEGAL_IMAGE_MAX_BYTES) {
      reject(new Error("Imagem muito grande. Use uma imagem de até 2,5 MB."));
      return;
    }
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result || "")));
    reader.addEventListener("error", () => reject(new Error("Não foi possível ler a imagem.")));
    reader.readAsDataURL(file);
  });
}

async function setLegalMaterialImageFromFile(file) {
  try {
    const html = await documentImageHTML(file);
    const id = /data-img-id="([\w-]+)"/.exec(html)?.[1] || "";
    $("#legalMaterialType").value = "image";
    if (!$("#legalMaterialTitle").value.trim()) {
      $("#legalMaterialTitle").value = file.name?.replace(/\.[^.]+$/, "") || "Imagem";
    }
    $("#legalMaterialContent").value = id ? `ymimg:${id}` : /src="([^"]+)"/.exec(html)?.[1].replace(/&amp;/g, "&") || "";
    $("#legalMaterialContentEditor").innerHTML = html;
    showToast("Imagem carregada. Salve o material para guardar.");
  } catch (error) {
    showToast(error.message || "Não foi possível carregar a imagem.");
  }
}

function legalMaterialContentForEditor(content, type) {
  const raw = String(content || "").trim();
  if (!raw) return "";
  if (type === "image") {
    const imageId = getLegalImageId({ content: raw });
    if (imageId) return `<img data-img-id="${imageId}" alt="Imagem" />`;
    const src = getLegalImageSource({ content: raw });
    return src ? `<img src="${escapeHTML(src)}" alt="Imagem" />` : "";
  }
  if (type === "table") {
    return looksLikeHTML(raw) ? sanitizeNoteHTML(raw) : legalMaterialTableToHTML({ content: raw });
  }
  return renderRichText(raw);
}

function getLegalMaterialFormContent(type) {
  const editor = $("#legalMaterialContentEditor");
  if (type === "image") {
    const image = editor?.querySelector("img");
    const imageId = erroSafeId(image?.getAttribute("data-img-id"));
    if (imageId) return `ymimg:${imageId}`;
    const imageSource = image?.getAttribute("src") || $("#legalMaterialContent").value.trim();
    return imageSource.trim();
  }
  const html = sanitizeNoteHTML(editor?.innerHTML.trim() || "");
  $("#legalMaterialContent").value = html;
  return html;
}

function resetLegalMaterialForm({ clearEdit = true } = {}) {
  if (clearEdit) state.ui.activeLegalMaterialEditId = "";
  $("#legalMaterialForm").reset();
  $("#legalMaterialContent").value = "";
  $("#legalMaterialContentEditor").innerHTML = "";
  updateLegalMaterialFormMode();
}

function updateLegalMaterialFormMode() {
  const isEditing = Boolean(state.ui.activeLegalMaterialEditId);
  const submitButton = $("#legalMaterialSubmitBtn");
  const cancelButton = $("#legalMaterialCancelEditBtn");
  if (submitButton) submitButton.textContent = isEditing ? "Salvar edição" : "Salvar material";
  if (cancelButton) cancelButton.classList.toggle("hidden", !isEditing);
  if ($("#legalMaterialModalTitle")) $("#legalMaterialModalTitle").textContent = isEditing ? "Editar material" : "Adicionar lei, tabela, anotação ou imagem";
}

function fillLegalMaterialForm(item) {
  if (!item) return;
  state.ui.activeLegalMaterialEditId = item.id;
  $("#legalMaterialType").value = item.type || "law";
  $("#legalMaterialSubject").value = getEntrySubjectId(item) || "";
  syncScopedTopicSelect("#legalMaterialSubject", "#legalMaterialTopic");
  $("#legalMaterialTopic").value = item.topicId || "";
  $("#legalMaterialTitle").value = item.title || "";
  $("#legalMaterialReference").value = item.reference || "";
  $("#legalMaterialSource").value = item.source || "";
  $("#legalMaterialContent").value = item.content || "";
  $("#legalMaterialContentEditor").innerHTML = legalMaterialContentForEditor(item.content || "", item.type || "law");
  updateLegalMaterialFormMode();
}

function insertTextIntoTextarea(textarea, text) {
  const start = typeof textarea.selectionStart === "number" ? textarea.selectionStart : textarea.value.length;
  const end = typeof textarea.selectionEnd === "number" ? textarea.selectionEnd : textarea.value.length;
  textarea.value = `${textarea.value.slice(0, start)}${text}${textarea.value.slice(end)}`;
  const nextPosition = start + text.length;
  textarea.selectionStart = nextPosition;
  textarea.selectionEnd = nextPosition;
}

async function handleRichDocumentPaste(event, options = {}) {
  const clipboard = event.clipboardData;
  if (!clipboard) return;
  const editor = options.editorElement || $(options.editorSelector);
  const imageItem = Array.from(clipboard.items || []).find((item) => item.kind === "file" && item.type.startsWith("image/"));
  if (imageItem) {
    const file = imageItem.getAsFile();
    if (!file) return;
    event.preventDefault();
    if (options.legalMaterialMode) {
      await setLegalMaterialImageFromFile(file);
      return;
    }
    try {
      insertHTMLIntoEditor(editor, await documentImageHTML(file));
      showToast("Imagem colada no documento.");
    } catch (error) {
      showToast(error.message || "Não foi possível colar a imagem.");
    }
    return;
  }

  const html = clipboard.getData("text/html");
  const tableHTML = extractTablesHTML(html);
  if (tableHTML) {
    event.preventDefault();
    if (options.legalMaterialMode) $("#legalMaterialType").value = "table";
    insertHTMLIntoEditor(editor, tableHTML);
    showToast(options.legalMaterialMode ? "Tabela colada como documento editável." : "Tabela colada na jurisprudência.");
    return;
  }

  const plainText = clipboard.getData("text/plain");
  const plainTableHTML = plainTextTableToHTML(plainText);
  if (plainTableHTML) {
    event.preventDefault();
    if (options.legalMaterialMode) $("#legalMaterialType").value = "table";
    insertHTMLIntoEditor(editor, plainTableHTML);
    showToast(options.legalMaterialMode ? "Tabela em texto convertida para tabela editável." : "Tabela em texto convertida na jurisprudência.");
  }
}

async function handleLegalMaterialContentPaste(event) {
  await handleRichDocumentPaste(event, { editorSelector: "#legalMaterialContentEditor", legalMaterialMode: true });
}

async function handleCaseSummaryPaste(event) {
  await handleRichDocumentPaste(event, { editorSelector: "#caseSummaryEditor" });
}

function bindRichPasteGuards() {
  [
    ["#legalMaterialContentEditor", { legalMaterialMode: true }],
    ["#caseSummaryEditor", {}],
    ["#flashcardFrontEditor", {}],
    ["#flashcardBackEditor", {}],
    ["#sourceContentEditor", {}],
    ["#noteEditor", {}],
  ].forEach(([selector, options]) => {
    const editor = $(selector);
    if (!editor) return;
    editor.addEventListener("paste", (event) => {
      handleRichDocumentPaste(event, { ...options, editorSelector: selector });
    });
  });

  document.addEventListener("paste", (event) => {
    const reader = event.target?.closest?.("#activeSourceReader");
    if (reader) handleRichDocumentPaste(event, { editorElement: reader });
  });
}

function getDraftInputValue(selector) {
  return $(selector)?.value || "";
}

function getDraftEditorHTML(selector) {
  return sanitizeNoteHTML($(selector)?.innerHTML.trim() || "");
}

function draftHasContent(draft) {
  const ignoredKeys = new Set(["activeId", "type", "subjectId", "topicId", "court", "date", "priority", "difficulty", "autoSync", "sourceId"]);
  return Object.entries(draft || {}).some(([key, value]) => {
    if (ignoredKeys.has(key)) return false;
    if (typeof value !== "string") return Boolean(value);
    return richTextHasContent(value) || value.trim().length > 0;
  });
}

function collectUnsavedFormDrafts() {
  const drafts = {};
  const legalMaterial = {
    activeId: state.ui.activeLegalMaterialEditId || "",
    type: getDraftInputValue("#legalMaterialType"),
    subjectId: getDraftInputValue("#legalMaterialSubject"),
    topicId: getDraftInputValue("#legalMaterialTopic"),
    title: getDraftInputValue("#legalMaterialTitle"),
    reference: getDraftInputValue("#legalMaterialReference"),
    source: getDraftInputValue("#legalMaterialSource"),
    content: getDraftEditorHTML("#legalMaterialContentEditor"),
  };
  if (draftHasContent(legalMaterial)) drafts.legalMaterial = legalMaterial;

  const caseDraft = {
    activeId: state.ui.activeCaseEditId || "",
    court: getDraftInputValue("#caseCourtSelect") || state.ui.activeCaseEditCourt || state.ui.caseCourt || "STJ",
    title: getDraftInputValue("#caseTitle"),
    subjectId: getDraftInputValue("#caseSubject"),
    topicId: getDraftInputValue("#caseTopic"),
    date: getDraftInputValue("#caseDate"),
    theme: getDraftInputValue("#caseTheme"),
    tags: getDraftInputValue("#caseTags"),
    source: getDraftInputValue("#caseSource"),
    content: getDraftEditorHTML("#caseSummaryEditor"),
  };
  if (draftHasContent(caseDraft)) drafts.case = caseDraft;

  const flashcard = {
    activeId: state.ui.activeFlashcardEditId || "",
    subjectId: getDraftInputValue("#flashcardSubject"),
    topicId: getDraftInputValue("#flashcardTopic"),
    priority: getDraftInputValue("#flashcardPriority"),
    difficulty: getDraftInputValue("#flashcardDifficulty"),
    front: getDraftEditorHTML("#flashcardFrontEditor"),
    back: getDraftEditorHTML("#flashcardBackEditor"),
  };
  if (draftHasContent(flashcard)) drafts.flashcard = flashcard;

  const source = {
    activeId: state.ui.activeSourceEditId || "",
    title: getDraftInputValue("#sourceTitle"),
    url: getDraftInputValue("#sourceUrl"),
    category: getDraftInputValue("#sourceCategorySelect") || getDraftInputValue("#sourceCategoryNew"),
    autoSync: Boolean($("#sourceAutoSync")?.checked),
    content: getDraftEditorHTML("#sourceContentEditor"),
  };
  if (draftHasContent(source)) drafts.source = source;

  const note = {
    activeId: state.ui.activeNoteId || "",
    title: getDraftInputValue("#noteTitle"),
    category: getDraftInputValue("#noteCategorySelect") || getDraftInputValue("#noteCategoryNew"),
    sourceId: getDraftInputValue("#noteSource"),
    content: getDraftEditorHTML("#noteEditor"),
  };
  if (draftHasContent(note)) drafts.note = note;

  return { updatedAt: new Date().toISOString(), drafts };
}

function writeUnsavedFormDrafts() {
  if (restoringFormDraft || !state.profile?.id || !isProfileAuthenticated()) return;
  const payload = collectUnsavedFormDrafts();
  const key = formDraftStorageKey();
  if (!Object.keys(payload.drafts).length) {
    try {
      localStorage.removeItem(key);
    } catch {}
    return;
  }
  safeStorageSet(localStorage, key, JSON.stringify(payload));
}

function saveUnsavedFormDrafts() {
  if (restoringFormDraft) return;
  window.clearTimeout(formDraftTimer);
  formDraftTimer = window.setTimeout(writeUnsavedFormDrafts, FORM_DRAFT_DEBOUNCE_MS);
}

function readUnsavedFormDrafts() {
  try {
    const raw = localStorage.getItem(formDraftStorageKey());
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clearFormDraft(section) {
  const payload = readUnsavedFormDrafts();
  if (!payload?.drafts) return;
  delete payload.drafts[section];
  try {
    if (Object.keys(payload.drafts).length) localStorage.setItem(formDraftStorageKey(), JSON.stringify(payload));
    else localStorage.removeItem(formDraftStorageKey());
  } catch {}
}

function restoreDraftField(selector, value) {
  const element = $(selector);
  if (element && value) element.value = value;
}

function restoreDraftEditor(selector, html) {
  const editor = $(selector);
  if (editor && richTextHasContent(html || "") && !richTextHasContent(editor.innerHTML || "")) {
    editor.innerHTML = sanitizeNoteHTML(html);
  }
}

function restoreUnsavedFormDrafts() {
  if (restoringFormDraft || !state.profile?.id || !isProfileAuthenticated()) return;
  const payload = readUnsavedFormDrafts();
  if (!payload?.drafts || !Object.keys(payload.drafts).length) return;
  restoringFormDraft = true;
  try {
    const legal = payload.drafts.legalMaterial;
    if (legal) {
      restoreDraftField("#legalMaterialType", legal.type);
      restoreDraftField("#legalMaterialSubject", legal.subjectId);
      syncScopedTopicSelect("#legalMaterialSubject", "#legalMaterialTopic");
      restoreDraftField("#legalMaterialTopic", legal.topicId);
      restoreDraftField("#legalMaterialTitle", legal.title);
      restoreDraftField("#legalMaterialReference", legal.reference);
      restoreDraftField("#legalMaterialSource", legal.source);
      restoreDraftEditor("#legalMaterialContentEditor", legal.content);
    }

    const caseDraft = payload.drafts.case;
    if (caseDraft) {
      state.ui.caseFormCourt = normalizeCaseCourtValue(caseDraft.court || state.ui.caseCourt);
      restoreDraftField("#caseCourtSelect", normalizeCaseCourtValue(caseDraft.court || state.ui.caseCourt));
      restoreDraftField("#caseTitle", caseDraft.title);
      restoreDraftField("#caseSubject", caseDraft.subjectId);
      syncScopedTopicSelect("#caseSubject", "#caseTopic");
      restoreDraftField("#caseTopic", caseDraft.topicId);
      restoreDraftField("#caseDate", caseDraft.date);
      restoreDraftField("#caseTheme", caseDraft.theme);
      restoreDraftField("#caseTags", caseDraft.tags);
      restoreDraftField("#caseSource", caseDraft.source);
      restoreDraftEditor("#caseSummaryEditor", caseDraft.content);
      updateCaseCourtFormLabel();
    }

    const flashcard = payload.drafts.flashcard;
    if (flashcard) {
      restoreDraftField("#flashcardSubject", flashcard.subjectId);
      syncScopedTopicSelect("#flashcardSubject", "#flashcardTopic");
      restoreDraftField("#flashcardTopic", flashcard.topicId);
      restoreDraftField("#flashcardPriority", flashcard.priority);
      restoreDraftField("#flashcardDifficulty", flashcard.difficulty);
      restoreDraftEditor("#flashcardFrontEditor", flashcard.front);
      restoreDraftEditor("#flashcardBackEditor", flashcard.back);
    }

    const source = payload.drafts.source;
    if (source) {
      restoreDraftField("#sourceTitle", source.title);
      restoreDraftField("#sourceUrl", source.url);
      if (source.category && !$("#sourceCategorySelect")?.value) setCategoryFields("source", source.category);
      if ($("#sourceAutoSync")) $("#sourceAutoSync").checked = Boolean(source.autoSync);
      restoreDraftEditor("#sourceContentEditor", source.content);
    }

    const note = payload.drafts.note;
    if (note) {
      restoreDraftField("#noteTitle", note.title);
      if (note.category && !$("#noteCategorySelect")?.value) setCategoryFields("note", note.category);
      restoreDraftField("#noteSource", note.sourceId);
      restoreDraftEditor("#noteEditor", note.content);
    }
  } finally {
    restoringFormDraft = false;
  }
  if (!draftRestoreNoticeShown) {
    draftRestoreNoticeShown = true;
    showToast("Rascunho local recuperado. Confira e salve para guardar definitivamente.");
  }
}

function persistBeforePageExit() {
  syncTimerWithClock({ renderUpdates: false, writeCheckpoint: false });
  writeUnsavedFormDrafts();
  if (!isProfileAuthenticated()) return;
  writePomodoroCheckpoint();
  saveState({ syncRemote: false });
  if (isRemoteSessionActive()) {
    clearTimeout(remoteStore.saveTimer);
    remoteStore.saveTimer = null;
    saveRemoteStateNow({ silent: true });
  }
}

function bindUnsavedDraftTracking() {
  ["#legalMaterialForm", "#caseForm", "#flashcardForm", "#sourceForm", "#noteForm"].forEach((selector) => {
    const form = $(selector);
    if (!form) return;
    form.addEventListener("input", saveUnsavedFormDrafts);
    form.addEventListener("change", saveUnsavedFormDrafts);
    form.addEventListener("paste", () => window.setTimeout(saveUnsavedFormDrafts, 0));
  });
  window.addEventListener("beforeunload", persistBeforePageExit);
  window.addEventListener("pagehide", persistBeforePageExit);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      persistBeforePageExit();
      return;
    }
    syncTimerWithClock({ renderUpdates: true });
    refreshFromRemote();
  });
  window.addEventListener("online", () => refreshFromRemote({ force: true }));
  window.setInterval(() => {
    if (document.visibilityState === "visible") refreshFromRemote();
  }, 90000);
}

async function writeClipboardWithHTML(html, text) {
  if (navigator.clipboard?.write && window.ClipboardItem) {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      }),
    ]);
    return;
  }
  await navigator.clipboard.writeText(text);
}

function downloadBlobFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function copyLegalMaterial(id, mode = "rich") {
  const item = getLegalMaterial(id);
  if (!item) return;
  try {
    if (item.type === "table") {
      const text = legalMaterialTableToPlainText(item.content) || item.content;
      const html = legalMaterialTableToHTML(item);
      if (mode === "text") {
        await navigator.clipboard.writeText(text);
        showToast("Tabela copiada como texto.");
      } else {
        await writeClipboardWithHTML(html, text);
        showToast("Tabela copiada para colar no Word ou editor.");
      }
      return;
    }

    if (item.type === "image") {
      const imageId = getLegalImageId(item);
      let src = getLegalImageSource(item);
      if (imageId) {
        const blob = await erroImgGet(imageId);
        src = blob ? await erroBlobToDataURL(blob) : "";
      }
      if (!src) {
        showToast("Imagem sem arquivo válido.");
        return;
      }
      const html = `<img src="${escapeHTML(src)}" alt="${escapeHTML(item.title)}">`;
      await writeClipboardWithHTML(html, item.title || "Imagem");
      showToast("Imagem copiada para colar no Word ou editor.");
      return;
    }

    await writeClipboardWithHTML(renderRichText(item.content || ""), richTextToPlain(item.content || ""));
    showToast("Documento copiado com formatação.");
  } catch {
    showToast("Não foi possível copiar. Selecione o conteúdo manualmente.");
  }
}

async function downloadLegalMaterial(id) {
  const item = getLegalMaterial(id);
  if (!item) return;
  const baseName = slugifyFileName(item.title, "material");

  if (item.type === "table") {
    const csv = legalMaterialTableToCSV(item.content) || item.content || "";
    downloadBlobFile(new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" }), `${baseName}.csv`);
    showToast("Tabela exportada em CSV.");
    return;
  }

  if (item.type === "image") {
    const imageId = getLegalImageId(item);
    if (imageId) {
      const blob = await erroImgGet(imageId);
      if (!blob) {
        showToast("Imagem indisponível agora (precisa de internet e de login).");
        return;
      }
      const extension = /jpe?g/.test(blob.type) ? "jpg" : /png/.test(blob.type) ? "png" : "webp";
      downloadBlobFile(blob, `${baseName}.${extension}`);
      showToast("Imagem baixada.");
      return;
    }
    const src = getLegalImageSource(item);
    if (!src) {
      showToast("Imagem sem arquivo válido.");
      return;
    }
    if (src.startsWith("data:image/")) {
      const blob = dataURLToBlob(src);
      downloadBlobFile(blob, `${baseName}.${getLegalImageExtension(src)}`);
      showToast("Imagem baixada.");
      return;
    }
    const anchor = document.createElement("a");
    anchor.href = src;
    anchor.download = `${baseName}.${getLegalImageExtension(src)}`;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.click();
    showToast("Imagem aberta para download.");
    return;
  }

  downloadBlobFile(new Blob([richTextToPlain(item.content || "")], { type: "text/plain;charset=utf-8" }), `${baseName}.txt`);
  showToast("Texto exportado.");
}

/** Busca de texto de leis e tabelas (não olha matéria/assunto/tipo: isso é o menu e os botões de tipo). */
function legalMaterialMatchesSearch(item) {
  const topic = getTopic(item.topicId);
  const subject = getSubject(getEntrySubjectId(item));
  const search = normalizeSearchText(state.ui.legalMaterialSearch);
  if (!search) return true;

  const haystack = normalizeSearchText(
    [
      legalMaterialTypeLabel(item.type),
      item.title,
      item.reference,
      item.type === "image" ? "" : richTextToPlain(item.content),
      item.source,
      topic?.name,
      subject?.name,
      getEntryScopeLabel(item),
    ].join(" ")
  );
  return haystack.includes(search);
}

function legalMaterialMatchesFilters(item) {
  return (
    legalMaterialMatchesSearch(item) &&
    estruturaMaterialTypeOk(item) &&
    estruturaScopeOk(item, state.ui.legalMaterialSubjectFilter, state.ui.legalMaterialTopicFilter, state.subjects, state.topics)
  );
}

function renderLegalMaterials() {
  const list = $("#legalMaterialList");
  if (!list) return;
  populateLegalMaterialFilterSelectors();
  updateLegalMaterialFormMode();

  const allItems = Array.isArray(state.legalMaterials) ? [...state.legalMaterials] : [];
  const searched = allItems.filter(legalMaterialMatchesSearch);
  estruturaUI.materialsSearched = searched;
  const items = allItems
    .filter(legalMaterialMatchesFilters)
    .sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")));
  const filters = [
    state.ui.legalMaterialSearch ? "texto" : "",
    state.ui.legalMaterialSubjectFilter ? "matéria" : "",
    state.ui.legalMaterialTopicFilter ? "assunto" : "",
    estruturaUI.materialType !== "all" ? "tipo" : "",
  ].filter(Boolean);
  const suffix = filters.length ? ` com filtro por ${filters.join(", ")}` : "";
  const summary = $("#legalMaterialSummary");
  if (summary) summary.textContent = `${items.length} de ${allItems.length} materiais${suffix}.`;
  const filterSummary = $("#legalMaterialFilterSummary");
  if (filterSummary) filterSummary.textContent = `${items.length} de ${allItems.length} leis, tabelas, anotações e imagens${suffix}.`;

  list.innerHTML = estruturaMaterialListHTML(items, allItems.length);
  estruturaRenderJuris();
}

function renderLegalMaterialGroups(items) {
  const groups = [
    ["law", "Leis"],
    ["table", "Tabelas"],
    ["note", "Anotações"],
    ["image", "Imagens"],
  ];
  return groups
    .map(([type, title]) => {
      const groupItems = items.filter((item) => item.type === type);
      if (!groupItems.length) return "";
      return `
        <section class="legal-material-group" aria-label="${escapeHTML(title)}">
          <div class="legal-material-group-title">
            <span class="tag">${escapeHTML(title)}</span>
            <span>${groupItems.length} ${groupItems.length === 1 ? "item" : "itens"}</span>
          </div>
          ${groupItems.map(renderLegalMaterialCard).join("")}
        </section>
      `;
    })
    .join("");
}

function renderLegalMaterialCard(item) {
  const safeSource = getSafeExternalUrl(item.source);
  const topicLabel = getEntrySubjectId(item) || item.topicId ? getEntryScopeLabel(item) : "";
  const copyLabel = item.type === "table" ? "Copiar tabela" : item.type === "image" ? "Copiar foto" : item.type === "note" ? "Copiar anotação" : "Copiar documento";
  const downloadLabel = item.type === "table" ? "Baixar CSV" : item.type === "image" ? "Baixar foto" : item.type === "note" ? "Baixar anotação" : "Baixar TXT";
  return `
    <article class="legal-material-card">
      <div class="legal-material-card-top">
        <div>
          <div class="case-meta">
            <span class="tag">${legalMaterialTypeLabel(item.type)}</span>
            ${item.reference ? `<span class="tag">${escapeHTML(item.reference)}</span>` : ""}
          </div>
          <h3>${escapeHTML(item.title)}</h3>
        </div>
        <div class="inline-actions">
          <button class="mini-button" data-action="copyLegalMaterial" data-id="${item.id}" type="button">${copyLabel}</button>
          ${item.type === "table" ? `<button class="mini-button" data-action="copyLegalMaterialText" data-id="${item.id}" type="button">Copiar texto</button>` : ""}
          <button class="mini-button" data-action="downloadLegalMaterial" data-id="${item.id}" type="button">${downloadLabel}</button>
          ${item.type === "image" ? "" : `<button class="mini-button" data-estrutura="toFlash" data-kind="material" data-id="${item.id}" type="button">Virar flashcard</button>`}
          <button class="mini-button" data-action="editLegalMaterial" data-id="${item.id}" type="button">Editar</button>
          <button class="mini-button bad" data-action="deleteLegalMaterial" data-id="${item.id}" type="button">Excluir</button>
        </div>
      </div>
      ${renderLegalMaterialBody(item)}
      <div class="case-meta">
        ${topicLabel ? `<span>${escapeHTML(topicLabel)}</span>` : ""}
        ${safeSource ? `<a href="${escapeHTML(safeSource)}" target="_blank" rel="noopener noreferrer">Fonte</a>` : ""}
      </div>
    </article>
  `;
}

function renderLegalMaterialBody(item) {
  const content = String(item.content || "").trim();
  if (!content) return `<p class="legal-material-content">Sem conteúdo registrado.</p>`;
  if (item.type === "table") return renderLegalMaterialTable(content);
  if (item.type === "image") return renderLegalMaterialImage(item);
  return `<div class="legal-material-content rich-card-content">${renderRichText(content)}</div>`;
}

function splitLegalMaterialRow(line) {
  const separator = line.includes("|") ? "|" : line.includes(";") ? ";" : "\t";
  return line.split(separator).map((cell) => cell.trim());
}

function renderLegalMaterialTable(content) {
  const rows = parseLegalMaterialTable(content);

  if (!rows.length) return `<div class="legal-material-content rich-card-content">${renderRichText(content)}</div>`;

  return `
    <div class="legal-material-table">
      ${legalMaterialTableToHTML({ content })}
    </div>
  `;
}

function renderLegalMaterialImage(item) {
  const imageId = getLegalImageId(item);
  const src = imageId ? "" : getLegalImageSource(item);
  if (!imageId && !src) return `<p class="legal-material-content">Imagem sem arquivo válido.</p>`;
  return `
    <figure class="legal-material-image">
      <img ${imageId ? `data-img-id="${imageId}"` : `src="${escapeHTML(src)}"`} alt="${escapeHTML(item.title || "Imagem")}" loading="lazy" />
      ${item.reference ? `<figcaption>${escapeHTML(item.reference)}</figcaption>` : ""}
    </figure>
  `;
}

function updateStudyLogFormMode() {
  const isEditing = Boolean(state.ui.activeStudyEditId);
  const title = $("#studyFormTitle");
  const submitButton = $("#studySubmitBtn");
  const cancelButton = $("#cancelStudyEditBtn");

  if (title) title.textContent = isEditing ? "Editar tempo registrado" : "Registro manual";
  if (submitButton) submitButton.textContent = isEditing ? "Salvar edicao" : "Registrar tempo";
  if (cancelButton) cancelButton.classList.toggle("hidden", !isEditing);
}

function fillStudyLogForm(log) {
  if (!log) return;
  const subjectId = getEntrySubjectId(log);
  state.ui.activeStudyEditId = log.id;
  $("#studySubject").value = subjectId;
  syncScopedTopicSelect("#studySubject", "#studyTopic");
  $("#studyTopic").value = log.topicId || "";
  if ($("#studyCompetition")) $("#studyCompetition").value = log.competitionId || "";
  $("#studyMinutes").value = Math.max(1, Math.round(Number(log.minutes) || 30));
  $("#studyDate").value = log.date || todayISO();
  $("#studyNote").value = log.note || "";
  updateStudyLogFormMode();
}

function renderPomodoro() {
  syncTimerWithClock({ renderUpdates: false });
  const activeTopicId = timer.topicId || $("#timerTopic").value;
  const activeSubjectId = timer.subjectId || getTopic(activeTopicId)?.subjectId || $("#timerSubject").value;
  const activeCompetitionId = timer.competitionId || $("#timerCompetition")?.value || "";
  const activeScopeLabel = activeSubjectId ? getEntryScopeLabel({ subjectId: activeSubjectId, topicId: activeTopicId }) : "Selecione uma matéria";
  const timerFace = $(".timer-face");
  const modeLabel = timer.mode === "focus" ? "Foco" : timer.mode === "longBreak" ? "Descanso longo" : "Pausa curta";
  $("#timerTopicLabel").textContent = activeCompetitionId ? `${activeScopeLabel} • ${getCompetitionLabel(activeCompetitionId)}` : activeScopeLabel;
  $("#timerMode").textContent = modeLabel;
  $("#cycleCounter").textContent = `Ciclo ${timer.cycle} de ${state.settings.cycles}`;
  $("#timerDisplay").textContent = secondsToClock(timer.remaining);
  updatePomodoroPageTitle(modeLabel);
  timerFace?.classList.toggle("break-mode", timer.mode === "break" || timer.mode === "longBreak");
  timerFace?.classList.toggle("long-break-mode", timer.mode === "longBreak");
  timerFace?.classList.toggle("timer-running", timer.running);
  $("#skipTimerBtn").textContent = timer.mode === "focus" ? "Pular foco" : "Pular descanso";
  $("#tickLofiToggleBtn").textContent = state.settings.tickLofiEnabled ? "Desligar lofi" : "Ligar lofi";
  renderMusicPlayer();
  updateStudyLogFormMode();
  updatePomodoroCheckpointStatus();

  const recent = [...state.studyLogs]
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .slice(0, 12);
  $("#studyHistory").innerHTML = recent.length
    ? recent
        .map(
          (log) => `
        <tr>
          <td>${formatShortDate(log.date)}</td>
          <td>${escapeHTML(getEntryScopeLabel(log))}</td>
          <td>${formatMinutes(log.minutes)}</td>
          <td>${escapeHTML(log.source || "Manual")}</td>
          <td>${escapeHTML(log.competitionId ? getCompetitionLabel(log.competitionId) : "-")}</td>
          <td>
            <div class="inline-actions table-actions">
              <button class="mini-button" data-action="editStudy" data-id="${log.id}" type="button">Editar</button>
              <button class="mini-button bad" data-action="deleteStudy" data-id="${log.id}" type="button">Excluir</button>
            </div>
          </td>
        </tr>
      `
        )
        .join("")
    : `<tr><td colspan="6">Nenhuma sessão registrada.</td></tr>`;
}

function updatePomodoroPageTitle(modeLabel = "") {
  if (!timer.running && timer.mode === "focus" && timer.remaining === state.settings.focusMinutes * 60) {
    document.title = typeof cycleBaseTitle === "function" ? cycleBaseTitle() : APP_TITLE;
    return;
  }

  const label = modeLabel || (timer.mode === "focus" ? "Foco" : timer.mode === "longBreak" ? "Descanso longo" : "Pausa curta");
  document.title = `${secondsToClock(timer.remaining)} - ${label} | ${APP_TITLE}`;
}

function renderMusicPlayer() {
  const player = $("#musicPlayer");
  const url = state.media.url.trim();
  if (!url) {
    player.innerHTML = `<div class="empty-state">Cole um link do YouTube ou Spotify para ouvir durante o Pomodoro.</div>`;
    return;
  }

  const embed = buildMediaEmbed(url);
  if (!embed) {
    const safeUrl = getSafeExternalUrl(url);
    if (!safeUrl) {
      player.innerHTML = `<div class="empty-state">Cole um link válido do YouTube ou Spotify.</div>`;
      return;
    }

    player.innerHTML = `
      <div class="empty-state">
        Link salvo. Não consegui incorporar esse endereço, mas você pode abrir a música em outra aba.
      </div>
      <a class="button secondary" href="${escapeHTML(safeUrl)}" target="_blank" rel="noopener noreferrer">Abrir música</a>
    `;
    return;
  }

  player.innerHTML = `
    <iframe
      class="${embed.type === "youtube" ? "youtube-frame" : "spotify-frame"}"
      src="${escapeHTML(embed.src)}"
      title="${embed.type === "youtube" ? "Player do YouTube" : "Player do Spotify"}"
      allow="${embed.allow}"
      loading="lazy"
      allowfullscreen>
    </iframe>
    <p class="music-note">${escapeHTML(embed.note)}</p>
    <a class="button ghost" href="${escapeHTML(getSafeExternalUrl(url) || embed.src)}" target="_blank" rel="noopener noreferrer">Abrir no serviço</a>
  `;
}

function buildMediaEmbed(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    const host = url.hostname.replace(/^www\./, "");

    if (host === "youtu.be") {
      const videoId = url.pathname.split("/").filter(Boolean)[0];
      return videoId ? youtubeEmbed(videoId) : null;
    }

    if (host === "youtube.com" || host === "music.youtube.com" || host === "m.youtube.com") {
      if (url.pathname === "/watch") return youtubeEmbed(url.searchParams.get("v"));
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts[0] === "shorts" || parts[0] === "embed") return youtubeEmbed(parts[1]);
    }

    if (host === "open.spotify.com") {
      const parts = url.pathname.split("/").filter(Boolean);
      const [type, id] = parts;
      const supported = ["track", "playlist", "album", "episode", "show", "artist"];
      if (supported.includes(type) && id) {
        return {
          type: "spotify",
          src: `https://open.spotify.com/embed/${type}/${id}`,
          allow: "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture",
          note: "Spotify pode pedir login dependendo do conteúdo ou do navegador.",
        };
      }
    }
  } catch {
    return null;
  }

  return null;
}

function getSafeExternalUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function youtubeEmbed(videoId) {
  if (!videoId) return null;
  return {
    type: "youtube",
    src: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}`,
    allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
    note: "Se o vídeo bloquear incorporação, use o botão para abrir no YouTube.",
  };
}

function secondsToClock(value) {
  const safe = Math.max(0, Math.floor(value));
  const minutes = String(Math.floor(safe / 60)).padStart(2, "0");
  const seconds = String(safe % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function daysBetween(start, end) {
  return Math.max(0, Math.round((parseISODate(end) - parseISODate(start)) / 86400000));
}

function sameOrBefore(a, b) {
  return parseISODate(a) <= parseISODate(b);
}

function monthShortLabel(date) {
  return date.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
}

function getReportReferenceDate() {
  const value = state.ui.reportReferenceDate || todayISO();
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? parseISODate(value) : parseISODate(todayISO());
}

function getEndOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function addMonths(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function getReportAllDates() {
  return [...state.studyLogs, ...state.questionLogs].map((log) => log.date).filter(Boolean).sort();
}

function getReportPeriodMeta() {
  const range = state.ui.reportRange || "week";
  const reference = getReportReferenceDate();
  const today = parseISODate(todayISO());

  if (range === "day") {
    const iso = toISODate(reference);
    return {
      range,
      start: iso,
      end: iso,
      title: formatDate(iso),
      caption: `Tempo total em ${formatDate(iso)}`,
      buckets: [{ key: iso, label: reference.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", ""), start: iso, end: iso }],
    };
  }

  if (range === "week") {
    const monday = addDays(reference, -((reference.getDay() + 6) % 7));
    const sunday = addDays(monday, 6);
    const buckets = Array.from({ length: 7 }, (_, index) => {
      const date = addDays(monday, index);
      const iso = toISODate(date);
      return { key: iso, label: date.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", ""), start: iso, end: iso };
    });
    return {
      range,
      start: toISODate(monday),
      end: toISODate(sunday),
      title: `${formatDate(toISODate(monday))} a ${formatDate(toISODate(sunday))}`,
      caption: `Tempo total em ${formatDate(toISODate(monday))} a ${formatDate(toISODate(sunday))}`,
      buckets,
    };
  }

  if (range === "month") {
    const start = new Date(reference.getFullYear(), reference.getMonth(), 1);
    const end = getEndOfMonth(reference);
    const length = end.getDate();
    const buckets = Array.from({ length }, (_, index) => {
      const date = new Date(reference.getFullYear(), reference.getMonth(), index + 1);
      const iso = toISODate(date);
      return { key: iso, label: String(index + 1), start: iso, end: iso };
    });
    return {
      range,
      start: toISODate(start),
      end: toISODate(end),
      title: reference.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }),
      caption: `Tempo total em ${reference.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}`,
      buckets,
    };
  }

  if (range === "year") {
    const year = reference.getFullYear();
    const buckets = Array.from({ length: 12 }, (_, index) => {
      const start = new Date(year, index, 1);
      const end = getEndOfMonth(start);
      return { key: `${year}-${String(index + 1).padStart(2, "0")}`, label: monthShortLabel(start), start: toISODate(start), end: toISODate(end) };
    });
    return {
      range,
      start: `${year}-01-01`,
      end: `${year}-12-31`,
      title: String(year),
      caption: `Tempo total em ${year}`,
      buckets,
    };
  }

  if (range === "total") {
    const dates = getReportAllDates();
    const startYear = dates.length ? parseISODate(dates[0]).getFullYear() : today.getFullYear();
    const endYear = dates.length ? parseISODate(dates[dates.length - 1]).getFullYear() : today.getFullYear();
    const buckets = Array.from({ length: endYear - startYear + 1 }, (_, index) => {
      const year = startYear + index;
      return { key: String(year), label: String(year), start: `${year}-01-01`, end: `${year}-12-31` };
    });
    return {
      range,
      start: `${startYear}-01-01`,
      end: `${endYear}-12-31`,
      title: "Total",
      caption: "Tempo total em todo o histórico",
      buckets,
    };
  }

  const fallbackStart = toISODate(addDays(today, -6));
  const customStart = state.ui.reportCustomStart || fallbackStart;
  const customEnd = state.ui.reportCustomEnd || todayISO();
  const start = sameOrBefore(customStart, customEnd) ? customStart : customEnd;
  const end = sameOrBefore(customStart, customEnd) ? customEnd : customStart;
  const span = daysBetween(start, end);
  let buckets = [];
  if (span <= 31) {
    buckets = Array.from({ length: span + 1 }, (_, index) => {
      const date = addDays(parseISODate(start), index);
      const iso = toISODate(date);
      return { key: iso, label: formatShortDate(iso), start: iso, end: iso };
    });
  } else if (span <= 180) {
    let cursor = parseISODate(start);
    let index = 1;
    while (cursor <= parseISODate(end)) {
      const bucketStart = toISODate(cursor);
      const bucketEnd = toISODate(addDays(cursor, Math.min(6, daysBetween(bucketStart, end))));
      buckets.push({ key: `${bucketStart}-${bucketEnd}`, label: `S${index}`, start: bucketStart, end: bucketEnd });
      cursor = addDays(cursor, 7);
      index += 1;
    }
  } else {
    let cursor = new Date(parseISODate(start).getFullYear(), parseISODate(start).getMonth(), 1);
    while (cursor <= parseISODate(end)) {
      const bucketStart = toISODate(cursor) < start ? start : toISODate(cursor);
      const monthEnd = toISODate(getEndOfMonth(cursor));
      const bucketEnd = monthEnd > end ? end : monthEnd;
      buckets.push({ key: `${bucketStart}-${bucketEnd}`, label: `${monthShortLabel(cursor)}/${String(cursor.getFullYear()).slice(2)}`, start: bucketStart, end: bucketEnd });
      cursor = addMonths(cursor, 1);
    }
  }
  return {
    range,
    start,
    end,
    title: `${formatDate(start)} a ${formatDate(end)}`,
    caption: `Tempo total em ${formatDate(start)} a ${formatDate(end)}`,
    buckets,
  };
}

function reportLogIsInBucket(log, bucket) {
  return log.date && log.date >= bucket.start && log.date <= bucket.end;
}

function reportLogIsInPeriod(log, meta) {
  return log.date && log.date >= meta.start && log.date <= meta.end;
}

function shiftReportPeriod(direction) {
  if (!direction || state.ui.reportRange === "total") return;
  const range = state.ui.reportRange || "week";
  const reference = getReportReferenceDate();
  if (range === "day") {
    state.ui.reportReferenceDate = toISODate(addDays(reference, direction));
  } else if (range === "week") {
    state.ui.reportReferenceDate = toISODate(addDays(reference, direction * 7));
  } else if (range === "month") {
    state.ui.reportReferenceDate = toISODate(addMonths(reference, direction));
  } else if (range === "year") {
    state.ui.reportReferenceDate = toISODate(new Date(reference.getFullYear() + direction, reference.getMonth(), 1));
  } else if (range === "custom") {
    const meta = getReportPeriodMeta();
    const span = daysBetween(meta.start, meta.end) + 1;
    state.ui.reportCustomStart = toISODate(addDays(parseISODate(meta.start), direction * span));
    state.ui.reportCustomEnd = toISODate(addDays(parseISODate(meta.end), direction * span));
    state.ui.reportReferenceDate = state.ui.reportCustomEnd;
  }
  saveState();
  renderReports();
}

function getActiveReportCompetition() {
  const id = state.ui.reportCompetitionId || "";
  const competition = id ? getCompetition(id) : null;
  if (!competition) {
    state.ui.reportCompetitionId = "";
    return null;
  }
  return competition;
}

function reportStudyLogMatchesCompetition(log, competition) {
  if (!competition) return true;
  if (log.competitionId) return log.competitionId === competition.id;
  const subjectId = getEntrySubjectId(log);
  return getCompetitionSubjectIds(competition).includes(subjectId);
}

function reportQuestionLogMatchesCompetition(log, competition) {
  if (!competition) return true;
  const subjectId = getEntrySubjectId(log);
  return getCompetitionSubjectIds(competition).includes(subjectId);
}

function renderReports() {
  const range = state.ui.reportRange || "week";
  state.ui.reportMode = ["timeline", "time"].includes(state.ui.reportMode) ? state.ui.reportMode : "timeline";
  state.ui.reportGroup = ["subjects", "topics"].includes(state.ui.reportGroup) ? state.ui.reportGroup : "subjects";
  const activeCompetition = getActiveReportCompetition();
  $$(".segment[data-report-range]").forEach((button) => button.classList.toggle("active", button.dataset.reportRange === range));
  $$("[data-report-mode]").forEach((button) => button.classList.toggle("active", button.dataset.reportMode === state.ui.reportMode));
  $$("[data-report-group]").forEach((input) => {
    input.checked = input.value === state.ui.reportGroup;
  });
  if ($("#reportCompetitionFilter")) $("#reportCompetitionFilter").value = activeCompetition?.id || "";

  const meta = getReportPeriodMeta();
  const studyLogs = state.studyLogs.filter((log) => reportLogIsInPeriod(log, meta) && reportStudyLogMatchesCompetition(log, activeCompetition));
  const questionLogs = state.questionLogs.filter((log) => reportLogIsInPeriod(log, meta) && reportQuestionLogMatchesCompetition(log, activeCompetition));
  const minutes = studyLogs.reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const correct = questionLogs.reduce((sum, log) => sum + Number(log.correct || 0), 0);
  const wrong = questionLogs.reduce((sum, log) => sum + Number(log.wrong || 0), 0);
  const total = correct + wrong;
  const accuracy = total ? (correct / total) * 100 : 0;

  $("#reportCustomForm")?.classList.toggle("hidden", range !== "custom");
  // não sobrescreve a data que a pessoa está escolhendo agora
  if ($("#reportCustomStart") && document.activeElement !== $("#reportCustomStart")) $("#reportCustomStart").value = state.ui.reportCustomStart || meta.start;
  if ($("#reportCustomEnd") && document.activeElement !== $("#reportCustomEnd")) $("#reportCustomEnd").value = state.ui.reportCustomEnd || meta.end;
  if ($("#reportJumpDate") && document.activeElement !== $("#reportJumpDate")) {
    $("#reportJumpDate").value = range === "custom" || range === "total" ? "" : toISODate(getReportReferenceDate());
    $("#reportJumpDate").max = todayISO();
  }
  const reportToday = $("#reportTodayBtn");
  if (reportToday) reportToday.disabled = range === "day" && toISODate(getReportReferenceDate()) === todayISO();
  if ($("#reportPeriodTitle")) $("#reportPeriodTitle").textContent = meta.title;
  if ($("#reportTotalMinutes")) $("#reportTotalMinutes").textContent = formatMinutes(minutes);
  const reportCaption = activeCompetition ? `${meta.caption} - ${activeCompetition.name}` : meta.caption;
  if ($("#reportPeriodCaption")) $("#reportPeriodCaption").textContent = reportCaption;
  if ($("#reportCompetitionHint")) {
    const linkedCount = activeCompetition ? getCompetitionSubjectIds(activeCompetition).length : 0;
    $("#reportCompetitionHint").textContent = activeCompetition
      ? `Filtrando por ${activeCompetition.name}. Inclui estudos vinculados e matérias associadas (${linkedCount}).`
      : "Mostrando todo o histórico do período.";
  }

  if ($("#reportStats")) {
    $("#reportStats").innerHTML = [
    statCard("Tempo", formatMinutes(minutes), reportCaption),
    statCard("Questões", String(total), `${correct} acertos e ${wrong} erros`),
    statCard("Precisão", percent(accuracy), "no período selecionado"),
    statCard("Sessões", String(studyLogs.length), "registros de estudo"),
    ].join("");
  }

  renderReportTimeline(meta, studyLogs);
  renderSubjectTimeChart(studyLogs);
  renderSubjectAccuracyList(questionLogs);
}

function getReportGroups(studyLogs) {
  const byGroup = new Map();
  studyLogs.forEach((log) => {
    const subjectId = getEntrySubjectId(log);
    const subject = getSubject(subjectId);
    const topic = getTopic(log.topicId);
    const topicMode = state.ui.reportGroup === "topics";
    const key = topicMode ? (topic ? `topic-${topic.id}` : `subject-${subjectId || "none"}-no-topic`) : subjectId || "none";
    const label = topicMode ? topic?.name || "Sem assunto específico" : subject?.name || "Sem matéria";
    const subjectName = subject?.name || "Sem matéria";
    const color = subject?.color || "#64748b";
    if (!byGroup.has(key)) {
      byGroup.set(key, {
        key,
        label,
        subjectId,
        subjectName,
        color,
        logs: [],
        minutes: 0,
      });
    }
    const group = byGroup.get(key);
    group.logs.push(log);
    group.minutes += Number(log.minutes || 0);
  });
  return [...byGroup.values()].sort((a, b) => b.minutes - a.minutes || a.label.localeCompare(b.label));
}

function renderReportTimeline(meta, studyLogs) {
  const chart = $("#reportTimelineChart");
  const legend = $("#reportTimelineLegend");
  if (!chart || !legend) return;

  const groups = getReportGroups(studyLogs);
  const bucketData = meta.buckets.map((bucket) => {
    const segments = groups
      .map((group) => {
        const minutes = group.logs.filter((log) => reportLogIsInBucket(log, bucket)).reduce((sum, log) => sum + Number(log.minutes || 0), 0);
        return { ...group, minutes };
      })
      .filter((segment) => segment.minutes > 0);
    return {
      ...bucket,
      segments,
      total: segments.reduce((sum, segment) => sum + segment.minutes, 0),
    };
  });
  const maxBucketMinutes = Math.max(1, ...bucketData.map((bucket) => bucket.total));
  const axisMax = Math.max(60, Math.ceil(maxBucketMinutes / 60) * 60);
  const axisLabels = [axisMax, Math.round(axisMax * 0.75), Math.round(axisMax * 0.5), Math.round(axisMax * 0.25)];
  const hasData = studyLogs.some((log) => Number(log.minutes || 0) > 0);

  chart.innerHTML = `
    <div class="report-chart-scroll">
      <div class="report-y-axis">
        ${axisLabels.map((value) => `<span>${formatMinutes(value)}</span>`).join("")}
      </div>
      <div class="report-bars" style="grid-template-columns: repeat(${meta.buckets.length}, minmax(0, 1fr));">
        ${bucketData
          .map(
            (bucket) => `
              <div class="report-bar-column">
                <div class="report-stacked-bar" aria-label="${escapeHTML(bucket.label)}: ${formatMinutes(bucket.total)}">
                  ${
                    bucket.segments.length
                      ? bucket.segments
                          .map((segment) => {
                            const height = clamp((segment.minutes / axisMax) * 100, 2, 100);
                            const tooltipLabel = state.ui.reportGroup === "topics"
                              ? `${segment.subjectName}: ${segment.label}`
                              : segment.subjectName;
                            return `
                              <div class="report-stack-segment" tabindex="0" style="--segment-color:${segment.color}; --segment-height:${height}%;" title="${escapeHTML(`${tooltipLabel} - ${formatMinutes(segment.minutes)}`)}">
                                <span class="report-segment-tooltip">
                                  <span class="report-legend-dot" style="--legend-color:${segment.color}"></span>
                                  <strong>${escapeHTML(tooltipLabel)}</strong>
                                  <small>${formatMinutes(segment.minutes)}</small>
                                </span>
                              </div>
                            `;
                          })
                          .join("")
                      : `<span class="report-empty-bar"></span>`
                  }
                </div>
                <span class="report-bar-label">${escapeHTML(bucket.label)}</span>
              </div>
            `
          )
          .join("")}
      </div>
    </div>
    ${hasData ? "" : `<div class="empty-state report-chart-empty">Você não possui atividades cadastradas nesse período.</div>`}
  `;

  const subjectTotals = reportSubjectTotals(studyLogs);

  legend.innerHTML = subjectTotals.length
    ? subjectTotals
        .map(
          (subject) => `
            <div class="report-legend-item">
              <span class="report-legend-dot" style="--legend-color:${subject.color}"></span>
              <span>${escapeHTML(subject.name)}</span>
              <strong>${formatMinutes(subject.minutes)}</strong>
            </div>
          `
        )
        .join("")
    : `<div class="empty-state">As cores das matérias aparecerão aqui quando houver tempo registrado.</div>`;
}

/**
 * Tempo por matéria. O que não tem matéria válida (matéria excluída ou registro sem matéria) aparece como
 * "Sem matéria", para a soma das linhas bater com o total do período.
 */
function reportSubjectTotals(studyLogs) {
  const known = new Set(state.subjects.map((subject) => subject.id));
  const rows = state.subjects.map((subject) => ({
    ...subject,
    minutes: studyLogs.filter((log) => getEntrySubjectId(log) === subject.id).reduce((sum, log) => sum + Number(log.minutes || 0), 0),
  }));
  const orphanMinutes = studyLogs.filter((log) => !known.has(getEntrySubjectId(log))).reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  if (orphanMinutes > 0) rows.push({ id: "none", name: "Sem matéria", color: "#64748b", minutes: orphanMinutes });
  return rows.filter((row) => row.minutes > 0).sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
}

function renderSubjectTimeChart(studyLogs) {
  const data = reportSubjectTotals(studyLogs);
  const max = Math.max(1, ...data.map((item) => item.minutes));
  $("#subjectTimeChart").innerHTML = data.some((item) => item.minutes)
    ? data
        .map(
          (item) => `
        <div class="horizontal-row">
          <span>${escapeHTML(item.name)}</span>
          <div class="horizontal-track">
            <div class="horizontal-fill" style="--progress:${clamp((item.minutes / max) * 100, 0, 100)}%; --fill:${item.color}"></div>
          </div>
          <strong>${formatMinutes(item.minutes)}</strong>
        </div>
      `
        )
        .join("")
    : `<div class="empty-state">Nenhum tempo registrado neste período.</div>`;
}

function renderSubjectAccuracyList(questionLogs) {
  const data = state.subjects.map((subject) => {
    const logs = questionLogs.filter((log) => getEntrySubjectId(log) === subject.id);
    const correct = logs.reduce((sum, log) => sum + Number(log.correct || 0), 0);
    const wrong = logs.reduce((sum, log) => sum + Number(log.wrong || 0), 0);
    const total = correct + wrong;
    return { ...subject, correct, wrong, total, accuracy: total ? (correct / total) * 100 : 0 };
  });

  $("#subjectAccuracyList").innerHTML = data.some((item) => item.total)
    ? data
        .filter((item) => item.total)
        .sort((a, b) => a.accuracy - b.accuracy)
        .map(
          (item) => `
        <article class="insight-item">
          <div class="insight-top">
            <strong>${escapeHTML(item.name)}</strong>
            <strong>${percent(item.accuracy)}</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="--progress:${clamp(item.accuracy, 0, 100)}%; --fill:${item.color}"></div>
          </div>
          <small>${item.correct} acertos, ${item.wrong} erros</small>
        </article>
      `
        )
        .join("")
    : `<div class="empty-state">Nenhuma questão lançada neste período.</div>`;
}

function drawStudyCanvas() {
  const canvas = $("#studyCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  const totalMinutes = state.studyLogs.reduce((sum, log) => sum + Number(log.minutes || 0), 0);
  const correct = state.questionLogs.reduce((sum, log) => sum + Number(log.correct || 0), 0);
  const wrong = state.questionLogs.reduce((sum, log) => sum + Number(log.wrong || 0), 0);
  const totalQuestions = correct + wrong;
  const accuracy = totalQuestions ? correct / totalQuestions : 0;
  const isDark = state.ui.theme === "dark";
  const canvasColors = {
    background: isDark ? "#131920" : "#f8fbfc",
    blockA: isDark ? "#10251f" : "#edf8f6",
    blockB: isDark ? "#2a2218" : "#fff7ed",
    track: isDark ? "#405064" : "#9fb0bf",
    text: isDark ? "#f8fafc" : "#17202a",
    muted: isDark ? "#9fb4c8" : "#64717f",
    shine: isDark ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.78)",
    accent: isDark ? "#2dd4bf" : "#0f766e",
    stamp: isDark ? "#f97316" : "#c2410c",
  };

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = canvasColors.background;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = canvasColors.blockA;
  roundRect(ctx, 26, 24, 260, 230, 8);
  ctx.fill();
  ctx.fillStyle = canvasColors.blockB;
  roundRect(ctx, 312, 42, 278, 204, 8);
  ctx.fill();

  state.subjects.slice(0, 6).forEach((subject, index) => {
    const x = 54 + index * 34;
    const bookHeight = 95 + ((getSubjectStats(subject.id).minutes % 90) || index * 12);
    const bookBottom = 214;
    const bookTop = bookBottom - bookHeight;
    ctx.fillStyle = subject.color;
    roundRect(ctx, x, bookTop, 22, bookHeight, 5);
    ctx.fill();
    const shineTop = bookTop + Math.max(28, bookHeight * 0.34);
    const shineHeight = Math.max(10, bookBottom - shineTop - 8);
    ctx.fillStyle = canvasColors.shine;
    ctx.fillRect(x + 6, shineTop, 10, shineHeight);
  });

  ctx.strokeStyle = canvasColors.track;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(448, 136, 58, -Math.PI / 2, Math.PI * 1.5);
  ctx.stroke();
  ctx.strokeStyle = canvasColors.accent;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(448, 136, 58, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * accuracy);
  ctx.stroke();

  ctx.fillStyle = canvasColors.text;
  ctx.font = "700 34px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(percent(accuracy * 100), 448, 132);
  ctx.font = "700 14px system-ui, sans-serif";
  ctx.fillStyle = canvasColors.muted;
  ctx.fillText("precisão", 448, 158);

  ctx.fillStyle = canvasColors.text;
  ctx.textAlign = "left";
  ctx.font = "800 18px system-ui, sans-serif";
  ctx.fillText(formatMinutes(totalMinutes), 48, 270);
  ctx.font = "700 13px system-ui, sans-serif";
  ctx.fillStyle = canvasColors.muted;
  ctx.fillText("registrados no histórico", 48, 292);

  ctx.fillStyle = canvasColors.stamp;
  for (let i = 0; i < 12; i += 1) {
    const x = 354 + (i % 6) * 32;
    const y = 202 + Math.floor(i / 6) * 24;
    ctx.globalAlpha = i < Math.round(accuracy * 12) ? 0.9 : 0.22;
    roundRect(ctx, x, y, 18, 14, 4);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function resetTimer() {
  window.clearInterval(timer.interval);
  stopLofiTick();
  timer.interval = null;
  timer.running = false;
  timer.mode = "focus";
  timer.remaining = state.settings.focusMinutes * 60;
  timer.elapsedFocusSeconds = 0;
  timer.elapsedSinceLongBreakSeconds = 0;
  timer.cycle = 1;
  timer.subjectId = "";
  timer.topicId = "";
  timer.competitionId = "";
  timer.lastTickAt = 0;
  clearPomodoroCheckpoint();
  renderPomodoro();
}

function getPomodoroAudioContext() {
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) return null;
  if (!pomodoroAudioContext) pomodoroAudioContext = new AudioContextConstructor();
  return pomodoroAudioContext;
}

function unlockPomodoroAlarm() {
  const context = getPomodoroAudioContext();
  if (context?.state === "suspended") context.resume().catch(() => {});
}

function playPomodoroAlarm(type = "cycle") {
  const context = getPomodoroAudioContext();
  if (!context) return;

  const schedule = () => {
    const patterns = {
      break: [660, 880],
      focus: [880, 660],
      complete: [660, 880, 990],
      cycle: [740, 880],
    };
    const frequencies = patterns[type] || patterns.cycle;

    frequencies.forEach((frequency, index) => {
      const start = context.currentTime + index * 0.18;
      const oscillator = context.createOscillator();
      const gain = context.createGain();

      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.15);

      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.17);
    });

    if (navigator.vibrate) {
      navigator.vibrate(type === "complete" ? [160, 70, 160, 70, 220] : [140, 60, 140]);
    }
  };

  if (context.state === "suspended") {
    context.resume().then(schedule).catch(() => {});
    return;
  }

  schedule();
}

function playLofiTickPulse() {
  const context = getPomodoroAudioContext();
  if (!context || context.state === "suspended") return;

  const start = context.currentTime;
  const oscillator = context.createOscillator();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  const isAccent = lofiTickStep % 2 === 0;

  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(isAccent ? 860 : 620, start);
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(isAccent ? 1200 : 900, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(isAccent ? 0.055 : 0.038, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.085);

  oscillator.connect(filter).connect(gain).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + 0.1);
  lofiTickStep += 1;
}

function startLofiTick() {
  stopLofiTick();
  if (!state.settings.tickLofiEnabled || !timer.running) return;
  unlockPomodoroAlarm();
  playLofiTickPulse();
  lofiTickInterval = window.setInterval(playLofiTickPulse, 1000);
}

function stopLofiTick() {
  window.clearInterval(lofiTickInterval);
  lofiTickInterval = null;
}

function toggleLofiTick() {
  state.settings.tickLofiEnabled = !state.settings.tickLofiEnabled;
  saveState();
  if (state.settings.tickLofiEnabled && timer.running) {
    startLofiTick();
  } else {
    stopLofiTick();
  }
  renderPomodoro();
  showToast(state.settings.tickLofiEnabled ? "Lofi tic-tac ligado." : "Lofi tic-tac desligado.");
}

function applyTimerElapsed(elapsedSeconds) {
  let secondsLeft = clamp(Math.floor(Number(elapsedSeconds) || 0), 0, 12 * 60 * 60);
  const originalSeconds = secondsLeft;
  let transitions = 0;

  while (secondsLeft > 0 && timer.running && transitions < 96) {
    if (!Number.isFinite(timer.remaining) || timer.remaining <= 0) {
      timer.remaining = getPomodoroModeDuration(timer.mode);
    }

    const step = Math.min(timer.remaining, secondsLeft);
    timer.remaining -= step;
    if (timer.mode === "focus") timer.elapsedFocusSeconds += step;
    if (timer.mode !== "longBreak") timer.elapsedSinceLongBreakSeconds += step;
    secondsLeft -= step;

    if (timer.remaining <= 0) {
      completeTimerBlock();
      transitions += 1;
    }
  }

  return originalSeconds - secondsLeft;
}

function syncTimerWithClock(options = {}) {
  const { renderUpdates = false, writeCheckpoint = true } = options;
  if (!timer.running) return 0;

  const now = Date.now();
  const previousTick = Number(timer.lastTickAt) || 0;
  if (!Number.isFinite(previousTick) || previousTick <= 0 || previousTick > now) {
    timer.lastTickAt = now;
    return 0;
  }

  const elapsedSeconds = Math.floor((now - previousTick) / 1000);
  if (elapsedSeconds <= 0) return 0;

  timer.lastTickAt = previousTick + elapsedSeconds * 1000;
  const appliedSeconds = applyTimerElapsed(elapsedSeconds);

  if (writeCheckpoint) writePomodoroCheckpoint();
  if (renderUpdates) {
    renderPomodoro();
    renderDashboard();
    renderReports();
  }

  return appliedSeconds;
}

function startTimer() {
  if (timer.running) return;
  const { subjectId, topicId } = resolveSubjectTopic("#timerSubject", "#timerTopic");
  const competitionId = $("#timerCompetition")?.value || "";
  if (!subjectId) {
    showToast("Sem matéria escolhida: ao terminar o foco você diz o que estudou.");
  }
  unlockPomodoroAlarm();
  if (!timer.subjectId) timer.subjectId = subjectId;
  if (!timer.topicId) timer.topicId = topicId;
  if (!timer.competitionId) timer.competitionId = competitionId;
  timer.running = true;
  timer.lastTickAt = Date.now();
  window.clearInterval(timer.interval);
  timer.interval = window.setInterval(tickTimer, 1000);
  startLofiTick();
  writePomodoroCheckpoint();
  renderPomodoro();
}

function pauseTimer() {
  syncTimerWithClock({ renderUpdates: false, writeCheckpoint: false });
  window.clearInterval(timer.interval);
  stopLofiTick();
  timer.interval = null;
  timer.running = false;
  timer.lastTickAt = 0;
  writePomodoroCheckpoint();
  renderPomodoro();
}

function tickTimer() {
  syncTimerWithClock({ renderUpdates: true });
}

function longBreakIsDue() {
  const everySeconds = Math.max(1, Number(state.settings.longBreakEveryMinutes || 120)) * 60;
  return timer.elapsedSinceLongBreakSeconds >= everySeconds || Number(timer.cycle || 1) >= Number(state.settings.cycles || 4);
}

function startBreakBlock(isLongBreak, skipped = false) {
  timer.mode = isLongBreak ? "longBreak" : "break";
  timer.remaining = (isLongBreak ? state.settings.longBreakMinutes : state.settings.breakMinutes) * 60;
  if (isLongBreak) timer.elapsedSinceLongBreakSeconds = 0;
  playPomodoroAlarm(isLongBreak ? "complete" : "break");
  showToast(
    isLongBreak
      ? `${skipped ? "Foco pulado." : "Bloco de foco encerrado."} Descanso longo iniciado.`
      : `${skipped ? "Foco pulado." : "Bloco de foco encerrado."} Pausa curta iniciada.`
  );
}

function startFocusBlock(skipped = false) {
  if (timer.mode === "longBreak") {
    timer.cycle = 1;
  } else {
    timer.cycle += 1;
  }
  timer.mode = "focus";
  timer.remaining = state.settings.focusMinutes * 60;
  playPomodoroAlarm("focus");
  showToast(skipped ? "Descanso pulado. Novo foco iniciado." : "Novo bloco de foco iniciado.");
}

function completeTimerBlock(options = {}) {
  const skipped = Boolean(options.skipped);

  if (timer.mode === "focus") {
    if (timer.elapsedFocusSeconds >= 60 || !skipped) {
      logPomodoroFocus();
    } else {
      timer.elapsedFocusSeconds = 0;
    }
    startBreakBlock(longBreakIsDue(), skipped);
    return;
  }

  if (timer.mode === "break" && timer.elapsedSinceLongBreakSeconds >= Math.max(1, Number(state.settings.longBreakEveryMinutes || 120)) * 60) {
    startBreakBlock(true, skipped);
    return;
  }

  startFocusBlock(skipped);
}

function skipTimerStep() {
  syncTimerWithClock({ renderUpdates: false, writeCheckpoint: false });
  if (!timer.subjectId && timer.mode === "focus") {
    const { subjectId, topicId } = resolveSubjectTopic("#timerSubject", "#timerTopic");
    timer.subjectId = subjectId;
    timer.topicId = topicId;
    timer.competitionId = $("#timerCompetition")?.value || "";
  }
  completeTimerBlock({ skipped: true });
  writePomodoroCheckpoint();
  renderPomodoro();
  renderDashboard();
  renderReports();
}

function logPomodoroFocus() {
  const selected = resolveSubjectTopic("#timerSubject", "#timerTopic");
  const subjectId = timer.subjectId || selected.subjectId;
  const topicId = timer.topicId || selected.topicId;
  const competitionId = timer.competitionId || $("#timerCompetition")?.value || "";
  const minutes = Math.max(1, Math.round(timer.elapsedFocusSeconds / 60));
  if (!minutes) return;
  const entry = {
    id: uid(),
    subjectId,
    topicId,
    competitionId,
    minutes,
    date: todayISO(),
    source: "Pomodoro",
    note: `Ciclo ${timer.cycle}`,
    cycle: timer.cycle,
    createdAt: new Date().toISOString(),
  };
  // Pergunta o que foi estudado (e permite criar matéria/assunto na hora) antes de gravar o tempo.
  if (typeof sessionAskBeforeSave === "function" && sessionAskBeforeSave(entry)) {
    timer.elapsedFocusSeconds = 0;
    writePomodoroCheckpoint();
    return;
  }
  if (!subjectId) return;
  delete entry.cycle;
  state.studyLogs.push(entry);
  timer.elapsedFocusSeconds = 0;
  saveState();
  writePomodoroCheckpoint();
}

function finishTimerManually() {
  syncTimerWithClock({ renderUpdates: false, writeCheckpoint: false });
  if (timer.mode !== "focus" || timer.elapsedFocusSeconds < 60) {
    showToast("O foco precisa ter pelo menos 1 minuto para registrar.");
    return;
  }
  logPomodoroFocus();
  resetTimer();
  render();
  showToast(typeof sessionPendingRead === "function" && sessionPendingRead().length ? "Diga o que você estudou para salvar a sessão." : "Sessão registrada.");
}

function attachEvents() {
  bindRichPasteGuards();
  bindUnsavedDraftTracking();

  document.addEventListener("mousedown", (event) => {
    const editorButton = event.target.closest("[data-rich-command], [data-rich-highlight], [data-rich-color], [data-rich-preset-color], [data-highlight], [data-source-highlight], [data-reader-highlight]");
    if (editorButton) event.preventDefault();
  });

  document.addEventListener("click", (event) => {
    const globalResult = event.target.closest("[data-global-result]");
    if (globalResult) {
      openGlobalSearchResult(globalResult);
      return;
    }

    if (!event.target.closest("#globalSearchForm")) {
      $("#globalSearchResults")?.classList.remove("open");
    }

    const viewButton = event.target.closest("[data-view]");
    if (viewButton) {
      setView(viewButton.dataset.view, { scrollTop: viewButton.dataset.scrollTop === "true" });
      return;
    }

    const caseTab = event.target.closest("[data-case-tab]");
    if (caseTab) {
      state.ui.caseCourt = normalizeCaseCourtValue(caseTab.dataset.caseTab);
      state.ui.caseSearchScope = "current";
      if (!state.ui.activeCaseEditId && $("#caseCourtSelect")) {
        state.ui.caseFormCourt = state.ui.caseCourt;
        $("#caseCourtSelect").value = state.ui.caseCourt;
      }
      saveState();
      renderCases();
      return;
    }

    const caseSearchScope = event.target.closest("[data-case-search-scope]");
    if (caseSearchScope) {
      state.ui.caseSearchScope = caseSearchScope.dataset.caseSearchScope === "all" ? "all" : "current";
      saveState();
      renderCases();
      return;
    }

    const reportTab = event.target.closest("[data-report-range]");
    if (reportTab) {
      const previous = getReportPeriodMeta();
      state.ui.reportRange = reportTab.dataset.reportRange;
      if (state.ui.reportRange === "custom") {
        // começa no período que você estava vendo, para só ajustar as datas
        state.ui.reportCustomStart = previous.range === "total" ? todayISO() : previous.start;
        state.ui.reportCustomEnd = previous.range === "total" ? todayISO() : previous.end;
        if (state.ui.reportCustomEnd > todayISO() && previous.range !== "custom") state.ui.reportCustomEnd = todayISO();
        if (state.ui.reportCustomStart > state.ui.reportCustomEnd) state.ui.reportCustomStart = state.ui.reportCustomEnd;
      }
      saveState();
      renderReports();
      return;
    }

    const reportModeTab = event.target.closest("[data-report-mode]");
    if (reportModeTab) {
      state.ui.reportMode = reportModeTab.dataset.reportMode;
      saveState();
      renderReports();
      return;
    }

    const reportShift = event.target.closest("[data-report-shift]");
    if (reportShift) {
      shiftReportPeriod(Number(reportShift.dataset.reportShift || 0));
      return;
    }

    const controlTab = event.target.closest("[data-control-range]");
    if (controlTab) {
      state.ui.controlRange = controlTab.dataset.controlRange;
      saveState();
      renderControl();
      renderGoals();
      return;
    }

    const questionPrecisionTab = event.target.closest("[data-question-precision-range]");
    if (questionPrecisionTab) {
      state.ui.questionPrecisionRange = questionPrecisionTab.dataset.questionPrecisionRange;
      saveState();
      renderQuestions();
      return;
    }

    const readerHighlight = event.target.closest("[data-reader-highlight]");
    if (readerHighlight) {
      applyHighlightToEditor("#activeSourceReader", readerHighlight.dataset.readerHighlight, "#readerHighlightColor");
      return;
    }

    const richCommand = event.target.closest("[data-rich-command]");
    if (richCommand) {
      applyRichEditorCommand(richCommand);
      return;
    }

    const richHighlight = event.target.closest("[data-rich-highlight]");
    if (richHighlight) {
      applyRichEditorHighlight(richHighlight);
      return;
    }

    const richColor = event.target.closest("[data-rich-color]");
    if (richColor) {
      applyRichEditorColor(richColor);
      return;
    }

    const richPresetColor = event.target.closest("[data-rich-preset-color]");
    if (richPresetColor) {
      applyRichEditorPresetColor(richPresetColor);
      return;
    }

    const action = event.target.closest("[data-action]");
    if (action) handleAction(action);
  });

  $("#profileForm").addEventListener("submit", (event) => {
    event.preventDefault();
    accessProfileByNameAndPin($("#profileName").value, $("#profilePin").value, { create: false });
  });

  $("#profileSignupBtn").addEventListener("click", () => {
    accessProfileByNameAndPin($("#profileName").value, $("#profilePin").value, { create: true });
  });

  $("#globalSearchInput").addEventListener("input", (event) => {
    state.ui.globalSearch = event.target.value;
    renderGlobalSearch();
  });

  $("#globalSearchForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const firstResult = $("#globalSearchResults [data-global-result]");
    if (firstResult) {
      openGlobalSearchResult(firstResult);
    } else {
      renderGlobalSearch();
    }
  });

  $("#globalSearchClearBtn").addEventListener("click", () => {
    state.ui.globalSearch = "";
    $("#globalSearchInput").value = "";
    renderGlobalSearch();
    $("#globalSearchInput").focus();
  });

  $("#logoutProfileBtn").addEventListener("click", () => {
    logoutProfile();
  });
  $("#forgotPasswordBtn").addEventListener("click", () => {
    sendPasswordRecovery(getRecoveryEmail());
  });
  $("#forceSyncBtn").addEventListener("click", forceSaveCurrentProfile);
  $("#deleteAccountDataBtn").addEventListener("click", deleteCurrentProfileData);
  $("#scrollTopBtn").addEventListener("click", scrollToPageTop);
  window.addEventListener("scroll", updateScrollTopButton, { passive: true });
  updateScrollTopButton();

  $("#caseFilterForm").addEventListener("submit", (event) => {
    event.preventDefault();
    renderCases();
  });

  $("#caseSearch").addEventListener("input", (event) => {
    state.ui.caseSearch = event.target.value;
    saveState();
    renderCases();
  });

  $("#caseCourtSelect").addEventListener("change", (event) => {
    state.ui.caseFormCourt = normalizeCaseCourtValue(event.target.value);
    updateCaseCourtFormLabel();
    saveState();
    saveUnsavedFormDrafts();
  });

  $$("[data-report-group]").forEach((input) => {
    input.addEventListener("change", (event) => {
      state.ui.reportGroup = event.target.value === "topics" ? "topics" : "subjects";
      saveState();
      renderReports();
    });
  });

  $("#reportCompetitionFilter").addEventListener("change", (event) => {
    state.ui.reportCompetitionId = event.target.value || "";
    saveState();
    renderReports();
  });

  const applyCustomRange = (announce) => {
    const start = $("#reportCustomStart").value || $("#reportCustomEnd").value || todayISO();
    const end = $("#reportCustomEnd").value || start;
    state.ui.reportRange = "custom";
    state.ui.reportCustomStart = sameOrBefore(start, end) ? start : end;
    state.ui.reportCustomEnd = sameOrBefore(start, end) ? end : start;
    state.ui.reportReferenceDate = state.ui.reportCustomEnd;
    saveState();
    // a escolha foi concluída: mostra as duas datas já na ordem certa (se vieram invertidas, o app troca)
    $("#reportCustomStart").value = state.ui.reportCustomStart;
    $("#reportCustomEnd").value = state.ui.reportCustomEnd;
    renderReports();
    if (announce) showToast("Período personalizado aplicado.");
  };
  $("#reportCustomForm").addEventListener("submit", (event) => {
    event.preventDefault();
    applyCustomRange(true);
  });
  // vale assim que a data é escolhida (sem precisar clicar em Aplicar)
  ["#reportCustomStart", "#reportCustomEnd"].forEach((selector) => $(selector).addEventListener("change", () => applyCustomRange(false)));
  $$("[data-report-preset]").forEach((button) =>
    button.addEventListener("click", () => {
      const days = Number(button.dataset.reportPreset) || 7;
      state.ui.reportRange = "custom";
      state.ui.reportCustomEnd = todayISO();
      state.ui.reportCustomStart = toISODate(addDays(parseISODate(todayISO()), -(days - 1)));
      state.ui.reportReferenceDate = state.ui.reportCustomEnd;
      saveState();
      renderReports();
    })
  );
  $("#reportJumpDate").addEventListener("change", (event) => {
    const value = event.target.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    state.ui.reportReferenceDate = value;
    if (state.ui.reportRange === "total" || state.ui.reportRange === "custom") state.ui.reportRange = "day";
    saveState();
    renderReports();
  });
  $("#reportTodayBtn").addEventListener("click", () => {
    reportResetToToday();
    saveState();
    renderReports();
  });

  $("#legalMaterialFilterForm").addEventListener("submit", (event) => {
    event.preventDefault();
    renderLegalMaterials();
  });

  $("#legalMaterialSearch").addEventListener("input", (event) => {
    state.ui.legalMaterialSearch = event.target.value;
    saveState();
    renderLegalMaterials();
  });

  $("#caseCancelEditBtn").addEventListener("click", () => {
    clearFormDraft("case");
    resetCaseForm();
    saveState();
    renderCases();
    estruturaCloseModal("case");
    showToast("Edição da jurisprudência cancelada.");
  });

  $("#controlDayDate").addEventListener("change", (event) => {
    state.ui.controlDayDate = event.target.value || todayISO();
    saveState();
    renderControl();
  });

  $("#controlWeekDate").addEventListener("change", (event) => {
    state.ui.controlWeekDate = event.target.value || todayISO();
    saveState();
    renderControl();
  });

  $("#controlMonthInput").addEventListener("change", (event) => {
    state.ui.controlMonth = event.target.value || todayISO().slice(0, 7);
    saveState();
    renderControl();
  });

  $("#controlYearInput").addEventListener("change", (event) => {
    state.ui.controlYear = Number(event.target.value) || new Date().getFullYear();
    saveState();
    renderControl();
  });

  $("#goalForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const title = $("#goalTitle").value.trim();
    const date = $("#goalDate").value;
    if (!title || !date) {
      showToast("Informe nome e data do objetivo.");
      return;
    }
    state.goals.push({
      id: uid(),
      title,
      date,
      category: $("#goalCategory").value.trim(),
      createdAt: new Date().toISOString(),
    });
    saveState();
    event.target.reset();
    $("#goalDate").value = todayISO();
    renderGoals();
    showToast("Objetivo salvo.");
  });

  $("#accountForm").addEventListener("submit", (event) => {
    event.preventDefault();
    state.account.name = $("#accountName").value.trim();
    state.account.email = $("#accountEmail").value.trim();
    state.profile.name = state.account.name || state.profile.name;
    saveState();
    renderProfilePanel();
    showToast(isSupabaseConfigured() ? "Identificacao da conta salva e sincronizada." : "Login local salvo.");
  });

  $("#passwordForm").addEventListener("submit", (event) => {
    event.preventDefault();
    updateSupabasePassword($("#newPasswordInput").value);
  });

  $("#sendRecoveryFromAccountBtn").addEventListener("click", () => {
    sendPasswordRecovery(state.account?.email || remoteStore.user?.email || $("#profileName").value);
  });

  $("#generateBackupBtn").addEventListener("click", () => {
    $("#backupCode").value = createBackupPayload();
    showToast("Backup gerado.");
  });

  $("#downloadBackupBtn").addEventListener("click", () => {
    downloadBackupFile();
  });

  $("#restoreBackupBtn").addEventListener("click", () => {
    restoreBackupFromText($("#backupCode").value);
  });

  $("#copyBackupBtn").addEventListener("click", async () => {
    const text = $("#backupCode").value || createBackupPayload();
    $("#backupCode").value = text;
    try {
      await navigator.clipboard.writeText(text);
      showToast("Backup copiado.");
    } catch {
      showToast("Backup gerado. Copie manualmente o texto.");
    }
  });

  $("#resetStatsBtn").addEventListener("click", () => {
    if (!window.confirm("Zerar todas as estatísticas do site? Isso apaga históricos de tempo, questões, relatórios e estatísticas dos flashcards, mas mantém cadastros e anotações.")) return;
    resetAllStats();
    saveState();
    render();
    showToast("Estatísticas zeradas.");
  });

  $("#subjectForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = $("#subjectName").value.trim();
    const goalHours = Number($("#subjectGoal").value);
    const color = $("#subjectColor").value;
    if (!name) return;
    const existing = state.subjects.find((subject) => subject.id === state.ui.activeSubjectEditId);
    if (existing) {
      Object.assign(existing, { name, color, goalHours });
    } else {
      state.subjects.push({ id: uid(), name, color, goalHours });
    }
    state.ui.activeSubjectEditId = "";
    saveState();
    resetSubjectForm();
    render();
    showToast(existing ? "Materia atualizada." : "Materia adicionada.");
  });

  $$("[data-subject-color]").forEach((button) => {
    button.addEventListener("click", () => {
      const color = button.dataset.subjectColor;
      if (!color || !$("#subjectColor")) return;
      $("#subjectColor").value = color;
      updateSubjectColorPresetState();
    });
  });

  $("#subjectColor").addEventListener("input", updateSubjectColorPresetState);

  $("#topicForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const subjectId = $("#topicSubject").value;
    const name = $("#topicName").value.trim();
    const priority = $("#topicPriority").value;
    if (!subjectId || !name) return;
    const existing = state.topics.find((topic) => topic.id === state.ui.activeTopicEditId);
    if (existing) {
      Object.assign(existing, { subjectId, name, priority });
    } else {
      state.topics.push({ id: uid(), subjectId, name, priority });
    }
    state.ui.activeTopicEditId = "";
    saveState();
    resetTopicForm();
    render();
    showToast(existing ? "Assunto atualizado." : "Assunto adicionado.");
  });

  $("#competitionForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = $("#competitionName").value.trim();
    if (!name) {
      showToast("Informe o nome do concurso.");
      return;
    }
    state.competitions.push(normalizeCompetition({
      name,
      date: $("#competitionDate").value,
      notes: $("#competitionNotes").value,
    }));
    saveState();
    event.target.reset();
    render();
    showToast("Concurso cadastrado.");
  });

  $("#competitionSubjectForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const competition = getCompetition($("#competitionSelect").value);
    const subjectId = $("#competitionSubjectSelect").value;
    if (!competition || !subjectId) {
      showToast("Selecione um concurso e uma matéria.");
      return;
    }
    if (!competition.subjectIds.includes(subjectId)) {
      competition.subjectIds.push(subjectId);
      competition.updatedAt = new Date().toISOString();
      saveState();
      render();
      showToast("Matéria vinculada ao concurso.");
      return;
    }
    showToast("Esta matéria já está vinculada a esse concurso.");
  });

  $("#cancelSubjectEditBtn").addEventListener("click", () => {
    resetSubjectForm();
    saveState();
    showToast("Edicao de materia cancelada.");
  });

  $("#cancelTopicEditBtn").addEventListener("click", () => {
    resetTopicForm();
    saveState();
    showToast("Edicao de assunto cancelada.");
  });

  $("#editalForm").addEventListener("submit", (event) => {
    event.preventDefault();
    saveEditalFromForm();
  });

  $("#editalFile").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
      showToast(isPdf ? "Lendo o PDF do edital..." : "Lendo arquivo do edital...");
      const text = await readEditalFile(file);
      $("#editalText").value = text.slice(0, SOURCE_TEXT_LIMIT);
      if (!$("#editalExamName").value.trim()) {
        $("#editalExamName").value = file.name.replace(/\.[^.]+$/, "");
      }
      showToast(isPdf ? "Texto do PDF extraído. Confira e gere o cronograma." : "Edital carregado. Confira o texto e gere o cronograma.");
    } catch (error) {
      showToast(error.message || "Não foi possível importar o edital.");
    } finally {
      event.target.value = "";
    }
  });

  $("#editalClearBtn").addEventListener("click", () => {
    if (!window.confirm("Limpar o edital importado e o cronograma sugerido?")) return;
    state.edital = normalizeEditalData();
    saveState();
    render();
    showToast("Edital limpo.");
  });

  $("#editalImportPlanBtn").addEventListener("click", importEditalItemsToPlan);

  $("#editalManualForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const subjectName = $("#editalManualSubject").value.trim();
    const topicName = $("#editalManualTopic").value.trim();
    if (!subjectName || !topicName) {
      showToast("Informe materia e assunto para adicionar ao edital.");
      return;
    }
    state.edital = normalizeEditalData(state.edital);
    state.edital.items.push(
      normalizeEditalItem({
        subjectName,
        topicName,
        order: state.edital.items.length,
      })
    );
    state.edital.scopeNote = state.edital.scopeNote || "Cronograma ajustado manualmente pelo usuario.";
    saveState();
    event.target.reset();
    renderEdital();
    showToast("Assunto adicionado ao edital.");
  });

  $("#copyEditalScheduleBtn").addEventListener("click", async () => {
    const text = editalScheduleToText();
    if (!text) {
      showToast("Gere um cronograma antes de copiar.");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast("Cronograma copiado.");
    } catch {
      showToast("Cronograma gerado. Copie manualmente se o navegador bloquear.");
    }
  });

  $("#questionForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const { subjectId, topicId } = resolveSubjectTopic("#questionSubject", "#questionTopic");
    const correct = Number($("#questionCorrect").value);
    const wrong = Number($("#questionWrong").value);
    if (!subjectId || !topicId || correct + wrong <= 0) {
      showToast("Informe ao menos uma questão.");
      return;
    }
    const guessed = Math.min(correct, Math.max(0, Math.round(Number($("#questionGuessed").value) || 0))); // acertos no chute não passam dos acertos
    const existing = state.questionLogs.find((log) => log.id === state.ui.activeQuestionEditId);
    const payload = {
      id: existing?.id || uid(),
      subjectId,
      topicId,
      correct,
      wrong,
      guessed,
      date: $("#questionDate").value || todayISO(),
      notes: $("#questionNotes").value.trim(),
      updatedAt: new Date().toISOString(),
    };
    if (existing) {
      Object.assign(existing, payload);
    } else {
      state.questionLogs.push(payload);
    }
    saveState();
    resetQuestionForm();
    render();
    showToast(existing ? "Lançamento de questões atualizado." : "Questões salvas.");
  });

  $("#questionCancelEditBtn").addEventListener("click", () => {
    resetQuestionForm();
    saveState();
    showToast("Edição de questões cancelada.");
  });

  $("#caseForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const court = normalizeCaseCourtValue($("#caseCourtSelect").value || state.ui.caseFormCourt || state.ui.caseCourt);
    state.ui.caseFormCourt = court;
    const editCourt = normalizeCaseCourtValue(state.ui.activeCaseEditCourt || court);
    state.cases[court] = state.cases[court] || [];
    state.cases[editCourt] = state.cases[editCourt] || [];
    const { subjectId, topicId } = resolveSubjectTopic("#caseSubject", "#caseTopic");
    const summary = sanitizeNoteHTML($("#caseSummaryEditor").innerHTML.trim());
    const title = $("#caseTitle").value.trim();
    if (!title || !richTextHasContent(summary)) {
      showToast("Preencha título e tese/resumo.");
      return;
    }
    const payload = normalizeCaseItem({
      id: uid(),
      subjectId,
      topicId,
      title,
      date: $("#caseDate").value || todayISO(),
      theme: $("#caseTheme").value.trim(),
      summary,
      tags: $("#caseTags").value,
      source: $("#caseSource").value.trim(),
    });
    const existing = state.cases[editCourt].find((item) => item.id === state.ui.activeCaseEditId);
    if (existing) {
      payload.id = existing.id;
      if (editCourt === court) {
        Object.assign(existing, payload);
      } else {
        state.cases[editCourt] = state.cases[editCourt].filter((item) => item.id !== existing.id);
        state.cases[court].push(payload);
      }
    } else {
      state.cases[court].push(payload);
    }
    saveState();
    clearFormDraft("case");
    resetCaseForm({ preserveCourt: true });
    render();
    estruturaCloseModal("case");
    showToast(existing ? "Jurisprudência atualizada." : `Jurisprudência do ${court} salva.`);
  });

  $("#legalMaterialForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const { subjectId, topicId } = resolveSubjectTopic("#legalMaterialSubject", "#legalMaterialTopic");
    const materialType = $("#legalMaterialType").value;
    const existing = state.legalMaterials.find((item) => item.id === state.ui.activeLegalMaterialEditId);
    const releasedImages = existing ? docImgIdsOf(existing) : [];
    const material = normalizeLegalMaterial({
      id: existing?.id || uid(),
      type: materialType,
      subjectId,
      topicId,
      title: $("#legalMaterialTitle").value,
      reference: $("#legalMaterialReference").value,
      content: getLegalMaterialFormContent(materialType),
      source: $("#legalMaterialSource").value,
      createdAt: existing?.createdAt || todayISO(),
      updatedAt: new Date().toISOString(),
    });
    if (existing) {
      Object.assign(existing, material);
    } else {
      state.legalMaterials.push(material);
    }
    saveState();
    if (releasedImages.length) docImgRelease(releasedImages); // imagem trocada ou tirada do documento
    clearFormDraft("legalMaterial");
    resetLegalMaterialForm();
    render();
    estruturaCloseModal("material");
    showToast(existing ? `${legalMaterialTypeLabel(material.type)} atualizada.` : `${legalMaterialTypeLabel(material.type)} salva.`);
  });

  $("#legalMaterialImage").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (file) await setLegalMaterialImageFromFile(file);
    event.target.value = "";
  });

  $("#legalMaterialCancelEditBtn").addEventListener("click", () => {
    clearFormDraft("legalMaterial");
    resetLegalMaterialForm();
    saveState();
    estruturaCloseModal("material");
    showToast("Edição do material cancelada.");
  });

  $("#timerSettingsForm").addEventListener("submit", (event) => {
    event.preventDefault();
    state.settings.focusMinutes = clamp(Number($("#focusMinutes").value), 1, 240);
    state.settings.breakMinutes = clamp(Number($("#breakMinutes").value), 1, 120);
    state.settings.longBreakMinutes = clamp(Number($("#longBreakMinutes").value), 1, 180);
    state.settings.longBreakEveryMinutes = clamp(Number($("#longBreakEveryMinutes").value), 15, 480);
    state.settings.cycles = clamp(Number($("#cycleTotal").value), 1, 8);
    saveState();
    resetTimer();
    render();
    showToast("Pomodoro ajustado.");
  });

  $("#studyLogForm").addEventListener("submit", (event) => {
    event.preventDefault();
    let { subjectId, topicId } = resolveSubjectTopic("#studySubject", "#studyTopic");
    const minutes = Number($("#studyMinutes").value);
    if (!subjectId) {
      showToast("Cadastre e selecione uma matéria para registrar tempo.");
      return;
    }
    const typedTopic = $("#studyNewTopic")?.value || "";
    if (typedTopic.trim() && typeof sessionApplyTypedTopic === "function") {
      const applied = sessionApplyTypedTopic(subjectId, typedTopic);
      if (!applied.ok) {
        showToast(applied.error);
        return;
      }
      subjectId = applied.subjectId;
      topicId = applied.topicId;
      $("#studyNewTopic").value = "";
    }
    if (!Number.isFinite(minutes) || minutes <= 0) {
      showToast("Informe uma quantidade de minutos maior que zero.");
      return;
    }
    const selectedDate = $("#studyDate").value || todayISO();
    const selectedNote = $("#studyNote").value.trim();
    const selectedCompetitionId = $("#studyCompetition")?.value || "";
    const existing = state.studyLogs.find((log) => log.id === state.ui.activeStudyEditId);

    if (existing) {
      existing.subjectId = subjectId;
      existing.topicId = topicId;
      existing.competitionId = selectedCompetitionId;
      existing.minutes = Math.round(minutes);
      existing.date = selectedDate;
      existing.note = selectedNote;
      existing.source = existing.source || "Manual";
      existing.updatedAt = new Date().toISOString();
      state.ui.activeStudyEditId = "";
    } else {
      state.studyLogs.push({
        id: uid(),
        subjectId,
        topicId,
        competitionId: selectedCompetitionId,
        minutes: Math.round(minutes),
        date: selectedDate,
        source: "Manual",
        note: selectedNote,
        createdAt: new Date().toISOString(),
      });
    }
    saveState();
    $("#studySubject").value = subjectId;
    $("#studyTopic").value = topicId;
    if ($("#studyCompetition")) $("#studyCompetition").value = selectedCompetitionId;
    $("#studyMinutes").value = 30;
    $("#studyDate").value = selectedDate;
    $("#studyNote").value = "";
    render();
    showToast(existing ? "Tempo atualizado." : "Tempo registrado.");
  });

  $("#cancelStudyEditBtn").addEventListener("click", () => {
    state.ui.activeStudyEditId = "";
    saveState();
    $("#studyMinutes").value = 30;
    $("#studyDate").value = todayISO();
    $("#studyNote").value = "";
    if ($("#studyCompetition")) $("#studyCompetition").value = "";
    updateStudyLogFormMode();
    showToast("Edicao cancelada.");
  });

  $("#flashcardType").addEventListener("change", syncFlashcardTypeUI);
  $("#flashcardClozeText").addEventListener("input", updateClozeCount);
  $("#flashcardClozeMarkBtn").addEventListener("click", () => {
    const field = $("#flashcardClozeText");
    const { selectionStart: start, selectionEnd: end, value } = field;
    if (start === end) {
      showToast("Selecione no texto a palavra ou o trecho que vai virar lacuna.");
      field.focus();
      return;
    }
    const selected = value.slice(start, end).trim();
    if (!selected || /\[\[|\]\]/.test(selected)) {
      showToast("Selecione um trecho que ainda não seja lacuna.");
      return;
    }
    field.value = `${value.slice(0, start)}[[${selected}]]${value.slice(end)}`;
    field.focus();
    field.setSelectionRange(end + 4, end + 4);
    updateClozeCount();
  });

  $("#flashcardForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const { subjectId, topicId } = resolveSubjectTopic("#flashcardSubject", "#flashcardTopic");
    const type = $("#flashcardType").value === "cloze" ? "cloze" : "basic";
    const back = sanitizeNoteHTML($("#flashcardBackEditor").innerHTML.trim());
    const existing = state.flashcards.find((item) => item.id === state.ui.activeFlashcardEditId);
    let fronts;
    if (type === "cloze") {
      fronts = clozeSplit($("#flashcardClozeText").value);
      if (!subjectId) {
        showToast("Escolha a matéria do flashcard.");
        return;
      }
      if (!fronts.length) {
        showToast("Marque ao menos uma lacuna: selecione o trecho e clique em Marcar lacuna.");
        return;
      }
    } else {
      const front = sanitizeNoteHTML($("#flashcardFrontEditor").innerHTML.trim());
      if (!subjectId || !richTextHasContent(front) || !richTextHasContent(back)) {
        showToast("Preencha matéria, frente e verso do flashcard.");
        return;
      }
      fronts = [front];
    }

    const clozeGroup = type === "cloze" ? existing?.clozeGroup || uid() : "";
    const cards = fronts.map((front) =>
      normalizeFlashcard({
        id: uid(),
        subjectId,
        topicId,
        front,
        back,
        type,
        clozeGroup,
        priority: $("#flashcardPriority").value,
        difficulty: $("#flashcardDifficulty").value,
        createdAt: todayISO(),
        dueDate: todayISO(),
        srs: 1,
        updatedAt: new Date().toISOString(),
      })
    );
    cards.forEach((card, index) => {
      if (index === 0 && existing) {
        Object.assign(existing, {
          ...card,
          id: existing.id,
          createdAt: existing.createdAt || card.createdAt,
          reviews: existing.reviews,
          correct: existing.correct,
          wrong: existing.wrong,
          lastReviewed: existing.lastReviewed,
          nextDueReviewNumber: existing.nextDueReviewNumber,
          dueDate: existing.dueDate,
          srs: existing.srs,
          intervalDays: existing.intervalDays,
          ease: existing.ease,
          lapses: existing.lapses,
          reviewedAt: existing.reviewedAt,
        });
      } else {
        state.flashcards.push(card);
      }
    });
    state.ui.activeFlashcardId = existing?.id || cards[0].id;
    state.ui.flashcardAnswerOpen = false;
    saveState();
    clearFormDraft("flashcard");
    resetFlashcardForm();
    render();
    estruturaCloseModal("flash");
    showToast(existing ? "Flashcard atualizado." : cards.length > 1 ? `${cards.length} flashcards criados, um por lacuna.` : "Flashcard salvo.");
  });

  $("#flashcardSettingsForm").addEventListener("submit", (event) => {
    event.preventDefault();
    state.flashcardSettings.intervals.hard = clamp(Number($("#hardInterval").value), 1, 99);
    state.flashcardSettings.intervals.medium = clamp(Number($("#mediumInterval").value), 1, 99);
    state.flashcardSettings.intervals.easy = clamp(Number($("#easyInterval").value), 1, 99);
    saveState();
    renderFlashcards();
    showToast("Intervalos dos flashcards salvos.");
  });

  $("#flashcardReviewForm").addEventListener("submit", (event) => {
    event.preventDefault();
    updateFlashcardReviewSettings();
  });

  $("#flashcardCancelEditBtn").addEventListener("click", () => {
    clearFormDraft("flashcard");
    resetFlashcardForm();
    saveState();
    renderFlashcards();
    estruturaCloseModal("flash");
    showToast("Edição do flashcard cancelada.");
  });

  ["#flashcardReviewOrder", "#flashcardReviewQueue", "#flashcardReviewScope", "#flashcardReviewSubject", "#flashcardReviewTopic"].forEach((selector) => {
    $(selector).addEventListener("change", () => updateFlashcardReviewSettings());
  });

  $("#categoryForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const category = ensureCategory($("#categoryName").value);
    if (!category) {
      showToast("Informe o nome da categoria.");
      return;
    }
    saveState();
    event.target.reset();
    renderNotes();
    showToast("Categoria adicionada.");
  });

  $("#sourceForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const url = getSafeExternalUrl($("#sourceUrl").value.trim());
    const category = resolveCategory("#sourceCategorySelect", "#sourceCategoryNew");
    const autoSync = $("#sourceAutoSync").checked;
    if (!url) {
      showToast("Informe um link válido para a fonte.");
      return;
    }
    if (!category) {
      showToast("Escolha ou crie uma categoria para a fonte.");
      return;
    }

    const content = sanitizeNoteHTML($("#sourceContentEditor").innerHTML.trim());
    const existing = state.sources.find((source) => source.id === state.ui.activeSourceEditId);
    if (existing) {
      existing.category = category;
      existing.title = $("#sourceTitle").value.trim();
      existing.url = url;
      existing.content = content;
      existing.autoSync = autoSync;
      existing.updatedAt = new Date().toISOString();
      state.ui.activeSourceId = existing.id;
    } else {
      const source = {
        id: uid(),
        category,
        title: $("#sourceTitle").value.trim(),
        url,
        content,
        autoSync,
        createdAt: todayISO(),
        updatedAt: new Date().toISOString(),
      };
      state.sources.push(source);
      state.ui.activeSourceId = source.id;
    }
    state.ui.activeSourceEditId = "";
    saveState();
    clearFormDraft("source");
    resetSourceForm();
    renderNotes();
    showToast(existing ? "Fonte atualizada." : "Fonte salva.");
    if (autoSync && !richTextHasContent(content)) {
      syncSourceFromUrl(state.ui.activeSourceId, { silent: false });
    }
  });

  $("#importSourceUrlBtn").addEventListener("click", importCurrentSourceUrlToForm);

  $("#cancelSourceEditBtn").addEventListener("click", () => {
    state.ui.activeSourceEditId = "";
    saveState();
    clearFormDraft("source");
    resetSourceForm();
    renderNotes();
    showToast("Edição da fonte cancelada.");
  });

  $("#activeSourceSelect").addEventListener("change", (event) => {
    state.ui.activeSourceId = event.target.value;
    saveState();
    renderNotes();
  });

  $("#refreshSourceBtn").addEventListener("click", () => {
    renderSourcePreview();
    showToast("Fonte atualizada na visualização.");
  });

  $$(".highlight-toolbar [data-highlight]").forEach((button) => {
    button.addEventListener("click", () => applyHighlight(button.dataset.highlight));
  });

  $$(".highlight-toolbar [data-source-highlight]").forEach((button) => {
    button.addEventListener("click", () => applyHighlightToEditor("#sourceContentEditor", button.dataset.sourceHighlight, "#sourceHighlightColor"));
  });

  $("#noteForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const title = $("#noteTitle").value.trim();
    const category = resolveCategory("#noteCategorySelect", "#noteCategoryNew");
    const content = sanitizeNoteHTML($("#noteEditor").innerHTML.trim());
    if (!title || !category || !content) {
      showToast("Preencha título, categoria e anotação.");
      return;
    }

    const existing = state.notes.find((note) => note.id === state.ui.activeNoteId);
    if (existing) {
      existing.title = title;
      existing.category = category;
      existing.sourceId = $("#noteSource").value;
      existing.content = content;
      existing.updatedAt = new Date().toISOString();
    } else {
      state.notes.push({
        id: uid(),
        title,
        category,
        sourceId: $("#noteSource").value,
        content,
        createdAt: todayISO(),
        updatedAt: new Date().toISOString(),
      });
    }

    saveState();
    clearFormDraft("note");
    resetNoteForm();
    renderNotes();
    showToast(existing ? "Anotação atualizada." : "Anotação salva.");
  });

  $("#noteCancelEditBtn").addEventListener("click", () => {
    clearFormDraft("note");
    resetNoteForm();
    saveState();
    showToast("Edição da anotação cancelada.");
  });

  $("#musicForm").addEventListener("submit", (event) => {
    event.preventDefault();
    state.media.url = $("#musicUrl").value.trim();
    saveState();
    renderPomodoro();
    showToast(state.media.url ? "Player de música salvo." : "Cole um link para salvar o player.");
  });

  $("#clearMusicBtn").addEventListener("click", () => {
    state.media.url = "";
    saveState();
    renderPomodoro();
    showToast("Player removido.");
  });

  $("#startTimerBtn").addEventListener("click", startTimer);
  $("#pauseTimerBtn").addEventListener("click", pauseTimer);
  $("#skipTimerBtn").addEventListener("click", skipTimerStep);
  $("#tickLofiToggleBtn").addEventListener("click", toggleLofiTick);
  $("#resetTimerBtn").addEventListener("click", resetTimer);
  $("#finishTimerBtn").addEventListener("click", finishTimerManually);
  [
    ["#questionSubject", "#questionTopic", null, { includeEmpty: false }],
    ["#timerSubject", "#timerTopic", renderPomodoro],
    ["#studySubject", "#studyTopic"],
    ["#flashcardSubject", "#flashcardTopic"],
    ["#caseSubject", "#caseTopic"],
    ["#legalMaterialSubject", "#legalMaterialTopic"],
  ].forEach(([subjectSelector, topicSelector, afterSync, syncOptions]) => {
    $(subjectSelector).addEventListener("change", () => {
      syncScopedTopicSelect(subjectSelector, topicSelector, syncOptions || {});
      if (afterSync) afterSync();
    });
  });
  $("#timerTopic").addEventListener("change", renderPomodoro);
  $("#timerCompetition").addEventListener("change", renderPomodoro);
  $("#themeToggleBtn").addEventListener("click", () => {
    state.ui.theme = state.ui.theme === "dark" ? "light" : "dark";
    saveState();
    render();
    showToast(state.ui.theme === "dark" ? "Modo escuro ativado." : "Modo claro ativado.");
  });
  $("#exportBtn").addEventListener("click", exportData);
  $("#importInput").addEventListener("change", importData);
  $("#externalStudyImportInput").addEventListener("change", importExternalStudyFile);
  $("#clearExternalImportPreviewBtn").addEventListener("click", () => {
    renderExternalImportPreview(null);
    showToast("Previa limpa.");
  });
  $("#resetDemoBtn").addEventListener("click", () => {
    if (!window.confirm("Restaurar os dados de exemplo e substituir os dados atuais?")) return;
    state = createSeedState(state.profile);
    saveState();
    resetTimer();
    render();
    showToast("Exemplo restaurado.");
  });
}

function handleAction(action) {
  const id = action.dataset.id;
  const type = action.dataset.action;

  if (type === "downloadBackup") {
    downloadBackupFile();
    return;
  }

  if (type === "scanLocalRecovery") {
    scanLocalRecoveryCandidates();
    return;
  }

  if (type === "createAuxiliaryBackup") {
    createAuxiliaryBackupNow();
    return;
  }

  if (type === "downloadLocalRecovery") {
    downloadLocalRecoveryCandidate(id);
    return;
  }

  if (type === "restoreLocalRecovery") {
    restoreLocalRecoveryCandidate(id);
    return;
  }

  if (type === "loadCloudVersions") {
    loadCloudVersions();
    return;
  }

  if (type === "restoreCloudVersion") {
    restoreCloudVersion(id);
    return;
  }

  if (type === "quickQuestion") {
    const isGuess = action.dataset.result === "guess"; // acertou, mas no chute ou com dúvida
    const isCorrect = action.dataset.result === "correct" || isGuess;
    state.questionLogs.push({
      id: uid(),
      topicId: id,
      correct: isCorrect ? 1 : 0,
      wrong: isCorrect ? 0 : 1,
      guessed: isGuess ? 1 : 0,
      date: todayISO(),
      notes: "Lançamento rápido",
    });
    saveState();
    render();
    showToast(isGuess ? "Acerto no chute registrado (conta como acerto, mas não como domínio)." : isCorrect ? "Acerto registrado." : "Erro registrado.");
    return;
  }

  if (type === "quickStudy") {
    state.studyLogs.push({ id: uid(), topicId: id, minutes: 25, date: todayISO(), source: "Manual", note: "Lançamento rápido" });
    saveState();
    render();
    showToast("25 minutos registrados.");
    return;
  }

  if (type === "showFlashcardAnswer") {
    state.ui.activeFlashcardId = id;
    state.ui.flashcardAnswerOpen = true;
    saveState();
    renderFlashcards();
    return;
  }

  if (type === "reviewFlashcard") {
    const grade = action.dataset.grade || (action.dataset.result === "correct" ? "good" : "again");
    const result = reviewFlashcard(id, grade);
    if (result) showToast(grade === "again" ? "Errei: o cartão volta ainda hoje." : `Próxima revisão ${result.intervalDays <= 1 ? "" : "em "}${result.intervalDays === 1 ? "amanhã" : srsIntervalLabel(result.intervalDays)}.`);
    return;
  }

  if (type === "setFlashcardDifficulty") {
    const card = state.flashcards.find((item) => item.id === id);
    if (!card) return;
    card.difficulty = action.dataset.difficulty || "medium";
    saveState();
    renderFlashcards();
    showToast(`Dificuldade alterada para ${difficultyLabel(card.difficulty)}.`);
    return;
  }

  if (type === "nextFlashcard") {
    const next = getFlashcardReviewQueue(getDueFlashcards(), state.ui.activeFlashcardId)[0];
    state.ui.activeFlashcardId = next?.id || "";
    state.ui.flashcardAnswerOpen = false;
    saveState();
    renderFlashcards();
    return;
  }

  if (type === "studyFlashcard") {
    const card = state.flashcards.find((item) => item.id === id);
    if (!card) return;
    if (!flashcardIsDue(card)) {
      showToast(`Este flashcard volta ${srsDueLabel(card, todayISO())}.`);
      return;
    }
    const subjectId = getEntrySubjectId(card);
    state.ui.flashcardReviewScope = card.topicId ? "topic" : "subject";
    state.ui.flashcardReviewTopicId = card.topicId || state.ui.flashcardReviewTopicId || "";
    state.ui.flashcardReviewSubjectId = subjectId || state.ui.flashcardReviewSubjectId || "";
    state.ui.activeFlashcardId = id;
    state.ui.flashcardAnswerOpen = false;
    state.ui.view = "flashcards";
    saveState();
    render();
    return;
  }

  if (type === "editFlashcard") {
    const card = state.flashcards.find((item) => item.id === id);
    if (!card) return;
    state.ui.view = "flashcards";
    state.ui.activeFlashcardId = id;
    state.ui.activeFlashcardEditId = id;
    state.ui.flashcardAnswerOpen = false;
    saveState();
    render();
    fillFlashcardForm(card);
    saveState();
    estruturaOpenModal("flash", { returnFocus: action });
    showToast("Flashcard carregado para edição.");
    return;
  }

  if (type === "deleteFlashcard") {
    state.flashcards = state.flashcards.filter((card) => card.id !== id);
    if (state.ui.activeFlashcardId === id) {
      state.ui.activeFlashcardId = "";
      state.ui.flashcardAnswerOpen = false;
    }
    if (state.ui.activeFlashcardEditId === id) {
      resetFlashcardForm();
    }
    saveState();
    render();
    showToast("Flashcard excluído.");
    return;
  }

  if (type === "deleteCategory") {
    const category = action.dataset.category;
    if (!category) return;
    if (!window.confirm("Excluir esta categoria? As fontes e anotações dela ficarão como Sem categoria.")) return;
    state.categories = (state.categories || []).filter((item) => item !== category);
    state.sources = state.sources.map((source) => (source.category === category ? { ...source, category: "Sem categoria" } : source));
    state.notes = state.notes.map((note) => (note.category === category ? { ...note, category: "Sem categoria" } : note));
    saveState();
    renderNotes();
    showToast("Categoria excluída.");
    return;
  }

  if (type === "selectSource") {
    state.ui.activeSourceId = id;
    saveState();
    renderNotes();
    showToast("Fonte selecionada.");
    return;
  }

  if (type === "editSource") {
    const source = getSource(id);
    if (!source) return;
    state.ui.activeSourceId = id;
    state.ui.activeSourceEditId = id;
    saveState();
    renderNotes();
    fillSourceForm(source);
    $("#sourceForm").scrollIntoView({ behavior: "smooth", block: "start" });
    showToast("Fonte carregada para edição.");
    return;
  }

  if (type === "syncSource") {
    syncSourceFromUrl(id, { silent: false });
    return;
  }

  if (type === "applySourceSync") {
    const source = getSource(id);
    if (!source || !source.pendingContent) return;
    if (!window.confirm("Aplicar o texto atualizado? Isso substitui o texto atual do leitor e pode remover grifos existentes.")) return;
    applySyncedContent(source, source.pendingContent, source.pendingSyncHash || sourceContentHash(source.pendingContent));
    source.lastSyncStatus = "Atualização aplicada";
    source.updatedAt = new Date().toISOString();
    saveState();
    renderNotes();
    showToast("Texto atualizado aplicado à fonte.");
    return;
  }

  if (type === "saveSourceReader") {
    const source = getSource(id);
    if (!source) return;
    source.content = sanitizeNoteHTML($("#activeSourceReader")?.innerHTML.trim() || "");
    source.updatedAt = new Date().toISOString();
    saveState();
    renderNotes();
    showToast("Grifos salvos nesta fonte.");
    return;
  }

  if (type === "clearSourceContent") {
    const source = getSource(id);
    if (!source) return;
    if (!window.confirm("Limpar o texto colado, grifos e conteúdo sincronizado desta fonte? O cadastro da fonte será mantido.")) return;
    source.content = "";
    source.lastImportedContent = "";
    source.pendingContent = "";
    source.lastSyncHash = "";
    source.appliedSyncHash = "";
    source.pendingSyncHash = "";
    source.pendingSyncedAt = "";
    source.lastSyncStatus = "Texto removido";
    source.lastSyncError = "";
    source.updatedAt = new Date().toISOString();
    saveState();
    renderNotes();
    showToast("Texto da fonte removido.");
    return;
  }

  if (type === "useSourceInNote") {
    state.ui.activeSourceId = id;
    $("#noteSource").value = id;
    const source = getSource(id);
    if (source && !resolveCategory("#noteCategorySelect", "#noteCategoryNew")) setCategoryFields("note", source.category);
    saveState();
    renderSourcePreview();
    showToast("Fonte vinculada à anotação.");
    return;
  }

  if (type === "deleteSource") {
    if (!window.confirm("Excluir esta fonte/site e os grifos salvos nela? As anotações vinculadas serão mantidas sem fonte.")) return;
    state.sources = state.sources.filter((source) => source.id !== id);
    state.notes = state.notes.map((note) => (note.sourceId === id ? { ...note, sourceId: "" } : note));
    if (state.ui.activeSourceId === id) state.ui.activeSourceId = "";
    if (state.ui.activeSourceEditId === id) state.ui.activeSourceEditId = "";
    saveState();
    resetSourceForm();
    renderNotes();
    showToast("Fonte removida.");
    return;
  }

  if (type === "editNote") {
    const note = state.notes.find((item) => item.id === id);
    if (!note) return;
    state.ui.activeNoteId = id;
    $("#noteTitle").value = note.title;
    setCategoryFields("note", note.category);
    $("#noteSource").value = note.sourceId || "";
    $("#noteEditor").innerHTML = sanitizeNoteHTML(note.content || "");
    updateNoteFormMode();
    saveState();
    $("#noteForm").scrollIntoView({ behavior: "smooth", block: "start" });
    showToast("Anotação carregada para edição.");
    return;
  }

  if (type === "deleteNote") {
    state.notes = state.notes.filter((note) => note.id !== id);
    if (state.ui.activeNoteId === id) resetNoteForm();
    saveState();
    renderNotes();
    showToast("Anotação excluída.");
    return;
  }

  if (type === "deleteGoal") {
    state.goals = state.goals.filter((goal) => goal.id !== id);
    saveState();
    renderGoals();
    showToast("Objetivo excluído.");
    return;
  }

  if (type === "deleteCompetition") {
    if (!window.confirm("Excluir este concurso? Os tempos registrados serão mantidos sem vínculo de concurso.")) return;
    state.competitions = state.competitions.filter((competition) => competition.id !== id);
    state.studyLogs = state.studyLogs.map((log) => (log.competitionId === id ? { ...log, competitionId: "" } : log));
    if (state.ui.reportCompetitionId === id) state.ui.reportCompetitionId = "";
    saveState();
    render();
    showToast("Concurso excluído.");
    return;
  }

  if (type === "unlinkCompetitionSubject") {
    const competition = getCompetition(id);
    const subjectId = action.dataset.subjectId || "";
    if (!competition || !subjectId) return;
    competition.subjectIds = competition.subjectIds.filter((item) => item !== subjectId);
    competition.updatedAt = new Date().toISOString();
    saveState();
    render();
    showToast("Vínculo removido.");
    return;
  }

  if (type === "editSubject") {
    const subject = state.subjects.find((item) => item.id === id);
    if (!subject) return;
    state.ui.view = "plano";
    fillSubjectForm(subject);
    saveState();
    $("#subjectForm").scrollIntoView({ behavior: "smooth", block: "start" });
    showToast("Materia carregada para edicao.");
    return;
  }

  if (type === "editTopic") {
    const topic = state.topics.find((item) => item.id === id);
    if (!topic) return;
    state.ui.view = "plano";
    fillTopicForm(topic);
    saveState();
    $("#topicForm").scrollIntoView({ behavior: "smooth", block: "start" });
    showToast("Assunto carregado para edicao.");
    return;
  }

  if (type === "deleteSubject") {
    if (!window.confirm("Excluir esta matéria e seus assuntos?")) return;
    if (typeof cycleDropRevisionsOf === "function") cycleDropRevisionsOf({ subjectId: id });
    const shouldResetSubjectForm = state.ui.activeSubjectEditId === id;
    const shouldResetTopicForm = state.topics.some((topic) => topic.subjectId === id && topic.id === state.ui.activeTopicEditId);
    if (shouldResetSubjectForm) state.ui.activeSubjectEditId = "";
    state.subjects = state.subjects.filter((subject) => subject.id !== id);
    state.topics = state.topics.filter((topic) => topic.subjectId !== id);
    state.questionLogs = state.questionLogs.filter((log) => getEntrySubjectId(log) !== id);
    state.studyLogs = state.studyLogs.filter((log) => getEntrySubjectId(log) !== id);
    state.flashcards = state.flashcards.filter((card) => getEntrySubjectId(card) !== id);
    state.competitions = state.competitions.map((competition) => ({
      ...competition,
      subjectIds: competition.subjectIds.filter((subjectId) => subjectId !== id),
    }));
    state.legalMaterials = state.legalMaterials.map((item) => (getEntrySubjectId(item) === id ? { ...item, subjectId: "", topicId: "" } : item));
    if (state.flashcards.every((card) => card.id !== state.ui.activeFlashcardId)) state.ui.activeFlashcardId = "";
    if (state.ui.activeTopicEditId && !state.topics.some((topic) => topic.id === state.ui.activeTopicEditId)) state.ui.activeTopicEditId = "";
    Object.keys(state.cases).forEach((court) => {
      state.cases[court] = state.cases[court].map((item) => (getEntrySubjectId(item) === id ? { ...item, subjectId: "", topicId: "" } : item));
    });
    saveState();
    if (shouldResetSubjectForm) resetSubjectForm();
    if (shouldResetTopicForm) resetTopicForm();
    render();
    showToast("Matéria excluída.");
    return;
  }

  if (type === "deleteTopic") {
    const topic = state.topics.find((item) => item.id === id);
    if (!topic) return;
    if (!window.confirm("Excluir este assunto? Os estudos, questões e flashcards vinculados serão mantidos na matéria.")) return;
    const shouldResetTopicForm = state.ui.activeTopicEditId === id;
    if (shouldResetTopicForm) state.ui.activeTopicEditId = "";
    if (typeof cycleDropRevisionsOf === "function") cycleDropRevisionsOf({ subjectId: topic.subjectId, topicId: id });
    state.topics = state.topics.filter((topic) => topic.id !== id);
    state.questionLogs = state.questionLogs.map((log) => (log.topicId === id ? { ...log, subjectId: log.subjectId || topic.subjectId, topicId: "" } : log));
    state.studyLogs = state.studyLogs.map((log) => (log.topicId === id ? { ...log, subjectId: log.subjectId || topic.subjectId, topicId: "" } : log));
    state.flashcards = state.flashcards.map((card) => (card.topicId === id ? { ...card, subjectId: card.subjectId || topic.subjectId, topicId: "" } : card));
    state.legalMaterials = state.legalMaterials.map((item) => (item.topicId === id ? { ...item, subjectId: getEntrySubjectId(item) || topic.subjectId, topicId: "" } : item));
    if (state.flashcards.every((card) => card.id !== state.ui.activeFlashcardId)) state.ui.activeFlashcardId = "";
    Object.keys(state.cases).forEach((court) => {
      state.cases[court] = state.cases[court].map((item) => (item.topicId === id ? { ...item, subjectId: getEntrySubjectId(item) || topic.subjectId, topicId: "" } : item));
    });
    saveState();
    if (shouldResetTopicForm) resetTopicForm();
    render();
    showToast("Assunto excluído.");
    return;
  }

  if (type === "deleteQuestion") {
    state.questionLogs = state.questionLogs.filter((log) => log.id !== id);
    if (state.ui.activeQuestionEditId === id) resetQuestionForm();
    saveState();
    render();
    showToast("Lançamento removido.");
    return;
  }

  if (type === "editQuestion") {
    const log = state.questionLogs.find((item) => item.id === id);
    if (!log) return;
    state.ui.view = "questoes";
    saveState();
    render();
    fillQuestionForm(log);
    $("#questionForm").scrollIntoView({ behavior: "smooth", block: "start" });
    showToast("Lançamento carregado para edição.");
    return;
  }

  if (type === "deleteEditalItem") {
    state.edital = normalizeEditalData({
      ...state.edital,
      items: (state.edital.items || []).filter((item) => item.id !== id).map((item, index) => ({ ...item, order: index })),
    });
    saveState();
    renderEdital();
    renderDailyReview();
    showToast("Assunto removido do edital.");
    return;
  }

  if (type === "editStudy") {
    const log = state.studyLogs.find((item) => item.id === id);
    if (!log) return;
    fillStudyLogForm(log);
    saveState();
    $("#studyLogForm").scrollIntoView({ behavior: "smooth", block: "start" });
    showToast("Tempo carregado para edicao.");
    return;
  }

  if (type === "deleteStudy") {
    state.studyLogs = state.studyLogs.filter((log) => log.id !== id);
    if (state.ui.activeStudyEditId === id) {
      state.ui.activeStudyEditId = "";
      updateStudyLogFormMode();
    }
    saveState();
    render();
    showToast("Sessão removida.");
    return;
  }

  if (type === "editCase") {
    const court = action.dataset.court;
    const item = state.cases[court]?.find((caseItem) => caseItem.id === id);
    if (!item) return;
    state.ui.view = "jurisprudencias";
    state.ui.caseCourt = normalizeCaseCourtValue(court);
    state.ui.caseSearchScope = "current";
    state.ui.activeCaseEditId = id;
    state.ui.activeCaseEditCourt = normalizeCaseCourtValue(court);
    saveState();
    render();
    fillCaseForm(item, court);
    saveState();
    estruturaOpenModal("case", { returnFocus: action });
    showToast("Jurisprudência carregada para edição.");
    return;
  }

  if (type === "deleteCase") {
    const court = action.dataset.court;
    const releasedImages = docImgIdsOf((state.cases[court] || []).find((item) => item.id === id));
    state.cases[court] = state.cases[court].filter((item) => item.id !== id);
    if (state.ui.activeCaseEditId === id && (!state.ui.activeCaseEditCourt || state.ui.activeCaseEditCourt === court)) {
      resetCaseForm();
    }
    saveState();
    docImgRelease(releasedImages);
    renderCases();
    showToast("Jurisprudência removida.");
    return;
  }

  if (type === "copyLegalMaterial") {
    copyLegalMaterial(id, "rich");
    return;
  }

  if (type === "copyLegalMaterialText") {
    copyLegalMaterial(id, "text");
    return;
  }

  if (type === "downloadLegalMaterial") {
    downloadLegalMaterial(id);
    return;
  }

  if (type === "editLegalMaterial") {
    const item = getLegalMaterial(id);
    if (!item) return;
    state.ui.view = "jurisprudencias";
    saveState();
    render();
    fillLegalMaterialForm(item);
    saveState();
    estruturaUI.jurisSection = "material";
    estruturaOpenModal("material", { returnFocus: action });
    showToast(`${legalMaterialTypeLabel(item.type)} carregada para edição.`);
    return;
  }

  if (type === "deleteLegalMaterial") {
    if (!window.confirm("Excluir este material?")) return;
    const releasedImages = docImgIdsOf(state.legalMaterials.find((item) => item.id === id));
    state.legalMaterials = state.legalMaterials.filter((item) => item.id !== id);
    if (state.ui.activeLegalMaterialEditId === id) resetLegalMaterialForm();
    saveState();
    docImgRelease(releasedImages);
    renderCases();
    showToast("Material removido.");
    return;
  }
}

async function exportData() {
  const prints = typeof erroPrintsExport === "function" ? await erroPrintsExport(state) : {};
  const blob = new Blob([JSON.stringify(Object.keys(prints).length ? { ...state, __prints: prints } : state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `estudos-track-${todayISO()}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
  if (typeof cycleMarkBackup === "function") cycleMarkBackup();
}

function createBackupPayload(extra = {}) {
  return JSON.stringify(
    {
      app: "estudos-track",
      version: 2,
      exportedAt: new Date().toISOString(),
      data: state,
      ...extra,
    },
    null,
    2
  );
}

async function downloadBackupFile() {
  $("#backupCode").value = createBackupPayload(); // o código para copiar não leva os prints (seriam gigantes)
  const prints = typeof erroPrintsExport === "function" ? await erroPrintsExport(state) : {};
  const payload = createBackupPayload(Object.keys(prints).length ? { prints } : {});
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `estudos-track-backup-${todayISO()}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
  const printCount = Object.keys(prints).length;
  showToast(printCount ? `Arquivo de backup baixado, com ${printCount} print${printCount === 1 ? "" : "s"} do caderno.` : "Arquivo de backup baixado.");
  if (typeof cycleMarkBackup === "function") cycleMarkBackup();
}

const BACKUP_KNOWN_LISTS = ["subjects", "topics", "studyLogs", "questionLogs", "flashcards", "sources", "notes", "goals", "competitions", "legalMaterials", "revisions", "errorNotebook", "lawPlans"];

/** Confere se o texto é mesmo um backup do app (e não um JSON qualquer, que viraria um estado vazio). */
function inspectBackupText(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text || ""));
  } catch {
    return { ok: false };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false };
  const payload = parsed.data && typeof parsed.data === "object" && !Array.isArray(parsed.data) ? parsed.data : parsed;
  const recognized = BACKUP_KNOWN_LISTS.some((key) => Array.isArray(payload[key])) || Boolean(payload.cases && typeof payload.cases === "object");
  if (!recognized) return { ok: false };
  return { ok: true, payload, prints: parsed.prints || parsed.__prints || null, exportedAt: parsed.exportedAt || payload.meta?.localSavedAt || "" };
}

/**
 * Restaura um backup (arquivo ou código colado): confere o conteúdo, mostra o que vai entrar,
 * pede confirmação, guarda uma cópia dos dados atuais no cofre e só então troca o estado.
 */
async function applyBackupText(text, { success, invalid }) {
  const info = inspectBackupText(text);
  let restored = null;
  if (info.ok) {
    try {
      restored = normalizeState(info.payload);
    } catch {
      restored = null;
    }
  }
  if (!restored) {
    showToast(invalid);
    return false;
  }
  const counts = getRecoveryDataCounts(restored).filter((item) => item.count > 0).map((item) => `${item.label}: ${item.count}`).join(", ") || "nenhum dado de estudo";
  const printCount = info.prints && typeof info.prints === "object" ? Object.keys(info.prints).length : 0;
  const when = info.exportedAt && Number.isFinite(Date.parse(info.exportedAt)) ? ` (de ${new Date(info.exportedAt).toLocaleString("pt-BR")})` : "";
  const confirmed = window.confirm(
    `Restaurar este backup${when}?\n\nConteudo: ${counts}${printCount ? `; ${printCount} print(s) do caderno` : ""}.\n\nIsso substitui os dados abertos agora (${getRecoveryDataTotal(state)} itens). Antes, o app guarda uma copia dos dados atuais no cofre automatico, para voce poder voltar atras.`
  );
  if (!confirmed) return false;
  if (stateHasMeaningfulData(state)) {
    const safety = await writeAuxiliaryBackupSnapshot(JSON.stringify(state), new Date().toISOString(), { force: true, kind: "antes-de-restaurar" });
    if (!safety && !window.confirm("Nao consegui guardar uma copia dos dados atuais antes de restaurar. Continuar mesmo assim? Se tiver duvida, cancele e baixe um backup primeiro.")) return false;
  }
  if (printCount && typeof erroPrintsRestore === "function") await erroPrintsRestore(info.prints);
  restored.profile = makeProfile(state.profile);
  state = restored;
  saveState();
  resetTimer();
  render();
  showToast(success);
  return true;
}

function restoreBackupFromText(text) {
  return applyBackupText(text, { success: "Backup restaurado.", invalid: "Backup inválido. Cole um JSON gerado pelo app." });
}

function importData(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => applyBackupText(String(reader.result), { success: "Dados importados.", invalid: "Arquivo inválido." });
  reader.readAsText(file);
  event.target.value = "";
}

if (state.ui.view === "relatorios") reportResetToToday();
attachEvents();
bindCycleEvents();
bindEstruturaEvents();
resetTimer();
render();
initializeSupabaseAuth();
migrateAuxiliaryBackupsToIndexedDB();
