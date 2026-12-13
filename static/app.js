// static/app.js

const API_BASE =
  window.location.protocol === "file:" ||
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1"
    ? (window.location.port === "8000" ? "" : "http://localhost:8000")
    : window.location.origin;

const mainWrap = document.querySelector(".main-wrap");
const heroSection = document.getElementById("heroSection");
const doctorGuide = document.getElementById("doctorGuide");
const chatStream = document.getElementById("chatStream");
const chatForm = document.getElementById("chatForm");
const queryInput = document.getElementById("queryInput");
const sendBtn = document.getElementById("sendBtn");
const resetBtn = document.getElementById("resetBtn");

const history = [];
let isStreaming = false;

function cleanDisplayText(text) {
  return (text || "")
    .replace(/\*\*/g, "")
    .replace(/^\s*\/\/\s*/gm, "");
}

function createMessageRow(role, text, isError = false) {
  const row = document.createElement("div");
  row.className = `msg-row ${role}`;

  const avatar = document.createElement("div");
  avatar.className = "msg-avatar";
  avatar.textContent = role === "user" ? "YOU" : "DR";

  const bubble = document.createElement("div");
  bubble.className = `msg-bubble${isError ? " error-bubble" : ""}`;
  bubble.textContent = text;

  if (role === "user") {
    row.appendChild(bubble);
    row.appendChild(avatar);
  } else {
    row.appendChild(avatar);
    row.appendChild(bubble);
  }

  return { row, bubble };
}

function createTurn(userText, initialAssistantText) {
  heroSection.style.display = "none";
  doctorGuide.style.display = "none";
  chatStream.style.display = "flex";
  resetBtn.style.display = "inline-block";

  const turnGroup = document.createElement("div");
  turnGroup.className = "turn-group";

  const userMsg = createMessageRow("user", userText);
  const assistantMsg = createMessageRow("assistant", initialAssistantText);

  turnGroup.appendChild(userMsg.row);
  turnGroup.appendChild(assistantMsg.row);
  chatStream.appendChild(turnGroup);

  requestAnimationFrame(() => {
    mainWrap.scrollTo({
      top: turnGroup.offsetTop - 8,
      behavior: "smooth",
    });
  });

  return assistantMsg.bubble;
}

function setBusyState(busy) {
  isStreaming = busy;
  queryInput.disabled = busy;
  sendBtn.disabled = busy;
}

async function sendQuery(rawText) {
  const query = (rawText || "").trim();
  if (!query || isStreaming) return;

  setBusyState(true);
  const assistantBubble = createTurn(query, "Reviewing clinical guidelines...");

  const payloadHistory = history.map((item) => ({
    role: item.role,
    content: item.content,
  }));

  history.push({ role: "user", content: query });

  try {
    const response = await fetch(`${API_BASE}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: query,
        history: payloadHistory,
      }),
    });

    if (!response.ok) {
      assistantBubble.classList.add("error-bubble");
      assistantBubble.textContent = `System Notice: Backend returned status ${response.status}.`;
      return;
    }

    if (response.body && typeof response.body.getReader === "function") {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullReply = "";
      assistantBubble.textContent = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        fullReply += decoder.decode(value, { stream: true });
        assistantBubble.textContent = cleanDisplayText(fullReply);
      }

      const finalReply =
        cleanDisplayText(fullReply).trim() || "No clinical response returned.";
      assistantBubble.textContent = finalReply;
      history.push({ role: "assistant", content: finalReply });
    } else {
      const data = await response.json();
      const rawReply = (data.answer || data.response || JSON.stringify(data)).trim();
      const reply = cleanDisplayText(rawReply).trim();
      assistantBubble.textContent = reply;
      history.push({ role: "assistant", content: reply });
    }
  } catch (err) {
    assistantBubble.classList.add("error-bubble");
    assistantBubble.textContent = `Connection Error: Unable to reach ${API_BASE}/chat. Verify backend service is running.`;
  } finally {
    setBusyState(false);
    queryInput.focus();
  }
}

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = queryInput.value;
  queryInput.value = "";
  sendQuery(text);
});

document.querySelectorAll(".prompt-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    const presetQuery = chip.getAttribute("data-q");
    sendQuery(presetQuery);
  });
});

resetBtn.addEventListener("click", () => {
  if (isStreaming) return;
  history.length = 0;
  chatStream.innerHTML = "";
  chatStream.style.display = "none";
  resetBtn.style.display = "none";
  heroSection.style.display = "block";
  doctorGuide.style.display = "flex";
  mainWrap.scrollTo({ top: 0, behavior: "smooth" });
});