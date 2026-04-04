const {
  TYPE_META,
  STAT_META,
  AVATAR_STATES,
  SMALL_REWARDS,
  MEDIUM_REWARDS,
  LARGE_REWARDS,
  id,
  num,
  clamp,
  topStat,
  lowStat,
  avgStats,
  notify,
  message,
  questDefaults,
  normalizeQuest,
  normalizeProposal,
  decorate
} = require("./server-data");

function scoreReward(reward, mood, options) {
  let score = 0;
  if (mood.includes("восстанов") && reward.tags.includes("rest")) score += 4;
  if (mood.includes("восстанов") && reward.tags.includes("outside")) score += 3;
  if (options.avoidScreen && reward.tags.includes("screen")) score -= 4;
  if (options.preferCalm && reward.tags.includes("rest")) score += 2;
  if (options.preferMomentum && reward.tags.includes("outside")) score += 2;
  return score;
}

function createRewardSuggestion(state, tier, source, options = {}) {
  const pool = tier === "large" ? LARGE_REWARDS : tier === "medium" ? MEDIUM_REWARDS : SMALL_REWARDS;
  const risk = state.assistant.riskProfile;
  const financeLow = state.profile.stats.finance < 20;
  const mood = String(state.profile.mood || "").toLowerCase();

  const filtered = pool.filter((reward) => {
    if (reward.tags.includes("sweet") && risk.sugarSensitivity >= 0.55) return false;
    if (reward.tags.includes("screen") && risk.shortVideoSensitivity >= 0.82 && !reward.tags.includes("long-video")) return false;
    if (reward.tags.includes("spend") && (risk.spendingSensitivity >= 0.72 || financeLow)) {
      return reward.tags.includes("outside") || reward.tags.includes("food");
    }
    return true;
  });

  const chosen = (filtered.length ? filtered : pool).slice().sort((left, right) => {
    return scoreReward(right, mood, options) - scoreReward(left, mood, options);
  })[0];

  return {
    id: id(),
    tier,
    title: chosen.title,
    description: chosen.description,
    cost: chosen.cost,
    tags: chosen.tags,
    unlockedAt: Date.now(),
    redeemedAt: null,
    source
  };
}

function rewardChips(statGains) {
  return Object.entries(statGains || {}).map(([key, value]) => `${STAT_META[key].label} +${value}`);
}

function nextThreshold(current) {
  return current + 120;
}

function completionMessage(state, quest, microReward, levelUps, newAvatars) {
  const mainStat = topStat(quest.statGains);
  let text = `«${quest.title}» закрыт. Это укрепило ${STAT_META[mainStat].label.toLowerCase()} и сдвинуло кампанию вперёд.`;
  if (levelUps > 0) text += ` Плюс ты вышел на ${state.profile.level} уровень.`;
  if (microReward) text += ` Сейчас тебе безопаснее всего подойдёт: ${microReward.title.toLowerCase()}.`;
  if (newAvatars.length) text += ` Открылся образ «${AVATAR_STATES[newAvatars[0]]?.label || "Новый образ"}».`;
  return text;
}

function maybeMilestoneReward(state, quest, levelUps, previousStats) {
  const bigLevel = levelUps > 0 && [8, 10, 12, 15].includes(state.profile.level);
  const statStep = Object.keys(state.profile.stats).some((key) => Math.floor((previousStats[key] || 0) / 10) < Math.floor((state.profile.stats[key] || 0) / 10) && state.profile.stats[key] >= 30);
  const streakStep = [3, 7, 14].includes(state.profile.streakDays);
  let tier = null;
  let source = "";

  if (quest.type === "life" || quest.type === "global" || bigLevel) {
    tier = "large";
    source = quest.type === "life"
      ? `За пункт списка жизни «${quest.title}»`
      : quest.type === "global"
        ? `За глобальную цель «${quest.title}»`
        : `За ${state.profile.level} уровень`;
  } else if (quest.type === "main" || levelUps > 0 || statStep || streakStep) {
    tier = "medium";
    source = quest.type === "main" ? `За основной квест «${quest.title}»` : levelUps > 0 ? `За уровень ${state.profile.level}` : statStep ? "За заметный рост характеристик" : `За серию ${state.profile.streakDays} дней`;
  }

  if (!tier) return null;

  const reward = createRewardSuggestion(state, tier, source, {
    avoidScreen: true,
    preferCalm: String(state.profile.mood).toLowerCase().includes("восстанов"),
    preferMomentum: String(state.profile.mood).toLowerCase().includes("увер")
  });
  state.rewards.available.unshift(reward);
  return reward;
}

