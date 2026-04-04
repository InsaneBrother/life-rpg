const { TYPE_META, STAT_META, id, notify, message, decorate } = require("./server-data");
const {
  createRewardSuggestion,
  createQuestProposalFromText,
  createSupportiveReply,
  updateRiskProfileFromMessage
} = require("./server-actions");

function extractJson(text) {
  const source = String(text || "");
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return null;
  }
  return source.slice(start, end + 1);
}

function buildLocalResult(state, userText) {
  const text = String(userText || "").trim();
  const lower = text.toLowerCase();

  if (!text) {
    return {
      reply: "Напиши мысль, цель или проблему обычным языком. Я отвечу по-человечески и, если нужно, предложу квест с подтверждением.",
      proposal: null
    };
  }

  if ((lower.includes("квест") && (lower.includes("слаб") || lower.includes("подбери") || lower.includes("предлож"))) || lower.includes("что прокачать")) {
    const titles = {
      discipline: "20 минут без отвлечений на главный проект",
      body: "Прогулка 25 минут в бодром темпе",
      mind: "20 минут чтения или учёбы без телефона",
      finance: "Записать 3 шага для роста дохода",
      order: "Разобрать одну зону хаоса: стол или полку"
    };
    const weakest = state.derived.lowestStat;
    const proposal = createQuestProposalFromText(titles[weakest], weakest === "finance" ? "main" : weakest === "order" ? "side" : "daily", state);
    return {
      reply: `Сейчас проседает «${STAT_META[weakest].label}». Я могу добавить это как ${TYPE_META[proposal.quest.type].label.toLowerCase()} квест на ${proposal.quest.xp} опыта и ${Object.entries(proposal.quest.statGains).map(([key, value]) => `${STAT_META[key].label} +${value}`).join(", ")}. Подтвердить?`,
      proposal
    };
  }

  if (/награда|чем себя порадовать|что можно себе/i.test(lower)) {
    const reward = createRewardSuggestion(state, state.profile.level >= 8 ? "medium" : "small", "Подсказка помощника", {
      avoidScreen: state.assistant.riskProfile.shortVideoSensitivity >= 0.82,
      preferCalm: String(state.profile.mood).toLowerCase().includes("восстанов"),
      preferMomentum: String(state.profile.mood).toLowerCase().includes("увер")
    });
    return {
      reply: `Сейчас тебе безопаснее всего подойдёт «${reward.title}». ${reward.description} Если хочешь, следующим сообщением я предложу квест, после которого такая награда будет ощущаться честно.`,
      proposal: null
    };
  }

  if (/разбей|шаги|структур/i.test(lower)) {
    const title = text.replace(/разбей|на шаги|структурно/gi, "").trim() || state.profile.currentGoal;
    const proposal = createQuestProposalFromText(title, "main", state);
    return {
      reply: `Я могу оформить это как основной квест с шагами: ${proposal.quest.steps.map((step) => `«${step.title}»`).join(", ")}. Подтвердить добавление?`,
      proposal
    };
  }

  if (/хочу|нужно|надо|сделать|добавь|создай|зафиксируй|оформи/i.test(lower)) {
    const proposal = createQuestProposalFromText(text, null, state);
    return {
      reply: `Я могу добавить это как ${TYPE_META[proposal.quest.type].label.toLowerCase()} квест на ${proposal.quest.xp} опыта, ${Object.entries(proposal.quest.statGains).map(([key, value]) => `${STAT_META[key].label} +${value}`).join(", ")} и ${proposal.quest.tokens} жетон(а). Подтвердить?`,
      proposal
    };
  }

  return {
    reply: createSupportiveReply(state, text),
    proposal: null
  };
}

async function callOpenAI(state, userText, model, apiKey) {
  const history = state.assistant.messages.slice(-8).map((item) => ({
    role: item.role === "assistant" ? "assistant" : "user",
    content: item.text
  }));

  const prompt = [
    "Ты персональный помощник внутри мягкого life-RPG приложения.",
    "Отвечай только на русском языке.",
    "Нельзя молча менять состояние.",
    "Если сообщение лучше превратить в квест, верни предложение с подтверждением.",
    "Если не нужен квест, верни обычный разговорный ответ.",
    "Учитывай, что нужно бережно относиться к коротким видео, сладкому и импульсивным тратам.",
    "Верни только JSON без markdown.",
    '{"reply":"строка","proposal":{"kind":"createQuest","title":"строка","type":"main|side|daily|life|global","description":"строка","xp":120,"tokens":2,"icon":"⚑","statGains":{"discipline":2},"aiNote":"строка","rewardPreview":"строка","steps":["шаг 1","шаг 2"]}|null}'
  ].join(" ");

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.55,
      max_tokens: 500,
      messages: [
        { role: "system", content: prompt },
        ...history,
        {
          role: "user",
          content: [
            `Текущее состояние: уровень ${state.profile.level}, стадия ${state.profile.stage}, настроение ${state.profile.mood}.`,
            `Статы: ${JSON.stringify(state.profile.stats)}.`,
            `Активная цель: ${state.profile.currentGoal}.`,
            `Сообщение пользователя: ${userText}`
          ].join(" ")
        }
      ]
    })
  });

  if (!response.ok) {
    throw new Error(`OpenAI error ${response.status}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content || "";
  const json = extractJson(content);
  if (!json) {
    throw new Error("AI response did not contain JSON");
  }

  const parsed = JSON.parse(json);
  return {
    reply: parsed.reply || createSupportiveReply(state, userText),
    proposal: parsed.proposal ? createQuestProposalFromText(parsed.proposal.title || userText, parsed.proposal.type, {
      ...state,
      assistant: state.assistant,
      profile: state.profile
    }) : null
  };
}

async function handleAssistantMessage(state, userText, options) {
  updateRiskProfileFromMessage(state, userText);
  state.assistant.messages.push(message("user", userText));

  const fastPath = buildLocalResult(state, userText);
  const obviousIntent = !!fastPath.proposal || /награда|что делать|с чего начать|куда двигаться|разбей|шаги|структур/i.test(String(userText || ""));

  let result = obviousIntent ? fastPath : null;
  if (!result && options.apiKey) {
    try {
      result = await callOpenAI(state, userText, options.model, options.apiKey);
    } catch (error) {
      console.error("AI error:", error.message);
    }
  }
  if (!result) {
    result = fastPath;
  }

  state.assistant.messages.push(message("assistant", result.reply));
  state.assistant.pendingProposal = result.proposal || null;

  if (result.proposal) {
    notify(state, "assistant", "Помощник предложил квест", `Черновик «${result.proposal.quest.title}» ждёт подтверждения.`, { major: true });
  } else {
    notify(state, "assistant", "Новое сообщение помощника", result.reply, { major: false });
  }

  state.meta.updatedAt = Date.now();
  decorate(state);
  return { status: 200, body: { state } };
}

module.exports = {
  handleAssistantMessage
};
