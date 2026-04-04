const {
  STAT_META,
  QUEST_FILTERS,
  AVATAR_META,
  NOTIFICATION_LABELS,
  escapeHtml,
  dateTime,
  dayLabel,
  typeLabel,
  popupKindLabel
} = window.LifeRPGMeta;

const QUEST_FILTER_UI = {
  main: { icon: "🏁", shortLabel: "Главн." },
  side: { icon: "✨", shortLabel: "Побоч." },
  daily: { icon: "☀️", shortLabel: "День" },
  life: { icon: "🧭", shortLabel: "Жизнь" },
  global: { icon: "🎯", shortLabel: "Глоб." },
  completed: { icon: "✓", shortLabel: "Готово" }
};

const HOME_STATS_ORDER = ["body", "mind", "finance", "discipline", "order"];

const app = {
  data: null,
  health: { openai: false },
  ui: {
    currentTab: "home",
    questFilter: "main",
    notificationsOpen: false,
    statKey: null,
    draft: "",
    error: "",
    sending: false,
    activePopups: [],
    popupTimers: {},
    highlightQuestId: null,
    flashStats: [],
    chatScroll: null
  }
};

const refs = {
  content: document.getElementById("content"),
  bottomNav: document.getElementById("bottomNav"),
  notifyBtn: document.getElementById("notifyBtn"),
  notifyCount: document.getElementById("notifyCount"),
  resetBtn: document.getElementById("resetDemo"),
  overlayRoot: document.getElementById("overlayRoot")
};

init();

function init() {
  bindEvents();
  render();
  fetchHealth();
  fetchState();
  window.setInterval(() => fetchState(true), 12000);
}

function bindEvents() {
  refs.bottomNav.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-tab]");
    if (!button) return;
    app.ui.currentTab = button.dataset.tab;
    render();
  });

  refs.notifyBtn.addEventListener("click", async () => {
    app.ui.notificationsOpen = !app.ui.notificationsOpen;
    render();
    if (app.ui.notificationsOpen && app.data?.derived?.unreadCount) {
      try {
        const payload = await api("/api/notifications/read", { method: "POST", body: JSON.stringify({}) });
        applyPayload(payload);
      } catch (error) {
        setError(error.message);
      }
    }
  });

  refs.resetBtn.addEventListener("click", async () => {
    try {
      const payload = await api("/api/reset", { method: "POST", body: JSON.stringify({}) });
      app.ui.questFilter = "main";
      app.ui.currentTab = "home";
      clearAllPopups();
      applyPayload(payload);
    } catch (error) {
      setError(error.message);
    }
  });

  document.addEventListener("click", handleDocumentClick);
  document.addEventListener("input", handleDocumentInput);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (app.ui.activePopups.length) closePopup();
    else if (app.ui.statKey) {
      app.ui.statKey = null;
      renderOverlays();
    } else if (app.ui.notificationsOpen) {
      app.ui.notificationsOpen = false;
      renderOverlays();
    }
  });
}

function handleDocumentInput(event) {
  if (event.target.id === "assistantInput") {
    app.ui.draft = event.target.value;
  }
}

async function handleDocumentClick(event) {
  const actionNode = event.target.closest("[data-action]");
  if (!actionNode) return;
  const action = actionNode.dataset.action;

  if (action === "set-filter") {
    app.ui.questFilter = actionNode.dataset.filter;
    render();
    return;
  }

  if (action === "show-stat") {
    app.ui.statKey = actionNode.dataset.stat;
    renderOverlays();
    return;
  }

  if (action === "open-assistant") {
    app.ui.currentTab = "assistant";
    render();
    return;
  }

  if (action === "quick-draft") {
    app.ui.currentTab = "assistant";
    app.ui.draft = actionNode.dataset.text || "";
    render();
    const input = document.getElementById("assistantInput");
    if (input) input.focus();
    return;
  }

  if (action === "complete-quest") {
    await runMutation("/api/complete", { questId: actionNode.dataset.questId });
    return;
  }

  if (action === "toggle-step") {
    await runMutation("/api/quests/step-toggle", {
      questId: actionNode.dataset.questId,
      stepId: actionNode.dataset.stepId
    });
    return;
  }

  if (action === "redeem-reward") {
    await runMutation("/api/rewards/redeem", { rewardId: actionNode.dataset.rewardId });
    return;
  }

  if (action === "confirm-proposal") {
    await runMutation("/api/assistant/confirm", { proposalId: actionNode.dataset.proposalId });
    return;
  }

  if (action === "dismiss-proposal") {
    await runMutation("/api/assistant/dismiss", { proposalId: actionNode.dataset.proposalId });
    return;
  }

  if (action === "send-assistant") {
    await sendAssistant();
    return;
  }

  if (action === "close-popup") {
    closePopup(actionNode.dataset.popupId);
    return;
  }

  if (action === "close-notifications") {
    app.ui.notificationsOpen = false;
    renderOverlays();
    return;
  }

  if (action === "close-stat") {
    app.ui.statKey = null;
    renderOverlays();
  }
}

