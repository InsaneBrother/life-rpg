window.LifeRPGMeta = (() => {
  const STAT_META = {
    discipline: {
      label: "Дисциплина",
      icon: "✅",
      description: "Отражает, как хорошо держится темп, фокус и выполнение данных себе обещаний."
    },
    body: {
      label: "Тело",
      icon: "💪",
      description: "Показывает вклад в сон, движение, прогулки, тренировки и общую телесную устойчивость."
    },
    mind: {
      label: "Разум",
      icon: "🧠",
      description: "Растёт от учёбы, чтения, планирования и сложной умственной работы."
    },
    finance: {
      label: "Финансы",
      icon: "💎",
      description: "Связан с доходом, бюджетом, денежными решениями и способностью не терять опору."
    },
    order: {
      label: "Порядок",
      icon: "🧹",
      description: "Помогает закрывать хвосты, разгребать хаос и поддерживать чистую среду."
    }
  };

  const QUEST_FILTERS = {
    main: { label: "Основные" },
    side: { label: "Побочные" },
    daily: { label: "Ежедневные" },
    life: { label: "Список жизни" },
    global: { label: "Глобальные цели" },
    completed: { label: "Завершённые" }
  };

  const AVATAR_META = {
    base: {
      label: "База",
      hint: "Повседневный образ, который сейчас ближе всего к твоему ощущению себя.",
      src: "assets/avatar-black-tee-transparent.png",
      blink: { top: "20.5%", left: "41.6%", gap: "12.2%", width: "8.4%", rotate: "2deg" },
      persona: {
        title: "Спокойный старт",
        face: "мягкий внимательный взгляд",
        posture: "ровная стойка без напряжения",
        accessory: "тёмная оправа и часы",
        badge: "◌"
      }
    },
    focus: {
      label: "Фокус",
      hint: "Белая рубашка и более собранная, дисциплинированная подача.",
      src: "assets/avatar-white-shirt-transparent.png",
      blink: { top: "20.8%", left: "41.2%", gap: "12.1%", width: "8.5%", rotate: "1deg" },
      persona: {
        title: "Режим фокуса",
        face: "взгляд собраннее и точнее",
        posture: "спина ровнее, плечи собраны",
        accessory: "чёткая оправа и чистый манжет",
        badge: "▣"
      }
    },
    growth: {
      label: "Рост",
      hint: "Оливковая куртка, бодрый ритм и ощущение движения.",
      src: "assets/avatar-green-jacket-transparent.png",
      blink: { top: "20.2%", left: "41.4%", gap: "12.2%", width: "8.2%", rotate: "2deg" },
      persona: {
        title: "Импульс роста",
        face: "больше живости в выражении",
        posture: "корпус открыт, шаг увереннее",
        accessory: "оправа и активный уличный слой",
        badge: "✦"
      }
    },
    body: {
      label: "Тело",
      hint: "Тот же человек, но с более сильной телесной устойчивостью.",
      src: "assets/avatar-black-tee-transparent.png",
      blink: { top: "20.4%", left: "41.6%", gap: "12.2%", width: "8.4%", rotate: "2deg" },
      persona: {
        title: "Телесная мощь",
        face: "упрямый взгляд без суеты",
        posture: "стойка шире, корпус тяжелее",
        accessory: "оправа и спортивный акцент",
        badge: "⬢"
      }
    },
    mind: {
      label: "Разум",
      hint: "Чистый, спокойный, интеллектуальный вариант без лишнего шума.",
      src: "assets/avatar-white-shirt-transparent.png",
      blink: { top: "20.8%", left: "41.2%", gap: "12.1%", width: "8.5%", rotate: "1deg" },
      persona: {
        title: "Ясная голова",
        face: "спокойное умное выражение",
        posture: "подбородок выше, движения тише",
        accessory: "оправа и аккуратная рубашка",
        badge: "✎"
      }
    },
    finance: {
      label: "Порядок и финансы",
      hint: "Более собранный и премиальный образ с курткой.",
      src: "assets/avatar-brown-jacket-transparent.png",
      blink: { top: "20.3%", left: "41.5%", gap: "12.0%", width: "8.2%", rotate: "1deg" },
      persona: {
        title: "Собранный режим",
        face: "спокойная уверенность без спешки",
        posture: "осанка ровная, меньше случайности",
        accessory: "оправа и аккуратная металлическая деталь",
        badge: "◆"
      }
    },
    milestone: {
      label: "Рубеж",
      hint: "Тот же человек, но в более собранной и статусной версии для важных этапов.",
      src: "assets/avatar-brown-jacket-transparent.png",
      blink: { top: "20.1%", left: "41.3%", gap: "12.0%", width: "8.1%", rotate: "1deg" },
      persona: {
        title: "Большой рубеж",
        face: "спокойная уверенная полуулыбка",
        posture: "открытая стойка, центр тяжести выше",
        accessory: "оправа и премиальный акцент",
        badge: "✶"
      }
    },
    rest: {
      label: "Восстановление",
      hint: "Мягкий, спокойный вариант без жёсткого напряжения и лишнего пафоса.",
      src: "assets/avatar-green-jacket-transparent.png",
      blink: { top: "20.2%", left: "41.4%", gap: "12.2%", width: "8.2%", rotate: "2deg" },
      persona: {
        title: "Восстановление",
        face: "глаза мягче, лицо теплее",
        posture: "плечи отпущены, дыхание свободнее",
        accessory: "оправа и мягкий уютный слой",
        badge: "☕"
      }
    }
  };

  const NOTIFICATION_LABELS = {
    system: "Система",
    assistant: "Помощник",
    complete: "Выполнено",
    xp: "Опыт",
    stat: "Стат",
    reward: "Награда",
    level: "Уровень",
    avatar: "Образ",
    quest: "Квест"
  };

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function dateTime(timestamp) {
    return new Intl.DateTimeFormat("ru-RU", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(timestamp));
  }

  function dayLabel(timestamp) {
    return new Intl.DateTimeFormat("ru-RU", {
      day: "2-digit",
      month: "long"
    }).format(new Date(timestamp));
  }

  function typeLabel(type) {
    return {
      main: "Основной",
      side: "Побочный",
      daily: "Ежедневный",
      life: "Список жизни",
      global: "Глобальная цель"
    }[type] || "Квест";
  }

  function popupKindLabel(kind) {
    return {
      quest: "Новый шаг",
      level: "Рост",
      reward: "Награда"
    }[kind] || "Событие";
  }

  return {
    STAT_META,
    QUEST_FILTERS,
    AVATAR_META,
    NOTIFICATION_LABELS,
    escapeHtml,
    dateTime,
    dayLabel,
    typeLabel,
    popupKindLabel
  };
})();