function completeQuest(state, questId) {
  const quest = state.quests.find((item) => item.id === questId);
  if (!quest) return { status: 404, body: { error: "Квест не найден" } };
  if (quest.completed) return { status: 400, body: { error: "Квест уже завершён" } };

  const previousStats = { ...state.profile.stats };
  const previousAvatars = new Set(state.profile.unlockedAvatarStates);
  quest.completed = true;
  quest.completedAt = Date.now();
  state.profile.xp += quest.xp;
  state.profile.tokens += quest.tokens;

  Object.entries(quest.statGains).forEach(([key, value]) => {
    state.profile.stats[key] = (state.profile.stats[key] || 0) + value;
  });

  let levelUps = 0;
  while (state.profile.xp >= state.profile.xpToNext) {
    state.profile.xp -= state.profile.xpToNext;
    state.profile.level += 1;
    state.profile.xpToNext = nextThreshold(state.profile.xpToNext);
    levelUps += 1;
  }

  state.meta.lastCompletionAt = Date.now();
  decorate(state);

  const newAvatars = state.profile.unlockedAvatarStates.filter((key) => !previousAvatars.has(key));
  const microReward = createRewardSuggestion(state, "small", `За квест «${quest.title}»`, {
    avoidScreen: state.assistant.riskProfile.shortVideoSensitivity >= 0.84,
    preferCalm: String(state.profile.mood).toLowerCase().includes("восстанов"),
    preferMomentum: String(state.profile.mood).toLowerCase().includes("увер")
  });
  const stageReward = maybeMilestoneReward(state, quest, levelUps, previousStats);
  const reply = completionMessage(state, quest, microReward, levelUps, newAvatars);

  state.assistant.messages.push(message("assistant", reply));
  state.assistant.rewardHistory.unshift({ id: id(), title: microReward.title, tier: "small", tags: microReward.tags, createdAt: Date.now(), accepted: false });
  state.assistant.rewardHistory = state.assistant.rewardHistory.slice(0, 20);
  state.assistant.pendingProposal = null;

  notify(state, "complete", "Квест выполнен", `«${quest.title}» закрыт. Получено +${quest.xp} опыта.`, { major: true });
  notify(state, "xp", `Получено +${quest.xp} опыта`, "Полоса уровня мягко продвинулась вперёд.", { major: false });
  Object.entries(quest.statGains).forEach(([key, value]) => notify(state, "stat", `${STAT_META[key].label} +${value}`, `Квест «${quest.title}» усилил характеристику «${STAT_META[key].label}».`, { major: value >= 3 }));
  if (quest.tokens > 0) notify(state, "reward", `Жетоны +${quest.tokens}`, "Токены можно тратить на средние и большие реальные награды.", { major: false });
  if (levelUps > 0) notify(state, "level", "Новый уровень!", `Теперь у тебя ${state.profile.level} уровень.`, { major: true });
  if (stageReward) notify(state, "reward", "Открыта награда", `В хранилище добавлена награда «${stageReward.title}».`, { major: true });
  newAvatars.forEach((key) => notify(state, "avatar", `Новый образ: ${AVATAR_STATES[key]?.label || "Новый образ"}`, AVATAR_STATES[key]?.hint || "Открыто новое состояние аватара.", { major: false }));

  state.meta.updatedAt = Date.now();
  decorate(state);

  const popups = [{
    id: id(),
    kind: "quest",
    title: "Квест выполнен",
    message: reply,
    chips: [`+${quest.xp} опыта`, ...rewardChips(quest.statGains), quest.tokens ? `Жетоны +${quest.tokens}` : null].filter(Boolean),
    durationMs: 3800
  }];

  if (levelUps > 0) {
    popups.push({
      id: id(),
      kind: "level",
      title: "Новый уровень!",
      message: `Ты достиг ${state.profile.level} уровня. Темп стал заметно устойчивее.`,
      chips: [`Уровень ${state.profile.level}`, `${state.profile.xp} / ${state.profile.xpToNext} опыта`],
      durationMs: 4300
    });
  }
  if (stageReward) {
    popups.push({
      id: id(),
      kind: "reward",
      title: "Открыта награда",
      message: `${stageReward.title}. ${stageReward.description}`,
      chips: [`Стоимость ${stageReward.cost} жетонов`],
      durationMs: 4600
    });
  }

  return { status: 200, body: { state, popups, flashStats: Object.keys(quest.statGains), highlightQuestId: quest.id, microReward } };
}

