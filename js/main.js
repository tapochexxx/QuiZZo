async function loadQuizzes() {
  const grid = document.getElementById("quiz-grid");
  const countEl = document.getElementById("quiz-count");
  try {
    const manifest = await fetch("data/quizzes.json").then((r) => r.json());
    countEl.textContent = manifest.length;

    if (!manifest.length) {
      grid.innerHTML = `<div class="empty-state">Квизов пока нет. Добавьте первый — см. README.md → "Как добавить свой квиз".</div>`;
      return;
    }

    grid.innerHTML = manifest
      .map(
        (q) => `
        <a class="quiz-card" href="quiz.html?id=${encodeURIComponent(q.id)}">
          <span class="category-tag">${q.category}</span>
          <h3>${q.title}</h3>
          <p>${q.description}</p>
          <div class="card-footer">
            <span>${q.questionCount} вопросов</span>
            <span>${q.timeLimit ? Math.round(q.timeLimit / 60) + " мин" : "без лимита"}</span>
          </div>
        </a>`
      )
      .join("");
  } catch (err) {
    grid.innerHTML = `<div class="empty-state">Не удалось загрузить data/quizzes.json</div>`;
    console.error(err);
  }
}

loadQuizzes();
