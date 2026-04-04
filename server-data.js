const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const STATE_FILE = path.join(__dirname, "server-data", "state.json");

const TYPE_META = {
  main: { label: "Основной", icon: "⚑", xp: 120, tokens: 2 },
  side: { label: "Побочный", icon: "✦", xp: 55, tokens: 1 },
  daily: { label: "Ежедневный", icon: "☀", xp: 32, tokens: 1 },
  life: { label: "Список жизни", icon: "∞", xp: 240, tokens: 4 },
  global: { label: "Глобальная цель", icon: "◈", xp: 260, tokens: 4 }
};

const STAT_META = {
  discipline: { label: "Дисциплина", icon: "✦" },
  body: { label: "Тело", icon: "⟐" },
  mind: { label: "Разум", icon: "◌" },
  finance: { label: "Финансы", icon: "◈" },
  order: { label: "Порядок", icon: "☷" }
};

const AVATAR_STATES = {
  base: { label: "База", hint: "Повседневный спокойный образ." },
  focus: { label: "Фокус", hint: "Более собранная белая рубашка." },
  growth: { label: "Рост", hint: "Оливковая куртка и движение вперёд." },
  body: { label: "Тело", hint: "Более плотная и энергичная подача." },
  mind: { label: "Разум", hint: "Чистый и сдержанный интеллектуальный вайб." },
  finance: { label: "Порядок и финансы", hint: "Собранный премиальный образ." },
  milestone: { label: "Рубеж", hint: "Повышенный статус для серьёзных этапов." },
  rest: { label: "Восстановление", hint: "Мягкий худи-режим без давления." }
};

const SMALL_REWARDS = [
  { title: "20 минут спокойного отдыха без ленты", description: "Пауза без шортсов и без чувства вины.", cost: 0, tags: ["rest"] },
  { title: "Неспешная прогулка с любимым треком", description: "Короткая приятная перезагрузка телом.", cost: 0, tags: ["outside", "rest"] },
  { title: "Одно длинное видео или 15 минут YouTube", description: "Без короткого контента и только по таймеру.", cost: 0, tags: ["screen", "long-video"] },
  { title: "25 минут игры или музыки", description: "Только в рамках небольшого окна, чтобы не расползлось.", cost: 1, tags: ["screen", "game"] },
  { title: "Небольшой сладкий бонус", description: "Только один и только если это не ломает темп.", cost: 1, tags: ["sweet"] }
];

const MEDIUM_REWARDS = [
  { title: "Кофе или лимонад на прогулке", description: "Красивый ритуал за этап, а не импульс.", cost: 4, tags: ["outside", "spend"] },
  { title: "Чистый вечер отдыха без задач", description: "Фильм, музыка или игра без долга на фоне.", cost: 4, tags: ["rest"] },
  { title: "Небольшая вещь для рабочего места", description: "Покупка только если реально укрепляет среду.", cost: 5, tags: ["spend", "workspace"] },
  { title: "Любимая еда без самообвинения", description: "Награда за этап, а не побег от дела.", cost: 5, tags: ["food", "spend"] }
];

const LARGE_REWARDS = [
  { title: "День без обязательств", description: "Осознанная пауза после длинного стабильного блока.", cost: 8, tags: ["rest"] },
  { title: "Перевод в фонд мечты", description: "Официально усилить большую цель деньгами.", cost: 8, tags: ["finance"] },
  { title: "Новая вещь, которую давно хотелось", description: "Только в понятном лимите и без лишнего добора.", cost: 10, tags: ["spend"] },
  { title: "Мини-поездка или событие", description: "Большая награда должна расширять жизнь, а не рассыпать её.", cost: 12, tags: ["experience", "spend"] }
];

function id() {
  return crypto.randomUUID();
}