function adjustRisk(state, reward) {
  const risk = state.assistant.riskProfile;
  if (reward.tags.includes("screen")) risk.shortVideoSensitivity = clamp(risk.shortVideoSensitivity + 0.02, 0.1, 0.95);
  if (reward.tags.includes("sweet")) risk.sugarSensitivity = clamp(risk.sugarSensitivity + 0.03, 0.1, 0.95);
  if (reward.tags.includes("spend")) risk.spendingSensitivity = clamp(risk.spendingSensitivity + 0.02, 0.1, 0.95);
  if (reward.tags.includes("rest") || reward.tags.includes("outside")) risk.shortVideoSensitivity = clamp(risk.shortVideoSensitivity - 0.01, 0.1, 0.95);
}

function redeemReward(state, rewardId) {
  const index = state.rewards.available.findIndex((item) => item.id === rewardId);
  if (index === -1) return { status: 404, body: { error: "Награда не найдена" } };
  const reward = state.rewards.available[index];
  if (state.profile.tokens < reward.cost) return { status: 400, body: { error: "Недостаточно жетонов" } };
  state.profile.tokens -= reward.cost;
  state.rewards.available.splice(index, 1);
  state.rewards.history.unshift({ ...reward, redeemedAt: Date.now() });
  adjustRisk(state, reward);
  state.assistant.messages.push(message("assistant", `Награда «${reward.title}» активирована. Это хороший момент реально отдохнуть, а не раствориться в шуме.`));
  notify(state, "reward", "Награда активирована", `Ты активировал награду «${reward.title}».`, { major: true });
  state.meta.updatedAt = Date.now();
  decorate(state);
  return { status: 200, body: { state, popups: [{ id: id(), kind: "reward", title: "Награда активирована", message: `${reward.title}. ${reward.description}`, chips: [`Жетоны -${reward.cost}`], durationMs: 4200 }] } };
}

function toggleQuestStep(state, questId, stepId) {
  const quest = state.quests.find((item) => item.id === questId);
  if (!quest) return { status: 404, body: { error: "Квест не найден" } };
  const step = quest.steps.find((item) => item.id === stepId);
  if (!step) return { status: 404, body: { error: "Шаг не найден" } };
  step.done = !step.done;
  notify(state, "quest", step.done ? "Шаг закрыт" : "Шаг снова открыт", `В квесте «${quest.title}» обновлён шаг «${step.title}».`, { major: false });
  state.meta.updatedAt = Date.now();
  decorate(state);
  return { status: 200, body: { state, highlightQuestId: quest.id } };
}

function markNotificationsRead(state, ids) {
  const set = Array.isArray(ids) ? new Set(ids) : null;
  state.notifications = state.notifications.map((item) => (!set || set.has(item.id) ? { ...item, read: true } : item));
  state.meta.updatedAt = Date.now();
  decorate(state);
  return { status: 200, body: { state } };
}

function inferType(text) {
  const lower = text.toLowerCase();
  if (lower.includes("ежедн") || lower.includes("каждый день") || lower.includes("ежеднев")) return "daily";
  if (/заработ|доход|накоп|машин|квартир|ипотек|дом\b|купить|капитал|финанс/i.test(lower)) return "global";
  if (/список жизни|при жизни|успеть|побывать|посетить|увидеть|мечт|жизн/i.test(lower)) return "life";
  if (lower.includes("побоч") || lower.includes("необяз")) return "side";
  return "main";
}