async function fetchHealth() {
  try {
    app.health = await api("/api/health");
    render();
  } catch {
    app.health = { openai: false };
  }
}

async function fetchState(silent = false) {
  try {
    const payload = await api("/api/state");
    applyPayload(payload, { silent });
  } catch (error) {
    if (!silent) setError(error.message);
  }
}

async function runMutation(path, body) {
  try {
    const payload = await api(path, { method: "POST", body: JSON.stringify(body) });
    applyPayload(payload);
  } catch (error) {
    setError(error.message);
  }
}

async function sendAssistant() {
  const messageText = app.ui.draft.trim();
  if (!messageText || app.ui.sending) return;
  app.ui.sending = true;
  render();
  try {
    const payload = await api("/api/ai", {
      method: "POST",
      body: JSON.stringify({ message: messageText })
    });
    app.ui.draft = "";
    applyPayload(payload);
  } catch (error) {
    setError(error.message);
  } finally {
    app.ui.sending = false;
    render();
  }
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Не удалось выполнить действие");
  return payload;
}

function applyPayload(payload, options = {}) {
  if (payload.state) app.data = payload.state;
  if (payload.flashStats) flashStats(payload.flashStats);
  if (payload.highlightQuestId) highlightQuest(payload.highlightQuestId);
  if (payload.popups?.length) enqueuePopups(payload.popups);
  if (!options.silent) app.ui.error = "";
  render();
}

function flashStats(statKeys) {
  app.ui.flashStats = statKeys;
  window.clearTimeout(app.ui.flashTimer);
  app.ui.flashTimer = window.setTimeout(() => {
    app.ui.flashStats = [];
    render();
  }, 1800);
}

function highlightQuest(questId) {
  app.ui.highlightQuestId = questId;
  window.clearTimeout(app.ui.highlightTimer);
  app.ui.highlightTimer = window.setTimeout(() => {
    app.ui.highlightQuestId = null;
    render();
  }, 2200);
}

function enqueuePopups(popups) {
  popups.forEach((popup) => {
    app.ui.activePopups.push(popup);
    window.clearTimeout(app.ui.popupTimers[popup.id]);
    app.ui.popupTimers[popup.id] = window.setTimeout(() => closePopup(popup.id), popup.durationMs || 4200);
  });
  renderOverlays();
}

function closePopup(popupId) {
  const targetId = popupId || app.ui.activePopups[app.ui.activePopups.length - 1]?.id;
  if (!targetId) return;
  window.clearTimeout(app.ui.popupTimers[targetId]);
  delete app.ui.popupTimers[targetId];
  app.ui.activePopups = app.ui.activePopups.filter((item) => item.id !== targetId);
  renderOverlays();
}

function clearAllPopups() {
  Object.values(app.ui.popupTimers).forEach((timer) => window.clearTimeout(timer));
  app.ui.popupTimers = {};
  app.ui.activePopups = [];
}

function render() {
  const chatSnapshot = captureChatSnapshot();
  renderNav();
  renderBell();
  refs.content.innerHTML = app.data ? renderActiveView() : renderLoading();
  restoreChatSnapshot(chatSnapshot);
  renderOverlays();
}

function currentChatMessageKey() {
  const messages = app.data?.assistant?.messages || [];
  const last = messages[messages.length - 1];
  return `${messages.length}:${last?.id || last?.createdAt || ""}`;
}

