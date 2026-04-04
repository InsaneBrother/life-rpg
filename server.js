require("dotenv").config();

const http = require("http");
const fs = require("fs");
const path = require("path");

const { initialState, normalizeState, loadState, saveState } = require("./server-data");
const {
  completeQuest,
  redeemReward,
  toggleQuestStep,
  markNotificationsRead,
  confirmPendingProposal,
  dismissPendingProposal
} = require("./server-actions");
const { handleAssistantMessage } = require("./server-ai");

const PORT = Number(process.env.PORT || 3000);
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";
const ROOT_DIR = __dirname;

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml; charset=utf-8",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};

let state = loadState();

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function parseBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString();
      if (body.length > 1024 * 1024) {
        req.destroy();
        resolve(null);
      }
    });
    req.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        resolve(null);
      }
    });
  });
}

function resolveFile(pathname) {
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const targetPath = path.resolve(ROOT_DIR, relativePath);
  if (!targetPath.startsWith(ROOT_DIR)) {
    return null;
  }
  return targetPath;
}

function serveStatic(pathname, res) {
  const filePath = resolveFile(pathname);
  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Не найдено");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
}

async function handleMutation(res, result) {
  if (result.status >= 400) {
    sendJson(res, result.status, result.body);
    return;
  }
  state = normalizeState(result.body.state);
  saveState(state);
  sendJson(res, 200, { ...result.body, state });
}

const server = http.createServer(async (req, res) => {
  const method = req.method || "GET";
  const url = new URL(req.url, `http://${req.headers.host || `localhost:${PORT}`}`);
  const pathname = url.pathname;

  if (pathname === "/api/health" && method === "GET") {
    sendJson(res, 200, { status: "ok", openai: !!OPENAI_API_KEY, model: OPENAI_MODEL });
    return;
  }

  if (pathname === "/api/state" && method === "GET") {
    state = normalizeState(state);
    sendJson(res, 200, { state, serverTime: Date.now() });
    return;
  }

  if (pathname === "/api/state" && method === "PUT") {
    const body = await parseBody(req);
    if (!body || typeof body.state !== "object") {
      sendJson(res, 400, { error: "Некорректное состояние" });
      return;
    }
    state = normalizeState(body.state);
    state.meta.updatedAt = Date.now();
    saveState(state);
    sendJson(res, 200, { state });
    return;
  }

  if (pathname === "/api/complete" && method === "POST") {
    const body = await parseBody(req);
    if (!body?.questId) {
      sendJson(res, 400, { error: "Не передан идентификатор квеста" });
      return;
    }
    await handleMutation(res, completeQuest(state, body.questId));
    return;
  }

  if (pathname === "/api/rewards/redeem" && method === "POST") {
    const body = await parseBody(req);
    if (!body?.rewardId) {
      sendJson(res, 400, { error: "Не передан идентификатор награды" });
      return;
    }
    await handleMutation(res, redeemReward(state, body.rewardId));
    return;
  }

  if (pathname === "/api/quests/step-toggle" && method === "POST") {
    const body = await parseBody(req);
    if (!body?.questId || !body?.stepId) {
      sendJson(res, 400, { error: "Не передан квест или шаг" });
      return;
    }
    await handleMutation(res, toggleQuestStep(state, body.questId, body.stepId));
    return;
  }

  if (pathname === "/api/notifications/read" && method === "POST") {
    const body = await parseBody(req);
    await handleMutation(res, markNotificationsRead(state, body?.ids));
    return;
  }

  if (pathname === "/api/ai" && method === "POST") {
    const body = await parseBody(req);
    if (!body?.message) {
      sendJson(res, 400, { error: "Пустое сообщение" });
      return;
    }
    await handleMutation(res, await handleAssistantMessage(state, body.message, { apiKey: OPENAI_API_KEY, model: OPENAI_MODEL }));
    return;
  }

  if (pathname === "/api/assistant/confirm" && method === "POST") {
    const body = await parseBody(req);
    if (!body?.proposalId) {
      sendJson(res, 400, { error: "Не передан идентификатор предложения" });
      return;
    }
    await handleMutation(res, confirmPendingProposal(state, body.proposalId));
    return;
  }

  if (pathname === "/api/assistant/dismiss" && method === "POST") {
    const body = await parseBody(req);
    if (!body?.proposalId) {
      sendJson(res, 400, { error: "Не передан идентификатор предложения" });
      return;
    }
    await handleMutation(res, dismissPendingProposal(state, body.proposalId));
    return;
  }

  if (pathname === "/api/reset" && method === "POST") {
    state = initialState();
    saveState(state);
    sendJson(res, 200, {
      state,
      popups: [
        {
          id: "demo-reset",
          kind: "quest",
          title: "Демо восстановлено",
          message: "Система вернулась к стартовому сценарию с тестовыми квестами и наградами.",
          chips: ["Новый старт"],
          durationMs: 3200
        }
      ]
    });
    return;
  }

  serveStatic(pathname, res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Life RPG server started on http://0.0.0.0:${PORT}`);
  console.log(`Local: http://localhost:${PORT}`);
  console.log(`Network: http://<local-ip>:${PORT}`);
  console.log(OPENAI_API_KEY ? `OpenAI enabled (${OPENAI_MODEL})` : "OpenAI disabled, local assistant fallback enabled");
});
