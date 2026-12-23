let currentLanguage = "tr";
let translations = {};

async function loadLanguage(language) {
    const response = await fetch(`/translations/${language}.json`);

    if (!response.ok) {
        console.error("Translation file could not be loaded!");
        return;
    }

    translations = await response.json();
    currentLanguage = language;

    document.documentElement.lang = language;

    console.log("Language loaded:", language);
}

const $ = (id) => document.getElementById(id);
const LABELS = {
  idle: "Hazır",
  loading: "Başlatılıyor (model yükleniyor)...",
  listening: "Dinleniyor",
  stopping: "Durduruluyor, kalan ses yazıya çevriliyor...",
  analyzing: "Son analiz yapılıyor..."
};
let busy = false, lastQuestions = "", lastAnswers = "", reportShownFor = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function api(path, options) {
  try {
    const response = await fetch(path, options);
    let data = null;
    try { data = await response.json(); } catch (e) {}
    return { ok: response.ok, data };
  } catch (e) {
    return { ok: false, data: { error: "Cannot reach the server." } };
  }
}
const post = (path, body) => api(path, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body || {})
});

function clock(seconds) {
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60), r = s % 60;
  return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
}

function showBanner(id, text, kind) {
  const node = $(id);
  node.textContent = text || "";
  node.className = text ? "banner " + kind : "banner";
}

function renderQuestions(list, locked) {
  const key = JSON.stringify(list);
  if (key === lastQuestions) return;
  lastQuestions = key;
  const ul = $("questions");
  ul.replaceChildren();
  if (!list.length) {
    ul.appendChild(el("li", "muted", "Henüz soru yok."));
    return;
  }
  list.forEach((question) => {
    const li = el("li", "q");
    li.appendChild(el("span", "", question));
    const remove = el("button", "", "×");
    remove.title = "Soruyu sil";
    remove.addEventListener("click", async () => {
      await post("/api/questions/remove", { question });
      refresh();
    });
    li.appendChild(remove);
    ul.appendChild(li);
  });
}

function renderAnswers(questions, answers, enabled, running) {
  const key = JSON.stringify([questions, answers, enabled, running]);
  if (key === lastAnswers) return;
  lastAnswers = key;
  const box = $("answers");
  box.replaceChildren();
  if (!questions.length) {
    box.appendChild(el("p", "muted", "Önce soru ekleyin."));
    return;
  }
  questions.forEach((question) => {
    const block = el("div", "qa");
    block.appendChild(el("h3", "", question));
    const found = answers.filter((a) => a.question === question);
    if (!found.length) {
      const text = !enabled && running ? "Cevap takibi kapalı."
        : running ? "Henüz cevap bulunamadı." : "Henüz cevap yok.";
      block.appendChild(el("p", "muted", text));
    }
    found.forEach((a) => {
      const card = el("div", "ans");
      card.appendChild(el("div", "", a.answer));
      card.appendChild(el("div", "meta",
        "[" + clock(parseFloat(a.timestamp) || 0) + "] " + a.speaker + " · güven: " + a.confidence));
      card.appendChild(el("blockquote", "", "\u201c" + a.evidence + "\u201d"));
      block.appendChild(card);
    });
    box.appendChild(block);
  });
}

async function showReport(file) {
  if (reportShownFor === file) return;
  const response = await fetch("/api/report");
  if (!response.ok) return;
  reportShownFor = file;
  $("report").textContent = await response.text();
  $("reportfile").textContent = "(" + file + ")";
  $("reportcard").style.display = "block";
}

async function refresh() {
  if (busy) return;
  busy = true;
  try {
    const { ok, data: s } = await api("/api/state");
    if (!ok || !s) return;

    const running = s.state === "loading" || s.state === "listening";
    $("pill").textContent = LABELS[s.state] || s.state;
    $("pill").className = s.state === "listening" ? "pill on" : "pill";
    $("timer").textContent = clock(s.elapsed);
    $("start").disabled = s.state !== "idle";
    $("stop").disabled = !(s.state === "listening" || s.state === "loading");
    $("loadset").disabled = s.state !== "idle";

    showBanner("error", s.error || (s.last_error ? "Error: " + s.last_error : ""), "err");
    showBanner("warning", s.warning, "warn");

    renderQuestions(s.questions, running);
    renderAnswers(s.questions, s.answers, s.analysis_enabled, running);
    $("recent").textContent = s.recent_lines.length
      ? s.recent_lines.join("\n") : "Henüz bir şey yok.";

    if (s.state === "idle" && s.report_file) showReport(s.report_file);
    if (s.state === "loading") { reportShownFor = null; $("reportcard").style.display = "none"; }
  } finally {
    busy = false;
  }
}

async function loadSets(selected) {
  const { data } = await api("/api/sets");
  const select = $("sets");
  select.replaceChildren();
  const names = (data && data.sets) || [];
  names.forEach((name) => {
    const option = el("option", "", name === "default" ? "default (questions.txt)" : name);
    option.value = name;
    select.appendChild(option);
  });
  if (!names.length) {
    const none = el("option", "", "Kayıtlı set yok");
    none.value = "";
    select.appendChild(none);
  }
  if (selected) select.value = selected;
}

$("start").addEventListener("click", async () => {
  const result = await post("/api/start");
  if (!result.ok) showBanner("error", result.data && result.data.error, "err");
  refresh();
});
$("stop").addEventListener("click", async () => { await post("/api/stop"); refresh(); });

async function addQuestion() {
  const input = $("newq");
  const question = input.value.trim();
  if (!question) return;
  const result = await post("/api/questions/add", { question });
  if (result.ok) input.value = "";
  else showBanner("error", result.data && result.data.error, "err");
  refresh();
}
$("addq").addEventListener("click", addQuestion);
$("newq").addEventListener("keydown", (e) => { if (e.key === "Enter") addQuestion(); });

$("loadset").addEventListener("click", async () => {
  const name = $("sets").value;
  if (!name) return;
  const loaded = await api("/api/sets/" + encodeURIComponent(name));
  if (!loaded.ok) { $("setmsg").textContent = (loaded.data && loaded.data.error) || "Could not load."; return; }
  const result = await post("/api/questions/replace", { questions: loaded.data.questions });
  $("setmsg").textContent = result.ok ? "Loaded '" + name + "'." : (result.data && result.data.error) || "Could not load.";
  refresh();
});

$("saveset").addEventListener("click", async () => {
  const name = $("setname").value.trim();
  const snapshot = await api("/api/state");
  const result = await post("/api/sets", { name, questions: snapshot.data.questions });
  $("setmsg").textContent = result.ok ? "Saved '" + name + "'." : (result.data && result.data.error) || "Could not save.";
  if (result.ok) { $("setname").value = ""; loadSets(name); }
});

loadSets();
refresh();
setInterval(refresh, 1500);