function captureChatSnapshot() {
  if (app.ui.currentTab !== "assistant") return null;
  const log = refs.content.querySelector(".chat-log");
  if (!log) {
    return {
      stickToBottom: true,
      distanceFromBottom: 0,
      messageKey: currentChatMessageKey()
    };
  }
  const maxScroll = Math.max(0, log.scrollHeight - log.clientHeight);
  return {
    stickToBottom: maxScroll - log.scrollTop < 32,
    distanceFromBottom: maxScroll - log.scrollTop,
    messageKey: currentChatMessageKey()
  };
}

function restoreChatSnapshot(snapshot) {
  if (app.ui.currentTab !== "assistant") return;
  const log = refs.content.querySelector(".chat-log");
  if (!log) return;
  if (!snapshot) {
    log.scrollTop = log.scrollHeight;
    return;
  }
  const maxScroll = Math.max(0, log.scrollHeight - log.clientHeight);
  const hasNewMessage = snapshot.messageKey !== currentChatMessageKey();
  if (snapshot.stickToBottom || hasNewMessage) {
    log.scrollTop = log.scrollHeight;
    return;
  }
  log.scrollTop = Math.max(0, maxScroll - snapshot.distanceFromBottom);
}

function renderNav() {
  refs.bottomNav.querySelectorAll("button[data-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.tab === app.ui.currentTab);
  });
}

function renderBell() {
  const unreadCount = app.data?.derived?.unreadCount || 0;
  refs.notifyCount.textContent = unreadCount ? String(unreadCount) : "";
  refs.notifyCount.classList.toggle("hidden", unreadCount === 0);
  refs.notifyBtn.classList.toggle("active", app.ui.notificationsOpen);
}

function renderLoading() {
  return `
    <section class="surface-card hero-panel loading-card">
      <div class="soft-kicker">Загрузка</div>
      <h1>Поднимаю твою кампанию</h1>
      <p>Считываю общее состояние с сервера, чтобы телефон и компьютер видели один и тот же прогресс.</p>
    </section>`;
}

function renderActiveView() {
  const viewMap = {
    home: renderHomeView,
    quests: renderQuestsView,
    life: renderLifeView,
    rewards: renderRewardsView,
    assistant: renderAssistantView
  };
  return (viewMap[app.ui.currentTab] || renderHomeView)();
}

function renderHomeView() {
  const state = app.data;
  const avatar = AVATAR_META[state.profile.avatarState] || AVATAR_META.base;
  const progress = Math.min(100, Math.round((state.profile.xp / state.profile.xpToNext) * 100));
  const activeMain = state.quests.find((quest) => quest.type === "main" && !quest.completed);
  const campaignGoal = state.quests.find((quest) => quest.type === "global" && !quest.completed)
    || state.quests.find((quest) => quest.type === "life" && !quest.completed);
  const latestReward = state.derived.latestReward;
  const unreadCount = state.derived.unreadCount || 0;

  return `
    ${renderErrorBanner()}
    <section class="reference-home">
      <div class="surface-card home-hud">
        <div class="hud-level">Ур. ${state.profile.level}</div>
        <div class="hud-progress-wrap">
          <div class="hud-progress-label">Опыт ${state.profile.xp} / ${state.profile.xpToNext}</div>
          <div class="hero-progress hud-progress"><span style="width:${progress}%"></span></div>
        </div>
        <div class="hud-counters">
          <div class="hud-counter">
            <span class="hud-counter-icon" aria-hidden="true">💎</span>
            <span>${state.profile.tokens}</span>
          </div>
          <div class="hud-counter">
            <span class="hud-counter-icon" aria-hidden="true">🔔</span>
            <span>${unreadCount}</span>
          </div>
        </div>
      </div>
      <div class="stage-ribbon-wrap">
        <div class="stage-ribbon"><span>${escapeHtml(state.profile.stage)}</span></div>
      </div>
      <section class="surface-card hero-panel hero-panel--reference state-${state.profile.avatarState}">
        <div class="hero-sky-sparkles"></div>
        <div class="hero-birds hero-birds-left"></div>
        <div class="hero-birds hero-birds-right"></div>
        <div class="hero-scene">
          <div class="scene-ring"></div>
          <div class="scene-sun"></div>
          <div class="scene-pier"></div>
          <div class="scene-waterline"></div>
          <div class="avatar-portrait">
            <div class="avatar-orbit"></div>
            <div class="avatar-platform"></div>
            <div class="avatar-platform-shadow"></div>
            <div class="avatar-aura avatar-aura-back"></div>
            <div class="avatar-aura avatar-aura-front"></div>
            <div class="avatar-figure">
              <div class="avatar-presence"></div>
              <img class="hero-avatar" src="${avatar.src}" alt="${escapeHtml(avatar.label)}" />
              <div class="avatar-glasses-glint"></div>
              <div class="avatar-expression" aria-hidden="true">
                <span class="avatar-brow avatar-brow-left"></span>
                <span class="avatar-brow avatar-brow-right"></span>
                <span class="avatar-mouth"></span>
              </div>
              <div class="avatar-shadow"></div>
            </div>
          </div>
        </div>
      </section>
      ${renderAvatarPresenceStrip(avatar)}
      ${renderHomeStatsDeck()}
      <section class="home-summary-grid">
        <article class="surface-card quest-ticket">
          <div class="soft-kicker">Текущий квест</div>
          <h3>${escapeHtml(activeMain?.title || state.profile.currentGoal)}</h3>
          <p>${escapeHtml(activeMain?.description || state.derived.avatarHint)}</p>
          <div class="chip-row">
            <span class="reward-chip">${escapeHtml(state.profile.mood)}</span>
            <span class="reward-chip">Серия ${state.profile.streakDays}</span>
          </div>
        </article>
        <article class="surface-card side-ticket">
          <div class="soft-kicker">Кампания</div>
          <h3>${escapeHtml(campaignGoal?.title || "Новая большая цель")}</h3>
          <p>${latestReward ? escapeHtml(latestReward.title) : "Следующая награда откроется за важный этап."}</p>
          <button class="soft-btn" data-action="open-assistant">К Помощнику</button>
        </article>
      </section>
    </section>`;
}