function inferStats(text, type) {
  const lower = text.toLowerCase();
  const gains = {};
  if (type === "daily") gains.discipline = 1;
  if (type === "main") gains.discipline = 2;
  if (type === "life") { gains.mind = 2; gains.discipline = 1; }
  if (type === "global") { gains.finance = 2; gains.discipline = 1; gains.order = 1; }
  if (/заряд|прогул|отжим|спорт|сон|трен|шаг/i.test(lower)) gains.body = (gains.body || 0) + 2;
  if (/прочит|учёб|учеб|код|план|дум|идея|проект/i.test(lower)) gains.mind = (gains.mind || 0) + 2;
  if (/деньг|бюджет|доход|работ|клиент|финанс/i.test(lower)) gains.finance = (gains.finance || 0) + 2;
  if (/поряд|уборк|разгрести|архив|стол|комнат/i.test(lower)) gains.order = (gains.order || 0) + 2;
  if (!Object.keys(gains).length) gains.discipline = 1;
  return gains;
}

function inferIcon(text, type) {
  const lower = text.toLowerCase();
  if (/деньг|финанс|доход|бюджет/.test(lower)) return "◈";
  if (/прогул|спорт|отжим|трен|сон/.test(lower)) return "⟐";
  if (/поезд|маршрут|мечт|жизн/.test(lower)) return "∞";
  if (/поряд|разобрат|уборк|архив/.test(lower)) return "☷";
  return TYPE_META[type]?.icon || "⚑";
}

function inferXp(type, stats, text) {
  let value = TYPE_META[type]?.xp || TYPE_META.main.xp;
  value += Math.max(0, Object.keys(stats).length - 1) * 12;
  if (/запустить|собрать|сделать|закрыть|подготовить/i.test(text.toLowerCase())) value += 12;
  return value;
}

function buildSteps(title, type) {
  const lower = title.toLowerCase();
  if (type === "daily" || type === "side") return [];
  if (type === "global") return ["Определить конкретный рубеж", "Разбить цель на этапы и сроки", "Назначить ближайший измеримый шаг"];
  if (lower.includes("финанс") || lower.includes("деньг") || lower.includes("бюджет")) return ["Зафиксировать текущую точку", "Выделить один сильный шаг", "Поставить дату проверки"];
  if (lower.includes("поезд") || lower.includes("мечт") || lower.includes("жизн")) return ["Сформулировать конечную картинку", "Понять цену и сроки", "Сделать первый практический шаг"];
  if (lower.includes("проект") || lower.includes("прилож")) return ["Выделить рабочий минимум", "Собрать один цельный блок", "Проверить на себе"];
  return ["Понять первый ясный шаг", "Сделать простой черновой проход", "Назначить точку проверки"];
}

function buildDescription(title, type) {
  const label = {
    main: "Главный квест на ближайший этап.",
    side: "Полезный побочный ход без лишнего давления.",
    daily: "Короткий повторяемый квест для ритма.",
    life: "Пункт списка жизни, который важно не потерять среди рутины.",
    global: "Большая долгосрочная цель, которую лучше вести отдельно и по этапам."
  };
  return `${label[type] || label.main} ${title}`;
}

function buildNote(type, stats) {
  if (type === "life") return "Это не просто пункт списка. Это кусок будущей личной легенды.";
  if (type === "global") return "Это большая стратегическая цель. Её лучше держать отдельно от списка жизни и двигать спокойными измеримыми этапами.";
  const dominant = topStat(stats);
  if (dominant === "discipline") return "Такой квест укрепляет внутреннюю опору и возвращает чувство хода.";
  if (dominant === "body") return "Тело получает честный сигнал, что о нём не забывают.";
  if (dominant === "mind") return "Хороший тихий апгрейд для головы и стратегии.";
  if (dominant === "finance") return "Финансовая ветка любит именно такие конкретные шаги.";
  return "Чем меньше хаоса, тем проще держать кампанию цельной.";
}

