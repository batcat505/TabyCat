const IDLE_MINUTES = 1;
const pendingKey = tabId => `pending_${tabId}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const wakeStarted = new Map();
const MB = 1024 * 1024;
const startedAt = Date.now();

function limit(promise, ms = 10_000) {
  let timer;
  const tooSlow = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("tab timeout")), ms);
  });
  return Promise.race([promise, tooSlow]).finally(() => clearTimeout(timer));
}

async function ask(tabId, func, args = [], ms) {
  const [{ result }] = await limit(
    chrome.scripting.executeScript({ target: { tabId }, func, args, injectImmediately: true }),
    ms
  );
  return result;
}

const log = (...args) => console.log("[tabycat]", new Date().toLocaleTimeString(), ...args);
const name = tab => `"${(tab.title || tab.url || "untitled").slice(0, 50)}" (tab ${tab.id})`;

async function runInPage(tabId, func, args = []) {
  await limit(
    chrome.scripting.executeScript({ target: { tabId }, files: ["page.js"], injectImmediately: true })
  );
  return ask(tabId, func, args);
}

function summary(s) {
  return {
    fields: s.forms.length,
    richText: s.editable.length,
    scrollBoxes: s.scrollers.length,
    media: s.media.length,
    canvases: s.canvases.length,
    notSaved: s.skipped.length,
    sizeKB: Math.round(JSON.stringify(s).length / 1024)
  };
}

async function capture(tabId) {
  const snapshot = await runInPage(tabId, () => tabycat.capture());
  log("captured", name(await chrome.tabs.get(tabId)), summary(snapshot));
  return snapshot;
}

let statsQueue = Promise.resolve();
function addToStats(jsMB) {
  statsQueue = statsQueue.then(async () => {
    const { stats = { tabs: 0, jsMB: 0 } } = await chrome.storage.session.get("stats");
    await chrome.storage.session.set({
      stats: { ...stats, tabs: stats.tabs + 1, jsMB: stats.jsMB + jsMB }
    });
  });
  return statsQueue;
}

async function hibernate(tabId) {
  const snapshot = await capture(tabId);
  const heap = await ask(tabId, () => performance.memory?.usedJSHeapSize || 0).catch(() => 0);
  await chrome.storage.session.set({ [pendingKey(tabId)]: snapshot });

  let discarded;
  try {
    discarded = await chrome.tabs.discard(tabId);
    if (!discarded) throw new Error("discard returned null");
  } catch (error) {
    await chrome.storage.session.remove(pendingKey(tabId));
    throw error;
  }

  if (discarded.id !== tabId) {
    await chrome.storage.session.set({ [pendingKey(discarded.id)]: snapshot });
    await chrome.storage.session.remove(pendingKey(tabId));
  }

  await addToStats(heap / MB);
  log("hibernated", name(discarded), `${(heap / MB).toFixed(1)} MB heap`);
  return discarded.id;
}

async function reasonToKeep(tab, idleMs) {
  if (tab.active) return "active tab";
  if (tab.discarded) return "already discarded";
  if (tab.frozen) return "frozen";
  if (tab.pinned) return "pinned";
  if (tab.audible) return "audible";
  if (!tab.autoDiscardable) return "autoDiscardable false";
  if (!/^https?:/.test(tab.url)) return "non-http scheme";
  if (new URL(tab.url).hostname === "docs.google.com") {
    return "google workspace skip";
  }
  if (tab.status !== "complete") return "loading";

  const target = { tabId: tab.id, allFrames: true };
  await limit(chrome.scripting.executeScript({ target, files: ["page.js"], injectImmediately: true }));
  const frames = await limit(
    chrome.scripting.executeScript({
      target,
      injectImmediately: true,
      func: ms => {
        if (window === window.top) return tabycat.reasonToKeep(ms);
        const touched = globalThis.tabycatWatch?.touched;
        return touched ? `${touched} (frame)` : null;
      },
      args: [idleMs]
    })
  );
  return frames.map(f => f.result).find(Boolean) || null;
}

let checking = false;
async function checkTabs() {
  if (checking) return;
  checking = true;
  try {
    const { idleMinutes = IDLE_MINUTES } = await chrome.storage.local.get("idleMinutes");
    const tabs = await chrome.tabs.query({});
    log(`checking ${tabs.length} tabs (idle=${idleMinutes}m)`);
    const freeBefore = (await chrome.system.memory.getInfo()).availableCapacity;

    const results = await Promise.all(
      tabs.map(async tab => {
        try {
          let reason = await reasonToKeep(tab, idleMinutes * 60_000);
          if (!reason && (await chrome.tabs.get(tab.id)).active) reason = "active tab";
          if (reason) log("keep", name(tab), reason);
          else return await hibernate(tab.id);
        } catch (error) {
          log("skip error", name(tab), error.message);
        }
      })
    );

    const count = results.filter(Boolean).length;
    await chrome.storage.session.set({ lastCheckAt: Date.now() });
    if (count) {
      await sleep(3000);
      const change = ((await chrome.system.memory.getInfo()).availableCapacity - freeBefore) / MB;
      await chrome.storage.session.set({ lastRound: { count, change } });
      log(`round complete: ${count} hibernated, system free delta ${change.toFixed(0)} MB`);
    }
  } finally {
    checking = false;
  }
}

async function hibernateAndRestore(tabId) {
  const target = await chrome.tabs.get(tabId);
  const [other] = (await chrome.tabs.query({ windowId: target.windowId })).filter(
    t => t.id !== tabId
  );
  if (!other) throw new Error("need another tab in window");
  await chrome.storage.session.remove("lastReport");
  await chrome.tabs.update(other.id, { active: true });
  await sleep(250);
  const newId = await hibernate(tabId);
  await sleep(1000);
  await chrome.tabs.update(newId, { active: true });
}

async function getNerdsStats() {
  const [tabs, alarm, sessionData, localData, mem] = await Promise.all([
    chrome.tabs.query({}),
    chrome.alarms.get("check"),
    chrome.storage.session.get(null),
    chrome.storage.local.get("idleMinutes"),
    chrome.system.memory.getInfo()
  ]);

  const pendingKeys = Object.keys(sessionData).filter(k => k.startsWith("pending_"));
  const sessionBytes = new TextEncoder().encode(JSON.stringify(sessionData)).length;

  return {
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    checking,
    idleMinutes: localData.idleMinutes ?? IDLE_MINUTES,
    alarmPeriodMin: alarm?.periodInMinutes ?? null,
    nextAlarmAt: alarm?.scheduledTime ?? null,
    lastCheckAt: sessionData.lastCheckAt ?? null,
    tabsTotal: tabs.length,
    tabsDiscarded: tabs.filter(t => t.discarded).length,
    tabsAudible: tabs.filter(t => t.audible).length,
    tabsPinned: tabs.filter(t => t.pinned).length,
    pendingSnapshots: pendingKeys.length,
    sessionKB: Math.round(sessionBytes / 1024),
    freeMemMB: Math.round(mem.availableCapacity / MB),
    totalMemMB: Math.round(mem.capacity / MB)
  };
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const clicked = Date.now();
  const key = pendingKey(tabId);
  if ((await chrome.storage.session.get(key))[key]) wakeStarted.set(tabId, clicked);
});

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== "complete" || tab.discarded) return;
  const key = pendingKey(tabId);
  const { [key]: snapshot } = await chrome.storage.session.get(key);
  if (!snapshot) return;
  await chrome.storage.session.remove(key);

  const loaded = Date.now();
  const clicked = wakeStarted.get(tabId) || loaded;
  wakeStarted.delete(tabId);
  log("wake", name(tab));

  let report;
  try {
    if ((await chrome.tabs.get(tabId)).url !== snapshot.url) {
      throw new Error("url mismatch");
    }
    await ask(
      tabId,
      () =>
        new Promise(resolve => {
          const done = () => {
            observer.disconnect();
            clearTimeout(quiet);
            clearTimeout(cap);
            resolve();
          };
          let quiet = setTimeout(done, 150);
          const cap = setTimeout(done, 1500);
          const observer = new MutationObserver(() => {
            clearTimeout(quiet);
            quiet = setTimeout(done, 150);
          });
          observer.observe(document.documentElement, { childList: true, subtree: true });
        })
    );
    await runInPage(tabId, s => tabycat.restore(s), [snapshot]);

    const seconds = ms => (ms / 1000).toFixed(1);
    const restored = Date.now();
    const wake = `${seconds(restored - clicked)}s (load ${seconds(loaded - clicked)}s, restore ${seconds(restored - loaded)}s)`;
    await chrome.storage.session.set({ lastWake: wake });
    log("wake time", wake);

    await sleep(500);
    report = await runInPage(tabId, s => tabycat.check(s), [snapshot]);
  } catch (error) {
    report = { good: [], bad: [`restore failed: ${error.message}`], blind: [] };
  }

  await chrome.storage.session.set({ lastReport: report });
  const added = report.added || [];
  const list = items => items.map(item => `\n  - ${item}`).join("");
  log(
    `report ${name(tab)}: ok=${report.good.length} miss=${report.bad.length} added=${added.length}`
  );
  if (report.bad.length) log("miss:" + list(report.bad));
  if (added.length) log("added:" + list(added));

  chrome.scripting
    .executeScript({
      target: { tabId },
      func: (good, bad) => console.log(`[tabycat] restored: ${good} ok, miss:`, bad),
      args: [report.good.length, report.bad]
    })
    .catch(() => {});
});

chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove(pendingKey(tabId)));

async function watchOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  await Promise.all(
    tabs
      .filter(t => !t.discarded && !t.frozen)
      .map(async tab => {
        try {
          await limit(
            chrome.scripting.executeScript({
              target: { tabId: tab.id, allFrames: true },
              files: ["watch.js"],
              injectImmediately: true
            })
          );
          log("watch", name(tab));
        } catch (error) {
          log("watch failed", name(tab), error.message);
        }
      })
  );
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.remove("idleMinutes");
  await watchOpenTabs();
});

chrome.alarms.get("check").then(alarm => alarm || chrome.alarms.create("check", { periodInMinutes: 0.5 }));
chrome.alarms.onAlarm.addListener(checkTabs);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "getNerdsStats") {
    getNerdsStats()
      .then(stats => sendResponse({ success: true, stats }))
      .catch(error => sendResponse({ success: false, reason: error.message }));
    return true;
  }
  if (message.action === "runCheckNow") {
    checkTabs()
      .then(() => sendResponse({ success: true }))
      .catch(error => sendResponse({ success: false, reason: error.message }));
    return true;
  }
  const job = { captureTab: capture, hibernateAndRestore }[message.action];
  if (!job) return;
  job(message.tabId)
    .then(() => sendResponse({ success: true }))
    .catch(error => {
      log("error", error.message);
      sendResponse({ success: false, reason: error.message });
    });
  return true;
});