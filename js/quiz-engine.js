import { submitScore, getLeaderboard, firebaseIsConfigured } from "./firebase.js";
import { renderCountryMap } from "./map-renderer.js";

const params = new URLSearchParams(location.search);
const quizId = params.get("id");

const el = {
  title: document.getElementById("quiz-title"),
  desc: document.getElementById("quiz-desc"),
  timer: document.getElementById("stat-timer"),
  score: document.getElementById("stat-score"),
  progressFill: document.getElementById("progress-fill"),
  playArea: document.getElementById("play-area"),
  inputArea: document.getElementById("quiz-input-area"),
  endArea: document.getElementById("end-area"),
  playColumns: document.getElementById("quiz-play-columns"),
  mapPanel: document.getElementById("quiz-map-panel"),
  mapContainer: document.getElementById("quiz-map"),
};

let quiz = null;
let timeLeft = 0;
let timerHandle = null;
let elapsed = 0;
let score = 0;
let ended = false;

let mapApi = null;              // API returned by renderCountryMap, or null if no map
let correctIds = new Set();     // ids (question.id) answered correctly — used by map + review
let choiceAnswers = [];         // { qId, selectedIndex } — only populated in choice mode
let countryNames = new Map();   // countryId -> display name, revealed only once found/missed

/** Reveal a country's name in its map tooltip (call only once its outcome is known). */
function revealCountryName(countryId) {
  if (!countryId || !mapApi) return;
  const name = countryNames.get(countryId);
  if (name) mapApi.setName(countryId, name);
}