function createQuestProposalFromText(text, forcedType, state) {
  const title = String(text || "").trim().replace(/^добавь\s+/i, "").replace(/^создай\s+/i, "").trim();
  const type = forcedType || inferType(title);
  const stats = inferStats(title, type);
  const reward = createRewardSuggestion(state, "small", "Черновик квеста", { avoidScreen: state.assistant.riskProfile.shortVideoSensitivity >= 0.82, preferCalm: type === "daily" || type === "side", preferMomentum: type === "main" });
  return normalizeProposal({
    kind: "createQuest",
    id: id(),
    createdAt: Date.now(),
    note: `Я могу добавить это как ${TYPE_META[type].label.toLowerCase()} квест.`,
    quest: questDefaults(type, {
      title,
      description: buildDescription(title, type),
      xp: inferXp(type, stats, title),
      tokens: TYPE_META[type].tokens,
      icon: inferIcon(title, type),
      statGains: stats,
      aiNote: buildNote(type, stats),
      rewardPreview: reward.title,
      steps: buildSteps(title, type).map((step) => ({ id: id(), title: step, done: false }))
    })
  });
}

function createSupportiveReply(state, userText) {
  if (/что делать|с чего начать|куда двигаться/i.test(userText.toLowerCase())) {
    return `Сейчас лучше идти от малого, но честного шага. У тебя сильнее держится ${STAT_META[topStat(state.profile.stats)].label.toLowerCase()}, а слабее просит внимания ${STAT_META[lowStat(state.profile.stats)].label.toLowerCase()}. Могу сразу предложить квест под это место.`;
  }
  return `Слышу тебя. Сейчас у тебя стадия «${state.profile.stage}», а слабее всего просит внимания ${STAT_META[lowStat(state.profile.stats)].label.toLowerCase()}. Если хочешь, я превращу твою мысль в конкретный квест с шагами, опытом и наградами.`;
}

function updateRiskProfileFromMessage(state, text) {
  const lower = String(text || "").toLowerCase();
  if (lower.includes("тикток") || lower.includes("шорт") || lower.includes("залипа")) state.assistant.riskProfile.shortVideoSensitivity = clamp(state.assistant.riskProfile.shortVideoSensitivity + 0.03, 0.1, 0.95);
  if (lower.includes("сладк")) state.assistant.riskProfile.sugarSensitivity = clamp(state.assistant.riskProfile.sugarSensitivity + 0.03, 0.1, 0.95);
  if (lower.includes("потрат") || lower.includes("деньг") || lower.includes("покуп")) state.assistant.riskProfile.spendingSensitivity = clamp(state.assistant.riskProfile.spendingSensitivity + 0.02, 0.1, 0.95);
}

function confirmPendingProposal(state, proposalId) {
  const proposal = state.assistant.pendingProposal;
  if (!proposal || proposal.id !== proposalId) return { status: 404, body: { error: "Предложение уже неактуально" } };
  const quest = normalizeQuest(proposal.quest);
  state.quests.unshift(quest);
  state.assistant.pendingProposal = null;
  state.assistant.messages.push(message("assistant", `Добавил квест «${quest.title}». Если хочешь, следующим сообщением я могу ещё уточнить шаги или подправить награду.`));
  notify(state, "assistant", "Добавлен новый квест", `В список попал квест «${quest.title}».`, { major: true });
  state.meta.updatedAt = Date.now();
  decorate(state);
  return { status: 200, body: { state, popups: [{ id: id(), kind: "quest", title: "Квест добавлен", message: `«${quest.title}» появился в разделе квестов.`, chips: [`+${quest.xp} опыта`, ...rewardChips(quest.statGains), quest.tokens ? `Жетоны +${quest.tokens}` : null].filter(Boolean), durationMs: 3600 }], highlightQuestId: quest.id } };
}

function dismissPendingProposal(state, proposalId) {
  if (!state.assistant.pendingProposal || state.assistant.pendingProposal.id !== proposalId) return { status: 404, body: { error: "Предложение уже неактуально" } };
  state.assistant.pendingProposal = null;
  state.assistant.messages.push(message("assistant", "Хорошо, пока не добавляю. Если захочешь, могу предложить более мягкую или более собранную версию этого квеста."));
  state.meta.updatedAt = Date.now();
  decorate(state);
  return { status: 200, body: { state } };
}

module.exports = {
  createRewardSuggestion,
  rewardChips,
  completeQuest,
  redeemReward,
  toggleQuestStep,
  markNotificationsRead,
  createQuestProposalFromText,
  createSupportiveReply,
  updateRiskProfileFromMessage,
  confirmPendingProposal,
  dismissPendingProposal
};