function renderAvatarPresenceStrip(avatar) {
  const persona = avatar.persona || {};
  const traits = [persona.face, persona.posture, persona.accessory].filter(Boolean);
  return `
    <section class="surface-card avatar-presence-strip">
      <div class="soft-kicker">Состояние героя</div>
      <div class="avatar-presence-head">
        <div>
          <h3>${escapeHtml(persona.title || avatar.label)}</h3>
          <p>${escapeHtml(avatar.hint)}</p>
        </div>
      </div>
      <div class="avatar-trait-row">${traits.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>
    </section>`;
}

function renderHomeStatsDeck() {
  const stats = app.data.profile.stats;
  return `<section class="stats-rack">${HOME_STATS_ORDER.map((key) => {
    const value = stats[key];
    return `
      <button class="stat-card stat-card--reference ${app.ui.flashStats.includes(key) ? "is-flash" : ""}" data-action="show-stat" data-stat="${key}">
        <div class="stat-card-head">
          <span class="stat-icon">${STAT_META[key].icon}</span>
          <span class="stat-label">${STAT_META[key].label}</span>
        </div>
        <div class="stat-value">${value}</div>
        <span class="stat-bar"><span style="width:${Math.min(100, value)}%"></span></span>
      </button>`;
  }).join("")}</section>`;
}

function renderQuestsView() {
  const quests = app.ui.questFilter === "completed"
    ? app.data.quests.filter((quest) => quest.completed)
    : app.data.quests.filter((quest) => quest.type === app.ui.questFilter && !quest.completed);

  return `
    ${renderErrorBanner()}
    <section class="surface-card page-card">
      <div class="page-head">
        <div>
          <div class="soft-kicker">Единый раздел</div>
          <h2>Квесты</h2>
        </div>
        <button class="soft-btn" data-action="quick-draft" data-text="Предложи квест для самой слабой характеристики">Подобрать</button>
      </div>
      <p class="page-copy">Здесь собраны все активные направления без раздвоения между похожими сущностями.</p>
      <div class="filter-row">${Object.entries(QUEST_FILTERS).map(([key, meta]) => `
        <button class="filter-pill ${app.ui.questFilter === key ? "active" : ""}" data-action="set-filter" data-filter="${key}">
          <span class="filter-pill-icon" aria-hidden="true">${QUEST_FILTER_UI[key]?.icon || "•"}</span>
          <span class="filter-pill-label">${escapeHtml(QUEST_FILTER_UI[key]?.shortLabel || meta.label)}</span>
          <span class="filter-pill-count">${app.data.derived.questCounts[key] || 0}</span>
        </button>`).join("")}</div>
    </section>
    <section class="quest-list">${quests.length ? quests.map(renderQuestCard).join("") : `<article class="surface-card empty-card"><h3>Здесь пока пусто</h3><p>Напиши в Помощник, что хочешь сделать, и он превратит это в новый квест.</p></article>`}</section>`;
}