function num(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function dayKey(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOfDay(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayDiff(fromTimestamp, toTimestamp) {
  return Math.round((startOfDay(toTimestamp) - startOfDay(fromTimestamp)) / 86400000);
}

function unique(items) {
  return Array.from(new Set((items || []).filter(Boolean)));
}

function avgStats(stats) {
  const values = Object.values(stats || {});
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function topStat(stats) {
  return Object.entries(stats || {}).sort((left, right) => right[1] - left[1])[0]?.[0] || "discipline";
}

function lowStat(stats) {
  return Object.entries(stats || {}).sort((left, right) => left[1] - right[1])[0]?.[0] || "discipline";
}

function countDone(state, days) {
  const cutoff = Date.now() - days * 86400000;
  return state.quests.filter((quest) => quest.completed && quest.completedAt && quest.completedAt >= cutoff).length;
}

function unread(state) {
  return state.notifications.filter((item) => !item.read).length;
}

function activeCount(state, type) {
  return state.quests.filter((quest) => quest.type === type && !quest.completed).length;
}

function notify(state, type, title, text, options = {}) {
  state.notifications.unshift({
    id: id(),
    type,
    title,
    text,
    createdAt: options.createdAt || Date.now(),
    read: !!options.read,
    major: !!options.major
  });
  state.notifications = state.notifications.slice(0, 60);
}

function message(role, text, createdAt = Date.now()) {
  return { id: id(), role, text, createdAt };
}

function normalizeGains(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const result = {};
  for (const key of Object.keys(STAT_META)) {
    if (source[key]) {
      result[key] = Math.max(0, num(source[key], 0));
    }
  }
  if (!Object.keys(result).length) {
    result.discipline = 1;
  }
  return result;
}

function questDefaults(type, overrides = {}) {
  const meta = TYPE_META[type] || TYPE_META.main;
  return {
    id: overrides.id || id(),
    type,
    title: overrides.title || "Новый квест",
    description: overrides.description || "",
    xp: num(overrides.xp, meta.xp),
    tokens: Math.max(0, num(overrides.tokens, meta.tokens)),
    icon: overrides.icon || meta.icon,
    statGains: normalizeGains(overrides.statGains),
    aiNote: overrides.aiNote || "",
    rewardPreview: overrides.rewardPreview || "",
    createdAt: num(overrides.createdAt, Date.now()),
    completed: !!overrides.completed,
    completedAt: overrides.completed ? num(overrides.completedAt, Date.now()) : null,
    steps: Array.isArray(overrides.steps) ? overrides.steps.map((step) => ({
      id: step?.id || id(),
      title: step?.title || "Шаг",
      done: !!step?.done
    })) : []
  };
}

function seedQuest(type, data) {
  return questDefaults(type, {
    ...data,
    steps: (data.steps || []).map((title) => ({ id: id(), title, done: false }))
  });
}

function rewardDefaults(tier, raw = {}) {
  const fallbackCost = tier === "large" ? 8 : tier === "medium" ? 4 : 0;
  return {
    id: raw.id || id(),
    tier,
    title: raw.title || "Награда",
    description: raw.description || "",
    cost: Math.max(0, num(raw.cost, fallbackCost)),
    tags: Array.isArray(raw.tags) ? unique(raw.tags) : [],
    unlockedAt: num(raw.unlockedAt, Date.now()),
    redeemedAt: raw.redeemedAt ? num(raw.redeemedAt, Date.now()) : null,
    source: raw.source || "Личное достижение"
  };
}

function initialState() {
  const now = Date.now();
  return decorate({
    profile: {
      level: 5,
      xp: 350,
      xpToNext: 500,
      stage: "Импульс",
      mood: "Спокойный фокус",
      currentGoal: "Собрать личную RPG-систему, которой реально хочется пользоваться",
      tokens: 11,
      streakDays: 3,
      stats: { discipline: 28, body: 24, mind: 31, finance: 18, order: 23 },
      unlockedAvatarStates: ["base", "focus", "growth", "mind", "rest"],
      avatarState: "growth"
    },
    quests: [
      seedQuest("main", {
        title: "Собрать живую версию приложения",
        description: "Довести Life RPG до состояния, когда им удобно пользоваться и с телефона, и с компьютера.",
        xp: 140,
        statGains: { discipline: 3, mind: 3, order: 2 },
        aiNote: "Это шаг к системе, которая действительно будет помогать тебе держать ритм.",
        rewardPreview: "После блока подойдёт прогулка или отдых без ленты.",
        createdAt: now - 5 * 86400000,
        steps: ["Собрать единый экран квестов", "Починить общий серверный стейт", "Довести попапы и уведомления"]
      }),
      seedQuest("main", {
        title: "Разобрать финансы недели",
        description: "Увидеть деньги спокойно: лимиты, расходы и один реальный шаг роста.",
        xp: 110,
        statGains: { discipline: 2, finance: 4, order: 2 },
        aiNote: "Чёткие цифры убирают туман и возвращают взрослое ощущение контроля.",
        rewardPreview: "Лучше наградить себя чисто, а не очередной импульсивной тратой.",
        createdAt: now - 4 * 86400000,
        steps: ["Открыть расходы недели", "Назвать один лишний слив", "Выбрать следующий денежный шаг"]
      }),
      seedQuest("side", {
        title: "Прогулка у воды без ленты",
        description: "Короткое полезное ответвление, чтобы вернуть ясность голове и телу.",
        xp: 58,
        statGains: { body: 1, mind: 2 },
        aiNote: "Тихие шаги часто восстанавливают лучше, чем громкая мотивация.",
        rewardPreview: "После такого квеста лучше дать себе воздух и музыку.",
        createdAt: now - 3 * 86400000,
        steps: []
      }),
      seedQuest("daily", {
        title: "25 минут глубокого фокуса",
        description: "Один честный рабочий отрезок без переключений.",
        xp: 34,
        statGains: { discipline: 2, mind: 1 },
        aiNote: "Не нужен идеальный день. Нужен один чистый кусок внимания.",
        rewardPreview: "Подойдёт 20 минут отдыха лёжа или одно длинное видео по таймеру.",
        createdAt: now - 2 * 86400000,
        steps: []
      }),
      seedQuest("daily", {
        title: "Зарядка, вода и короткая прогулка",
        description: "Маленький ежедневный ритуал, чтобы тело не выпадало из кампании.",
        xp: 36,
        statGains: { body: 2, discipline: 1 },
        aiNote: "Тело любит не героизм, а повторяемость.",
        rewardPreview: "После такого лучше мягкое удовольствие, а не шумный слив.",
        createdAt: now - 2 * 86400000,
        steps: []
      }),
      seedQuest("life", {
        title: "Сделать поездку мечты реальным планом",
        description: "Превратить далёкую мечту в конкретный маршрут, бюджет и первый шаг.",
        xp: 260,
        statGains: { mind: 3, finance: 2, discipline: 2 },
        aiNote: "Когда мечта получает структуру, она перестаёт быть декоративной.",
        rewardPreview: "Большие шаги заслуживают красивой и безопасной награды.",
        createdAt: now - 7 * 86400000,
        steps: ["Выбрать маршрут", "Понять сумму и срок", "Сделать первый практический шаг"]
      }),
      seedQuest("global", {
        title: "Собрать фонд на машину без финансового хаоса",
        description: "Вести большую материальную цель отдельно от списка жизни: с цифрами, этапами и понятным горизонтом.",
        xp: 280,
        statGains: { finance: 4, order: 2, discipline: 2 },
        aiNote: "Это не мечта из списка жизни, а большая стратегическая цель. Её лучше двигать отдельно и спокойно.",
        rewardPreview: "Такой этап лучше отмечать чистой средней наградой, а не импульсивной тратой.",
        createdAt: now - 6 * 86400000,
        steps: ["Определить комфортную сумму", "Разбить цель на этапы накопления", "Назначить первый контрольный рубеж"]
      })
    ],
    notifications: [
      { id: id(), type: "system", title: "Система готова", text: "Состояние хранится на сервере и доступно с телефона и компьютера.", createdAt: now - 7200000, read: true, major: true },
      { id: id(), type: "assistant", title: "Помощник на месте", text: "Пиши обычным языком. Я предложу квест, шаги, награду или мягкую корректировку ритма.", createdAt: now - 3600000, read: false, major: true }
    ],
    assistant: {
      messages: [
        message("assistant", "Я рядом. Могу говорить нормально, предлагать квесты и просить подтверждение перед изменениями.", now - 7200000),
        message("assistant", "Если напишешь цель, я превращу её в основной, побочный, ежедневный квест или жизненную цель.", now - 6800000),
        message("assistant", "Награды тоже подбираю аккуратно: без слепого разгона коротким контентом, сладким и лишними тратами.", now - 6400000)
      ],
      pendingProposal: null,
      rewardHistory: [{ id: id(), title: "20 минут спокойного отдыха без ленты", tier: "small", tags: ["rest"], createdAt: now - 86400000, accepted: true }],
      riskProfile: { shortVideoSensitivity: 0.84, sugarSensitivity: 0.55, spendingSensitivity: 0.72 }
    },
    rewards: {
      available: [rewardDefaults("medium", { title: "Чистый вечер отдыха без задач", description: "Фильм, музыка или игра без долга на фоне.", cost: 4, tags: ["rest"], unlockedAt: now - 18000000, source: "За устойчивый темп последних дней" })],
      history: [rewardDefaults("small", { title: "Неспешная прогулка с любимым треком", description: "Небольшая перезагрузка после рабочего блока.", tags: ["outside", "rest"], unlockedAt: now - 3 * 86400000, redeemedAt: now - 3 * 86400000 + 7200000, source: "За выполненный ежедневный квест" })]
    },
    meta: { version: 3, updatedAt: now, lastCompletionAt: now - 9 * 3600000 }
  });
}

function resolveQuestType(raw) {
  const fallback = TYPE_META[raw?.type] ? raw.type : "main";
  if (fallback !== "life") {
    return fallback;
  }
  const text = `${raw?.title || ""} ${raw?.description || ""}`.toLowerCase();
  if (/заработ|доход|накоп|машин|квартир|ипотек|дом\b|купить|капитал|финанс/i.test(text)) {
    return "global";
  }
  return fallback;
}

function normalizeQuest(raw) {
  const type = resolveQuestType(raw);
  const steps = Array.isArray(raw?.steps) ? raw.steps : Array.isArray(raw?.subtasks) ? raw.subtasks : [];
  return questDefaults(type, { ...raw, steps });
}

function normalizeProposal(raw) {
  if (!raw || raw.kind !== "createQuest") {
    return null;
  }
  return {
    id: raw.id || id(),
    kind: "createQuest",
    createdAt: num(raw.createdAt, Date.now()),
    note: raw.note || "",
    quest: normalizeQuest(raw.quest || raw)
  };
}

function streakDays(state) {
  const days = unique(state.quests.filter((quest) => quest.completed && quest.completedAt).map((quest) => startOfDay(quest.completedAt))).sort((a, b) => b - a);
  if (!days.length) {
    return 0;
  }
  let cursor = startOfDay(Date.now());
  if (days[0] !== cursor && days[0] !== cursor - 86400000) {
    return 0;
  }
  if (days[0] === cursor - 86400000) {
    cursor -= 86400000;
  }
  let streak = 0;
  for (const day of days) {
    if (day === cursor) {
      streak += 1;
      cursor -= 86400000;
    } else if (day < cursor) {
      break;
    }
  }
  return streak;
}

function currentGoal(state) {
  return state.quests.find((quest) => quest.type === "main" && !quest.completed)?.title
    || state.quests.find((quest) => quest.type === "global" && !quest.completed)?.title
    || state.quests.find((quest) => quest.type === "life" && !quest.completed)?.title
    || "Выбрать новую осмысленную цель";
}

function unlockAvatars(state) {
  const unlocked = new Set(state.profile.unlockedAvatarStates || []);
  const stats = state.profile.stats;
  const average = avgStats(stats);
  unlocked.add("base");
  unlocked.add("rest");
  if (stats.discipline >= 32) unlocked.add("focus");
  if (average >= 29 || state.profile.level >= 6) unlocked.add("growth");
  if (stats.body >= 34) unlocked.add("body");
  if (stats.mind >= 34) unlocked.add("mind");
  if (stats.finance >= 28 || stats.order >= 30) unlocked.add("finance");
  if (
    state.profile.level >= 9
    || state.profile.tokens >= 18
    || state.quests.some((quest) => (quest.type === "life" || quest.type === "global") && quest.completed)
  ) unlocked.add("milestone");
  state.profile.unlockedAvatarStates = Array.from(unlocked);
}

function stage(state) {
  const average = avgStats(state.profile.stats);
  if (state.profile.level >= 12 || average >= 42) return "Высокий ход";
  if (state.profile.level >= 9 || average >= 35) return "Разгон";
  if (state.profile.level >= 6 || average >= 28) return "Импульс";
  return "Старт";
}

function mood(state) {
  const stats = state.profile.stats;
  const recent = countDone(state, 2);
  if (stats.body < 22 && recent >= 2) return "Нужно восстановление";
  if (recent >= 3) return "Уверенный ход";
  if (stats.discipline < 20 && stats.order < 20) return "Расфокус";
  if (!state.quests.some((quest) => quest.type === "daily" && !quest.completed)) return "Тихий режим";
  return "Спокойный фокус";
}

function avatarState(state) {
  const unlocked = new Set(state.profile.unlockedAvatarStates);
  const stats = state.profile.stats;
  const dominant = topStat(stats);
  const average = avgStats(stats);
  let preferred = "base";
  if (String(state.profile.mood).toLowerCase().includes("восстанов")) preferred = "rest";
  else if (state.profile.level >= 12 || state.profile.tokens >= 22) preferred = "milestone";
  else if ((dominant === "finance" || dominant === "order") && (stats.finance >= 28 || stats.order >= 30)) preferred = "finance";
  else if (dominant === "mind" && stats.mind >= 34) preferred = "mind";
  else if (dominant === "body" && stats.body >= 34) preferred = "body";
  else if (dominant === "discipline" && stats.discipline >= 32) preferred = "focus";
  else if (state.profile.level >= 6 || average >= 29) preferred = "growth";
  if (unlocked.has(preferred)) return preferred;
  return ["growth", "focus", "mind", "finance", "rest", "base"].find((key) => unlocked.has(key)) || "base";
}

function protectionNote(state) {
  const risk = state.assistant.riskProfile;
  const notes = [];
  if (risk.shortVideoSensitivity >= 0.75) notes.push("короткие видео выдаются редко");
  if (risk.spendingSensitivity >= 0.7) notes.push("импульсивные траты подрезаются сильнее обычного");
  if (risk.sugarSensitivity >= 0.55) notes.push("сладкие награды предлагаются осторожно");
  return notes.length ? `Система бережёт тебя: ${notes.join(", ")}.` : "Сейчас система может мягко балансировать отдых и удовольствие без жёстких ограничений.";
}

function decorate(state) {
  unlockAvatars(state);
  state.profile.stage = stage(state);
  state.profile.mood = mood(state);
  state.profile.avatarState = avatarState(state);
  state.profile.streakDays = streakDays(state);
  state.profile.currentGoal = currentGoal(state);
  state.notifications = (state.notifications || []).map((item) => ({
    id: item?.id || id(), type: item?.type || "system", title: item?.title || "Событие", text: item?.text || "", createdAt: num(item?.createdAt || item?.time, Date.now()), read: !!item?.read, major: !!item?.major
  })).sort((a, b) => b.createdAt - a.createdAt).slice(0, 60);
  state.quests = (state.quests || []).map(normalizeQuest).sort((a, b) => (a.completed === b.completed ? b.createdAt - a.createdAt : a.completed ? 1 : -1));
  state.assistant.messages = (state.assistant.messages || []).map((item) => message(item.role || "assistant", item.text || "", num(item.createdAt, Date.now()))).slice(-40);
  state.assistant.pendingProposal = normalizeProposal(state.assistant.pendingProposal);
  state.rewards.available = (state.rewards.available || []).map((reward) => rewardDefaults(reward.tier || "medium", reward)).sort((a, b) => b.unlockedAt - a.unlockedAt).slice(0, 20);
  state.rewards.history = (state.rewards.history || []).map((reward) => rewardDefaults(reward.tier || "small", reward)).sort((a, b) => (b.redeemedAt || 0) - (a.redeemedAt || 0)).slice(0, 20);
  state.meta.version = 3;
  state.meta.updatedAt = num(state.meta.updatedAt, Date.now());
  state.meta.lastCompletionAt = num(state.meta.lastCompletionAt, 0);
  state.derived = {
    unreadCount: unread(state),
    averageStat: Math.round(avgStats(state.profile.stats)),
    dominantStat: topStat(state.profile.stats),
    lowestStat: lowStat(state.profile.stats),
    questCounts: {
      main: activeCount(state, "main"),
      side: activeCount(state, "side"),
      daily: activeCount(state, "daily"),
      life: activeCount(state, "life"),
      global: activeCount(state, "global"),
      completed: state.quests.filter((quest) => quest.completed).length
    },
    avatarStateLabel: AVATAR_STATES[state.profile.avatarState]?.label || AVATAR_STATES.base.label,
    avatarHint: AVATAR_STATES[state.profile.avatarState]?.hint || AVATAR_STATES.base.hint,
    protectionNote: protectionNote(state),
    lifeGoalTitle:
      state.quests.find((quest) => quest.type === "global" && !quest.completed)?.title
      || state.quests.find((quest) => quest.type === "life" && !quest.completed)?.title
      || "Новая большая цель ещё не выбрана",
    latestReward: state.rewards.available[0] || null
  };
  return state;
}

function normalizeState(raw) {
  const seed = initialState();
  if (!raw || typeof raw !== "object") return seed;
  const chatSource = Array.isArray(raw.chat) ? raw.chat : [];
  const state = {
    profile: { ...seed.profile, ...(raw.profile || {}) },
    quests: Array.isArray(raw.quests) ? raw.quests.map(normalizeQuest) : seed.quests,
    notifications: Array.isArray(raw.notifications) ? raw.notifications : seed.notifications,
    assistant: { ...seed.assistant, ...(raw.assistant || {}) },
    rewards: { ...seed.rewards, ...(raw.rewards || {}) },
    meta: { ...seed.meta, ...(raw.meta || {}) }
  };
  state.profile.level = Math.max(1, num(state.profile.level, seed.profile.level));
  state.profile.xp = Math.max(0, num(state.profile.xp, seed.profile.xp));
  state.profile.xpToNext = Math.max(120, num(state.profile.xpToNext, seed.profile.xpToNext));
  state.profile.tokens = Math.max(0, num(state.profile.tokens, seed.profile.tokens));
  state.profile.stats = { ...seed.profile.stats, ...((raw.profile && raw.profile.stats) || {}) };
  state.profile.unlockedAvatarStates = Array.isArray(state.profile.unlockedAvatarStates) ? unique(state.profile.unlockedAvatarStates) : seed.profile.unlockedAvatarStates;
  state.assistant.messages = Array.isArray(state.assistant.messages) && state.assistant.messages.length ? state.assistant.messages : chatSource.length ? chatSource : seed.assistant.messages;
  state.assistant.rewardHistory = Array.isArray(state.assistant.rewardHistory) ? state.assistant.rewardHistory.map((item) => ({ id: item?.id || id(), title: item?.title || "Награда", tier: item?.tier || "small", tags: Array.isArray(item?.tags) ? unique(item.tags) : [], createdAt: num(item?.createdAt, Date.now()), accepted: !!item?.accepted })) : seed.assistant.rewardHistory;
  state.assistant.riskProfile = { ...seed.assistant.riskProfile, ...((raw.assistant && raw.assistant.riskProfile) || {}) };
  return decorate(state);
}

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return normalizeState(JSON.parse(fs.readFileSync(STATE_FILE, "utf8")));
    }
  } catch (error) {
    console.error("State load error:", error.message);
  }
  const state = initialState();
  saveState(state);
  return state;
}

function saveState(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  const temp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(temp, STATE_FILE);
}

module.exports = {
  STATE_FILE,
  TYPE_META,
  STAT_META,
  AVATAR_STATES,
  SMALL_REWARDS,
  MEDIUM_REWARDS,
  LARGE_REWARDS,
  id,
  num,
  clamp,
  dayKey,
  startOfDay,
  dayDiff,
  unique,
  avgStats,
  topStat,
  lowStat,
  countDone,
  unread,
  activeCount,
  notify,
  message,
  normalizeGains,
  questDefaults,
  seedQuest,
  rewardDefaults,
  initialState,
  normalizeQuest,
  normalizeProposal,
  normalizeState,
  decorate,
  loadState,
  saveState
};