function normalize(str) {
  return str
    .toLowerCase()
    .trim()
    .replace(/ё/g, "е")
    .replace(/[.,!?;:"'()«»]/g, "")
    .replace(/\s+/g, " ");
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60).toString().padStart(2, "0");
  const s = Math.floor(sec % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

async function loadQuiz() {
  if (!quizId) {
    el.title.textContent = "Квиз не найден";
    el.desc.textContent = "Не указан идентификатор квиза в ссылке.";
    return;
  }
  const manifest = await fetch("data/quizzes.json").then((r) => r.json());
  const meta = manifest.find((q) => q.id === quizId);
  if (!meta) {
    el.title.textContent = "Квиз не найден";
    el.desc.textContent = `Квиз с id "${quizId}" отсутствует в data/quizzes.json`;
    return;
  }
  quiz = await fetch(meta.file).then((r) => r.json());
  el.title.textContent = quiz.title;
  el.desc.textContent = quiz.description;
  document.title = `${quiz.title} — QuiZZo`;

  timeLeft = quiz.timeLimit || 0;
  el.timer.textContent = quiz.timeLimit ? fmtTime(timeLeft) : "∞";

  if (quiz.mode === "choice") {
    renderChoiceMode();
  } else {
    renderTypeMode();
  }

  if (quiz.timeLimit) startTimer();

  if (quiz.map) initMap();
}

/** Sets up the optional interactive country map alongside the quiz. */
async function initMap() {
  try {
    mapApi = await renderCountryMap(el.mapContainer, quiz.map);
    quiz.questions.forEach((q) => {
      if (q.countryId) {
        countryNames.set(q.countryId, q.answers ? q.answers[0] : q.prompt);
      }
    });
    el.mapPanel.hidden = false;
    el.playColumns.classList.add("has-map");
  } catch (err) {
    console.error(err);
  }
}

function startTimer() {
  timerHandle = setInterval(() => {
    timeLeft -= 1;
    elapsed += 1;
    el.timer.textContent = fmtTime(Math.max(timeLeft, 0));
    el.timer.classList.toggle("low", timeLeft <= 30);
    if (timeLeft <= 0) {
      clearInterval(timerHandle);
      endQuiz();
    }
  }, 1000);
}

// Type mode
function renderTypeMode() {
  const total = quiz.questions.length;

  el.inputArea.innerHTML = `
    <div class="quiz-input-row">
      <input type="text" id="type-input" placeholder="Введите ответ и нажмите Enter…" autocomplete="off" autofocus />
      <button class="btn btn-ghost" id="give-up-btn">Завершить</button>
    </div>
  `;
  el.playArea.innerHTML = `<div class="answer-ledger" id="ledger"></div>`;

  const ledger = document.getElementById("ledger");
  quiz.questions.forEach((q, i) => {
    const row = document.createElement("div");
    row.className = "ledger-item";
    row.id = `ledger-${q.id}`;
    row.innerHTML = `<span class="idx">${i + 1}.</span><span class="answer-text"></span>`;
    ledger.appendChild(row);
  });

  const input = document.getElementById("type-input");

  function tryMatch() {
    const val = normalize(input.value);
    if (!val) return;
    for (const q of quiz.questions) {
      if (correctIds.has(q.id)) continue;
      if (q.answers.some((a) => normalize(a) === val)) {
        correctIds.add(q.id);
        const row = document.getElementById(`ledger-${q.id}`);
        row.classList.add("correct");
        row.querySelector(".answer-text").textContent = q.answers[0];
        if (q.countryId && mapApi) {
          mapApi.markFound(q.countryId);
          revealCountryName(q.countryId);
        }
        score = correctIds.size;
        el.score.textContent = `${score}/${total}`;
        el.progressFill.style.width = `${(correctIds.size / total) * 100}%`;
        input.value = "";
        if (correctIds.size === total) endQuiz();
        return;
      }
    }
  }

  input.addEventListener("input", tryMatch);
  document.getElementById("give-up-btn").addEventListener("click", () => endQuiz());

  el.score.textContent = `0/${total}`;

  window.__endTypeMode = () => {
    quiz.questions.forEach((q) => {
      if (!correctIds.has(q.id)) {
        const row = document.getElementById(`ledger-${q.id}`);
        row.classList.add("revealed");
        row.querySelector(".answer-text").textContent = q.answers[0];
      }
    });
    input?.setAttribute("disabled", "true");
  };
}

//Choice mode
function renderChoiceMode() {
  const total = quiz.questions.length;
  let current = 0;
  score = 0;
  el.score.textContent = `0/${total}`;

  function renderQuestion() {
    const q = quiz.questions[current];
    el.progressFill.style.width = `${(current / total) * 100}%`;
    el.playArea.innerHTML = `
      <div class="choice-card">
        <div class="q-index">Вопрос ${current + 1} из ${total}</div>
        <h2>${q.prompt}</h2>
        <div class="choice-options" id="choice-options"></div>
      </div>
    `;
    const container = document.getElementById("choice-options");
    q.options.forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.className = "choice-btn";
      btn.textContent = opt;
      btn.addEventListener("click", () => selectAnswer(idx));
      container.appendChild(btn);
    });
  }

  function selectAnswer(idx) {
    const q = quiz.questions[current];
    const buttons = document.querySelectorAll(".choice-btn");
    buttons.forEach((b) => (b.disabled = true));
    const isCorrect = idx === q.correctIndex;
    choiceAnswers.push({ qId: q.id, selectedIndex: idx });
    if (isCorrect) {
      buttons[idx].classList.add("selected-correct");
      correctIds.add(q.id);
      score += 1;
      if (q.countryId && mapApi) {
        mapApi.markFound(q.countryId);
        revealCountryName(q.countryId);
      }
    } else {
      buttons[idx].classList.add("selected-wrong");
      buttons[q.correctIndex].classList.add("selected-correct");
      if (q.countryId && mapApi) {
        mapApi.markMissed(q.countryId);
        revealCountryName(q.countryId);
      }
    }
    el.score.textContent = `${score}/${total}`;
    setTimeout(() => {
      current += 1;
      if (current >= total) {
        el.progressFill.style.width = "100%";
        endQuiz();
      } else {
        renderQuestion();
      }
    }, 700);
  }

  renderQuestion();
}

// Answer Review
function buildReviewHTML() {
  const rows = quiz.questions
    .map((q, i) => {
      const isCorrect = correctIds.has(q.id);
      if (quiz.mode === "choice") {
        const attempt = choiceAnswers.find((c) => c.qId === q.id);
        const yourText = attempt ? q.options[attempt.selectedIndex] : "без ответа";
        return `
          <div class="review-item ${isCorrect ? "correct" : "wrong"}">
            <div class="review-q">${i + 1}. ${q.prompt}</div>
            <div class="review-correct">Правильный ответ: <strong>${q.options[q.correctIndex]}</strong></div>
            ${!isCorrect ? `<div class="review-your">Ваш ответ: ${yourText}</div>` : ""}
          </div>`;
      }
      return `
        <div class="review-item ${isCorrect ? "correct" : "wrong"}">
          <span class="idx">${i + 1}.</span>
          <span class="review-answer">${q.answers[0]}</span>
          ${!isCorrect ? `<span class="review-flag">без ответа</span>` : ""}
        </div>`;
    })
    .join("");
  return `<div class="review-grid review-grid--${quiz.mode}">${rows}</div>`;
}

function setupReviewToggle() {
  const btn = document.getElementById("reveal-answers-btn");
  const box = document.getElementById("answer-review");
  if (!btn || !box) return;
  let built = false;
  btn.addEventListener("click", () => {
    if (!built) {
      box.innerHTML = buildReviewHTML();
      built = true;
    }
    const showing = box.style.display === "block";
    box.style.display = showing ? "none" : "block";
    btn.textContent = showing ? "Показать правильные ответы" : "Скрыть правильные ответы";
  });
}

// Results + leaderboard
async function endQuiz() {
  if (ended) return;
  ended = true;
  clearInterval(timerHandle);
  if (typeof window.__endTypeMode === "function") window.__endTypeMode();

  // Reveal whatever wasn't guessed correctly on the map, in red.
  if (mapApi) {
    quiz.questions.forEach((q) => {
      if (q.countryId && !correctIds.has(q.id)) {
        mapApi.markMissed(q.countryId);
        revealCountryName(q.countryId);
      }
    });
  }

  const total = quiz.questions.length;
  const timeUsed = quiz.timeLimit ? quiz.timeLimit - Math.max(timeLeft, 0) : elapsed;

  el.playArea.style.display = "none";
  el.inputArea.style.display = "none";
  el.endArea.style.display = "block";
  el.endArea.innerHTML = `
    <div class="result-card">
      <div class="hero-eyebrow">Результат</div>
      <div class="score-big">${score}/${total}</div>
      <div class="result-meta">
        <span>Время: ${fmtTime(timeUsed)}</span>
        <span>Точность: ${Math.round((score / total) * 100)}%</span>
      </div>
      <button class="btn btn-ghost" type="button" id="reveal-answers-btn">Показать правильные ответы</button>
      <div class="answer-review" id="answer-review" style="display:none"></div>
      <form class="name-form" id="submit-form">
        <input type="text" id="player-name" placeholder="Ваше имя" maxlength="24" required />
        <button class="btn btn-primary" type="submit">Сохранить результат</button>
      </form>
      <p class="form-note">${firebaseIsConfigured ? "Результат попадёт в общую таблицу лидеров." : "Firebase не настроен — результат сохранится локально в этом браузере."}</p>
      <div class="leaderboard">
        <h3>Таблица лидеров</h3>
        <ul class="leaderboard-list" id="leaderboard-list"><li>Загрузка…</li></ul>
      </div>
      <div style="margin-top:24px;">
        <a class="btn btn-ghost" href="index.html">← Ко всем квизам</a>
      </div>
    </div>
  `;

  setupReviewToggle();
  await refreshLeaderboard();

  document.getElementById("submit-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("player-name").value.trim() || "Аноним";
    await submitScore(quizId, { name, score, total, timeUsed });
    e.target.querySelector("button").textContent = "Сохранено ✓";
    e.target.querySelector("button").disabled = true;
    await refreshLeaderboard();
  });
}

async function refreshLeaderboard() {
  const list = document.getElementById("leaderboard-list");
  if (!list) return;
  const { entries } = await getLeaderboard(quizId, 10);
  if (!entries.length) {
    list.innerHTML = "<li>Пока нет результатов — станьте первым!</li>";
    return;
  }
  list.innerHTML = entries
    .map(
      (e, i) => `<li><span class="rank">#${i + 1}</span><span>${e.name}</span><span style="margin-left:auto">${e.score}/${e.total}</span><span>${fmtTime(e.timeUsed)}</span></li>`
    )
    .join("");
}

loadQuiz();