function renderQuestCard(quest) {
  const isCompleted = quest.completed;
  const rewardLines = [
    `+${quest.xp} опыта`,
    ...Object.entries(quest.statGains).map(([key, value]) => `${STAT_META[key].label} +${value}`),
    quest.tokens ? `Жетоны +${quest.tokens}` : null
  ].filter(Boolean);

  return `
    <article class="surface-card quest-card ${app.ui.highlightQuestId === quest.id ? "is-highlight" : ""}">
      <div class="quest-top">
        <div class="quest-icon">${escapeHtml(quest.icon)}</div>
        <div class="quest-main">
          <div class="quest-type">${typeLabel(quest.type)}</div>
          <h3>${escapeHtml(quest.title)}</h3>
          <p>${escapeHtml(quest.description)}</p>
        </div>
        ${isCompleted
          ? `<span class="done-badge">Готово</span>`
          : `<button class="complete-btn" data-action="complete-quest" data-quest-id="${quest.id}">Выполнить</button>`}
      </div>
      <div class="chip-row">${rewardLines.map((item) => `<span class="reward-chip">${escapeHtml(item)}</span>`).join("")}</div>
      ${quest.steps.length ? `<div class="step-list">${quest.steps.map((step) => `
        <button class="step-chip ${step.done ? "done" : ""}" data-action="toggle-step" data-quest-id="${quest.id}" data-step-id="${step.id}">
          <span>${step.done ? "✓" : "○"}</span>${escapeHtml(step.title)}
        </button>`).join("")}</div>` : ""}
      <div class="quest-note">${escapeHtml(quest.aiNote)}</div>
      ${isCompleted && quest.completedAt ? `<div class="quest-time">Завершён ${escapeHtml(dayLabel(quest.completedAt))}</div>` : ""}
    </article>`;
}

function renderLifeView() {
  const unlocked = new Set(app.data.profile.unlockedAvatarStates);
  const strongest = STAT_META[app.data.derived.dominantStat];
  const weakest = STAT_META[app.data.derived.lowestStat];

  return `
    ${renderErrorBanner()}
    <section class="surface-card page-card">
      <div class="soft-kicker">День и состояние</div>
      <h2>День</h2>
      <p class="page-copy">Здесь виден общий ход кампании: какой образ активен, где ты сейчас сильнее и какое место лучше поддержать следующим шагом.</p>
      <div class="life-summary">
        <div class="life-metric"><strong>${app.data.derived.averageStat}</strong><span>средний ритм</span></div>
        <div class="life-metric"><strong>${escapeHtml(strongest.label)}</strong><span>сильная сторона</span></div>
        <div class="life-metric"><strong>${escapeHtml(weakest.label)}</strong><span>зона роста</span></div>
      </div>
    </section>
    <section class="surface-card page-card">
      <div class="page-head">
        <div>
          <div class="soft-kicker">Состояния героя</div>
          <h3>Аватар меняется автоматически</h3>
        </div>
      </div>
      <div class="state-grid">${Object.entries(AVATAR_META).map(([key, meta]) => `
        <article class="state-card ${app.data.profile.avatarState === key ? "current" : ""} ${unlocked.has(key) ? "unlocked" : "locked"}">
          <img src="${meta.src}" alt="${escapeHtml(meta.label)}" />
          <div class="state-card-copy">
            <strong>${escapeHtml(meta.label)}</strong>
            <p>${escapeHtml(meta.hint)}</p>
            <span>${app.data.profile.avatarState === key ? "Текущий образ" : unlocked.has(key) ? "Открыт" : "Закрыт"}</span>
          </div>
        </article>`).join("")}</div>
    </section>`;
}

