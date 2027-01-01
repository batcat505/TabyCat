const statusEl = document.getElementById("status");
const byId = id => document.getElementById(id);

function setStatus(text, tone = "muted") {
  statusEl.textContent = text;
  statusEl.dataset.tone = tone;
}

async function run(action, working, done) {
  setStatus(working, "work");
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      setStatus("err: no active tab", "err");
      return;
    }
    const response = await chrome.runtime.sendMessage({ action, tabId: tab.id });
    if (response?.success) {
      setStatus(done, "ok");
    } else {
      setStatus(`err: ${response?.reason || "unknown"}`, "err");
    }
  } catch (error) {
    setStatus(`err: ${error.message}`, "err");
  }
}

byId("testTab").onclick = () => run("captureTab", "capturing...", "captured");
byId("hibernateTab").onclick = () =>
  run("hibernateAndRestore", "hibernating...", "restoring...");

function section(title, items) {
  if (!items.length) return;
  const h2 = document.createElement("h2");
  h2.textContent = `${title} (${items.length})`;
  byId("report").append(h2);
  for (const text of items) {
    const div = document.createElement("div");
    div.className = "item";
    div.textContent = text;
    byId("report").append(div);
  }
}

function showReport(report) {
  byId("report").replaceChildren();
  if (!report) return;
  if (report.bad.length) {
    setStatus(`${report.bad.length} diff(s)`, "warn");
  } else {
    setStatus("matched", "ok");
  }
  section("miss", report.bad);
  section("added", report.added || []);
  section("blind", report.blind);
  section("ok", report.good);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes.lastReport) showReport(changes.lastReport.newValue);
});
chrome.storage.session.get("lastReport").then(r => showReport(r.lastReport));

async function showStats() {
  const { stats, lastRound, lastWake } = await chrome.storage.session.get([
    "stats",
    "lastRound",
    "lastWake"
  ]);
  const lines = [];
  if (stats) {
    lines.push(`${stats.tabs} hibernated, ~${stats.jsMB.toFixed(0)} MB js`);
  }
  if (lastRound) {
    lines.push(`last round: ${lastRound.change.toFixed(0)} MB free delta`);
  }
  if (lastWake) lines.push(`wake: ${lastWake}`);

  let box = byId("stats");
  if (!box) {
    box = Object.assign(document.createElement("div"), { id: "stats", className: "item" });
    box.style.whiteSpace = "pre-line";
    statusEl.before(box);
  }
  box.textContent = lines.join("\n");
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session") showStats();
});
showStats();

async function loadTabs() {
  const tabsEl = byId("tabs");
  tabsEl.replaceChildren();
  for (const tab of await chrome.tabs.query({})) {
    const div = document.createElement("div");
    div.className = "tab";
    div.textContent = tab.title || tab.url;
    div.onclick = async () => {
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    };
    tabsEl.append(div);
  }
}
loadTabs();

(() => {
  const now = new Date();
  const isNewYears = now.getMonth() === 0 && now.getDate() === 1;

  const banner = byId("nyBanner");
  banner.hidden = !isNewYears;
  if (!isNewYears) return;

  const canvas = byId("fireworks");
  const ctx = canvas.getContext("2d");
  const colors = ["#c084fc", "#fb923c", "#facc15", "#38bdf8", "#f472b6"];
  const particles = [];

  function burst() {
    const cx = 40 + Math.random() * (canvas.width - 80);
    const cy = 14 + Math.random() * 28;
    const color = colors[Math.floor(Math.random() * colors.length)];
    for (let i = 0; i < 18; i++) {
      const angle = (Math.PI * 2 * i) / 18 + Math.random() * 0.2;
      const speed = 0.8 + Math.random() * 1.8;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 32 + Math.random() * 18,
        color
      });
    }
  }

  function tick() {
    ctx.fillStyle = "rgba(18, 13, 36, 0.28)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (particles.length < 14 && Math.random() < 0.1) burst();

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.03;
      p.life -= 1;
      ctx.globalAlpha = Math.max(0, p.life / 45);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, 2.5, 2.5);
      if (p.life <= 0) particles.splice(i, 1);
    }
    ctx.globalAlpha = 1;

    requestAnimationFrame(tick);
  }

  burst();
  requestAnimationFrame(tick);
})();

(() => {
  const panel = byId("nerdsPanel");
  let timer = null;

  function fmtTime(ts) {
    if (!ts) return "never";
    return new Date(ts).toLocaleTimeString();
  }

  async function render() {
    const res = await chrome.runtime.sendMessage({ action: "getNerdsStats" });
    if (!res?.success) {
      panel.textContent = res?.reason || "failed to load stats";
      return;
    }
    const s = res.stats;
    const rows = [
      ["uptime", `${s.uptimeSec}s`],
      ["checking", String(s.checking)],
      ["idle limit", `${s.idleMinutes}m`],
      ["alarm period", s.alarmPeriodMin ? `${s.alarmPeriodMin}m` : "none"],
      ["next alarm", fmtTime(s.nextAlarmAt)],
      ["last check", fmtTime(s.lastCheckAt)],
      ["tabs", `${s.tabsTotal} (${s.tabsDiscarded} asleep, ${s.tabsPinned} pin, ${s.tabsAudible} audio)`],
      ["pending snaps", String(s.pendingSnapshots)],
      ["session store", `${s.sessionKB} KB`],
      ["sys memory", `${s.freeMemMB} / ${s.totalMemMB} MB free`]
    ];

    panel.replaceChildren();
    const grid = document.createElement("div");
    grid.className = "nerds-grid";
    for (const [k, v] of rows) {
      const dk = document.createElement("div");
      dk.textContent = k;
      const dv = document.createElement("div");
      dv.textContent = v;
      grid.append(dk, dv);
    }
    const btn = document.createElement("button");
    btn.className = "panel-btn";
    btn.type = "button";
    btn.textContent = "Run check now";
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = "Checking...";
      await chrome.runtime.sendMessage({ action: "runCheckNow" });
      await render();
      btn.disabled = false;
      btn.textContent = "Run check now";
    };
    panel.append(grid, btn);
  }

  byId("toggleNerds").onclick = async () => {
    byId("quizPanel").hidden = true;
    byId("directorsCutPanel").hidden = true;
    panel.hidden = !panel.hidden;
    clearInterval(timer);
    if (!panel.hidden) {
      await render();
      timer = setInterval(render, 2000);
    }
  };
})();

