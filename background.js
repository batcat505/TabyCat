let saveTimeout;

const HIBERNATION_DELAY = 5 * 60 * 1000;
const CHECK_INTERVAL = 60 * 1000;

const lastActive = new Map();

async function saveTabs() {
    const tabs = await chrome.tabs.query({});

    const currentTabs = tabs.map(tab => ({
        id: tab.id,
        windowId: tab.windowId,
        title: tab.title,
        url: tab.url,
        index: tab.index,
        active: tab.active
    }));

    const result = await chrome.storage.local.get([
        "currentTabs"
    ]);

    const oldTabs = result.currentTabs || [];

    if (oldTabs.length > 0) {
        await chrome.storage.local.set({
            lastSession: oldTabs
        });
    }

    await chrome.storage.local.set({
        currentTabs
    });

    console.log(
        "Tabbycat saved",
        currentTabs.length,
        "tabs"
    );
}

function scheduleSave() {
    clearTimeout(saveTimeout);

    saveTimeout = setTimeout(() => {
        saveTabs();
    }, 250);
}

chrome.tabs.onActivated.addListener(activeInfo => {
    lastActive.set(activeInfo.tabId, Date.now());

    scheduleSave();
});

chrome.tabs.onCreated.addListener(tab => {
    lastActive.set(tab.id, Date.now());

    scheduleSave();
});

chrome.tabs.onRemoved.addListener(tabId => {
    lastActive.delete(tabId);

    scheduleSave();
});

chrome.tabs.onUpdated.addListener(scheduleSave);
chrome.tabs.onMoved.addListener(scheduleSave);

chrome.windows.onCreated.addListener(scheduleSave);
chrome.windows.onRemoved.addListener(scheduleSave);


async function checkForHibernation() {
    const tabs = await chrome.tabs.query({});

    const now = Date.now();

    for (const tab of tabs) {

        if (tab.active) {
            lastActive.set(tab.id, now);
            continue;
        }

        if (!lastActive.has(tab.id)) {
            lastActive.set(tab.id, now);
            continue;
        }

        const inactiveTime = now - lastActive.get(tab.id);

        if (inactiveTime >= HIBERNATION_DELAY) {
            console.log(
                "🐱 Tabbycat would hibernate:",
                tab.title || tab.url
            );
        }
    }
}


chrome.alarms.create("hibernationCheck", {
    periodInMinutes: 1
});

chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === "hibernationCheck") {
        checkForHibernation();
    }
});


saveTabs();