function renderRewardsView() {
  const completed = app.data.quests.filter((quest) => quest.completed).slice(0, 6);
  const available = app.data.rewards.available;
  const rewards = app.data.rewards.history.slice(0, 6);

  return `
    ${renderErrorBanner()}
    <section class="surface-card page-card">
      <div class="soft-kicker">Сундук кампании</div>
      <h2>Награды</h2>
      <div class="life-summary">
        <div class="life-metric"><strong>${app.data.profile.tokens}</strong><span>жетонов сейчас</span></div>
        <div class="life-metric"><strong>${available.length}</strong><span>открыто наград</span></div>
        <div class="life-metric"><strong>${app.data.derived.questCounts.completed}</strong><span>закрыто квестов</span></div>
      </div>
    </section>
    <section class="surface-card page-card">
      <div class="page-head">
        <div>
          <div class="soft-kicker">Открытые награды</div>
          <h3>Можно забрать за жетоны</h3>
        </div>
      </div>
      <p class="page-copy">${escapeHtml(app.data.derived.protectionNote)}</p>
      <div class="reward-list">${available.length ? available.map((reward) => `
        <article class="reward-card">
          <div>
            <div class="reward-tier">${reward.tier === "large" ? "Большая" : reward.tier === "medium" ? "Средняя" : "Малая"}</div>
            <h4>${escapeHtml(reward.title)}</h4>
            <p>${escapeHtml(reward.description)}</p>
          </div>
          <div class="reward-actions">
            <span class="reward-cost">${reward.cost} жет.</span>
            <button class="soft-btn" data-action="redeem-reward" data-reward-id="${reward.id}">Активировать</button>
          </div>
        </article>`).join("") : `<div class="empty-inline">Пока нет активных наград. Закрой основной квест, уровень или сильную серию, и здесь появится новый вариант.</div>`}</div>
    </section>
    <section class="info-grid">
      <article class="surface-card list-card">
        <div class="page-head"><h3>Недавние победы</h3></div>
        ${completed.length ? completed.map((quest) => `<div class="timeline-item"><strong>${escapeHtml(quest.title)}</strong><span>${escapeHtml(dayLabel(quest.completedAt))}</span></div>`).join("") : `<div class="empty-inline">Здесь появятся закрытые квесты.</div>`}
      </article>
      <article class="surface-card list-card parchment-list-card">
        <div class="page-head"><h3>Уже использованные награды</h3></div>
        ${rewards.length ? rewards.map((reward) => `<div class="timeline-item"><strong>${escapeHtml(reward.title)}</strong><span>${reward.redeemedAt ? escapeHtml(dayLabel(reward.redeemedAt)) : "Готова"}</span></div>`).join("") : `<div class="empty-inline">Пока награды не активированы.</div>`}
      </article>
    </section>`;
}

function renderAssistantView() {
  const messages = app.data.assistant.messages.slice(-10);
  const proposal = app.data.assistant.pendingProposal;

  return `
    ${renderErrorBanner()}
    <section class="surface-card page-card assistant-page">
      <div class="page-head">
        <div>
          <div class="soft-kicker">Личный режим</div>
          <h2>Помощник</h2>
        </div>
        <span class="assistant-status">${app.health.openai ? "Серверный режим" : "Локальный режим"}</span>
      </div>
      <p class="page-copy">Помощник обычно сначала предлагает действие, а уже потом ждёт подтверждения. Это делает систему понятнее и надёжнее.</p>
      <div class="chat-log">${messages.map((item) => `
        <div class="chat-row ${item.role === "assistant" ? "assistant" : "user"}">
          <div class="chat-bubble-meta">${item.role === "assistant" ? "Помощник" : "Ты"}</div>
          <div class="chat-bubble ${item.role === "assistant" ? "assistant" : "user"}">${escapeHtml(item.text)}</div>
        </div>`).join("")}</div>
      ${proposal ? renderProposalCard(proposal) : ""}
      <div class="quick-row">
        <button class="quick-chip" data-action="quick-draft" data-text="Предложи квест для самой слабой характеристики">Слабая характеристика</button>
        <button class="quick-chip" data-action="quick-draft" data-text="Разбей текущую цель на шаги">Разбить цель</button>
        <button class="quick-chip" data-action="quick-draft" data-text="Что можно выбрать как мягкую награду?">Мягкая награда</button>
      </div>
      <div class="assistant-compose">
        <textarea id="assistantInput" placeholder="Например: хочу собрать финансовый план на неделю">${escapeHtml(app.ui.draft)}</textarea>
        <button class="send-btn send-btn--square" data-action="send-assistant" ${app.ui.sending ? "disabled" : ""}>${app.ui.sending ? "..." : "➤"}</button>
      </div>
    </section>`;
}