(() => {
  const questions = [
    {
      q: "Where does Tabycat store tab snapshots so they wipe on browser close?",
      opts: ["chrome.storage.local", "chrome.storage.session", "IndexedDB", "Cookies"],
      ans: 1
    },
    {
      q: "Which tab is always skipped from hibernation?",
      opts: ["A tab with a canvas", "A Google Docs tab", "A tab scrolled halfway down", "A tab with a form"],
      ans: 1
    },
    {
      q: "Which input type does Tabycat skip on purpose?",
      opts: ["Search boxes", "Checkboxes", "Password fields", "Select dropdowns"],
      ans: 2
    },
    {
      q: "What happens if discarding a tab fails?",
      opts: ["It retries forever", "It removes the pending snapshot", "It closes the window", "It mutes audio"],
      ans: 1
    },
    {
      q: "What is the default idle threshold in 0.7.0?",
      opts: ["1 minute", "5 minutes", "15 minutes", "30 minutes"],
      ans: 0
    }
  ];

  const panel = byId("quizPanel");
  let idx = 0;
  let score = 0;

  function renderQuestion() {
    panel.replaceChildren();
    if (idx >= questions.length) {
      const rank =
        score === 5 ? "Tab Whisperer" : score >= 3 ? "Memory Keeper" : "Sleepy Kitten";
      const title = document.createElement("div");
      title.className = "quiz-q";
      title.textContent = `Score: ${score}/${questions.length} (${rank})`;

      const retry = document.createElement("button");
      retry.className = "panel-btn";
      retry.type = "button";
      retry.textContent = "Play again";
      retry.onclick = () => {
        idx = 0;
        score = 0;
        renderQuestion();
      };
      panel.append(title, retry);
      return;
    }

    const item = questions[idx];
    const q = document.createElement("div");
    q.className = "quiz-q";
    q.textContent = `${idx + 1}. ${item.q}`;
    panel.append(q);

    const fb = document.createElement("div");
    fb.className = "quiz-feedback";

    item.opts.forEach((opt, i) => {
      const btn = document.createElement("button");
      btn.className = "quiz-opt";
      btn.type = "button";
      btn.textContent = opt;
      btn.onclick = () => {
        panel.querySelectorAll(".quiz-opt").forEach(b => (b.disabled = true));
        if (i === item.ans) {
          score += 1;
          fb.textContent = "Correct.";
        } else {
          fb.textContent = `Answer: ${item.opts[item.ans]}`;
        }
        const next = document.createElement("button");
        next.className = "panel-btn";
        next.type = "button";
        next.textContent = idx + 1 === questions.length ? "See score" : "Next";
        next.onclick = () => {
          idx += 1;
          renderQuestion();
        };
        panel.append(fb, next);
      };
      panel.append(btn);
    });
  }

  byId("toggleQuiz").onclick = () => {
    byId("nerdsPanel").hidden = true;
    byId("directorsCutPanel").hidden = true;
    panel.hidden = !panel.hidden;
    if (!panel.hidden && !panel.childElementCount) renderQuestion();
  };
})();

(() => {
  const panel = byId("directorsCutPanel");
  const notes = [
    "TabyCat is a project I've been thinking about building for years. It all started when I accidentally closed Chrome and lost data from a few tabs, and I thought, \"Why not make an extension that can recreate your tabs and even build its own memory system? One that could theoretically be even better than Chrome's?\" Right now it's still a prototype with a few kinks to work out, but I'm proud to introduce the beginning of something truly special. -batcat505"
  ];

  function renderCut() {
    panel.replaceChildren();
    const title = document.createElement("div");
    title.className = "cut-title";
    title.textContent = "TabyCat — Director's Cut";
    panel.append(title);

    for (const line of notes) {
      const p = document.createElement("div");
      p.className = "cut-note";
      p.textContent = line;
      panel.append(p);
    }

    const badge = document.createElement("div");
    badge.className = "cut-tag";
    badge.textContent = "Director's Note · Prototype Build";
    panel.append(badge);
  }

  byId("toggleDirectorsCut").onclick = () => {
    byId("nerdsPanel").hidden = true;
    byId("quizPanel").hidden = true;
    panel.hidden = !panel.hidden;
    if (!panel.hidden && !panel.childElementCount) renderCut();
  };
})();