function renderProposalCard(proposal) {
  const quest = proposal.quest;
  return `
    <article class="proposal-card">
      <div class="soft-kicker">Предложение действия</div>
      <h3>${escapeHtml(quest.title)}</h3>
      <p>${escapeHtml(quest.description)}</p>
      <div class="chip-row">${[
        `+${quest.xp} опыта`,
        ...Object.entries(quest.statGains).map(([key, value]) => `${STAT_META[key].label} +${value}`),
        quest.tokens ? `Жетоны +${quest.tokens}` : null
      ].filter(Boolean).map((item) => `<span class="reward-chip">${escapeHtml(item)}</span>`).join("")}</div>
      ${quest.steps.length ? `<div class="mini-steps">${quest.steps.map((step) => `<span>${escapeHtml(step.title)}</span>`).join("")}</div>` : ""}
      <div class="proposal-actions">
        <button class="send-btn" data-action="confirm-proposal" data-proposal-id="${proposal.id}">Подтвердить</button>
        <button class="soft-btn" data-action="dismiss-proposal" data-proposal-id="${proposal.id}">Пока нет</button>
      </div>
    </article>`;
}

function renderErrorBanner() {
  return app.ui.error
    ? `<section class="surface-card error-card"><strong>Не удалось завершить действие.</strong><p>${escapeHtml(app.ui.error)}</p></section>`
    : "";
}

function renderOverlays() {
  const layers = [];
  if (app.ui.notificationsOpen) layers.push(renderNotifications());
  if (app.ui.statKey) layers.push(renderStatOverlay());
  if (app.ui.activePopups.length) layers.push(renderPopupStack());
  refs.overlayRoot.innerHTML = layers.join("");
}

function renderNotifications() {
  return `
    <div class="overlay-layer">
      <div class="overlay-backdrop" data-action="close-notifications"></div>
      <aside class="overlay-panel notice-panel">
        <div class="panel-head">
          <div>
            <div class="soft-kicker">Колокол</div>
            <h3>Уведомления</h3>
          </div>
          <button class="soft-btn" data-action="close-notifications">Закрыть</button>
        </div>
        <div class="notice-list">${app.data.notifications.length ? app.data.notifications.map((item) => `
          <article class="notice-item ${item.major ? "major" : ""}">
            <div class="notice-meta">${escapeHtml(NOTIFICATION_LABELS[item.type] || "Событие")} · ${escapeHtml(dateTime(item.createdAt))}</div>
            <strong>${escapeHtml(item.title)}</strong>
            <p>${escapeHtml(item.text)}</p>
          </article>`).join("") : `<div class="empty-inline">Здесь пока пусто.</div>`}</div>
      </aside>
    </div>`;
}

function renderStatOverlay() {
  const key = app.ui.statKey;
  const meta = STAT_META[key];
  return `
    <div class="overlay-layer stat-layer">
      <div class="overlay-backdrop" data-action="close-stat"></div>
      <div class="overlay-panel stat-panel">
        <div class="soft-kicker">Характеристика</div>
        <h3>${meta.icon} ${escapeHtml(meta.label)}</h3>
        <p>${escapeHtml(meta.description)}</p>
        <div class="chip-row">
          <span class="reward-chip">Сейчас ${app.data.profile.stats[key]}</span>
          <span class="reward-chip">Средний ритм ${app.data.derived.averageStat}</span>
        </div>
        <button class="send-btn" data-action="close-stat">Понятно</button>
      </div>
    </div>`;
}

function renderPopupStack() {
  return `
    <div class="overlay-layer popup-layer popup-layer--stack">
      <div class="popup-stack">
        ${app.ui.activePopups.map((popup, index) => `
          <div class="overlay-panel popup-panel popup-panel--${escapeHtml(popup.kind)} popup-stack-item" style="--popup-offset:${index * 12}px">
            <div class="soft-kicker popup-kicker">${escapeHtml(popupKindLabel(popup.kind))}</div>
            <h3>${escapeHtml(popup.title)}</h3>
            <p>${escapeHtml(popup.message)}</p>
            <div class="chip-row">${(popup.chips || []).map((chip) => `<span class="reward-chip">${escapeHtml(chip)}</span>`).join("")}</div>
            <button class="send-btn popup-ok-btn" data-action="close-popup" data-popup-id="${escapeHtml(popup.id)}">Понятно</button>
          </div>`).join("")}
      </div>
    </div>`;
}
