const message =
    document.getElementById("message");

const tabsContainer =
    document.getElementById("tabs");

const restoreAllButton =
    document.getElementById("restoreAll");

let recoveryTabs = [];

async function restoreTab(tab) {
    try {
        const newTab = await chrome.tabs.create({
            url: tab.url,
            active: false
        });

        if (!newTab.id) {
            return;
        }

        try {
            await chrome.tabs.discard(
                newTab.id
            );
        } catch (error) {
            console.log(
                "Tabbycat could not discard tab:",
                error
            );
        }
    } catch (error) {
        console.error(
            "Failed to restore:",
            tab.url,
            error
        );
    }
}

async function loadRecoveryTabs() {
    const result =
        await chrome.storage.local.get(
            "recoveryTabs"
        );

    recoveryTabs =
        result.recoveryTabs || [];

    message.textContent =
        `Chrome did not restore ${recoveryTabs.length} tabs.`;

    tabsContainer.innerHTML = "";

    for (const tab of recoveryTabs) {
        const element =
            document.createElement("div");

        element.className = "tab";

        element.textContent =
            tab.title || tab.url;

        tabsContainer.appendChild(element);
    }

    restoreAllButton.textContent =
        `Restore All (${recoveryTabs.length})`;
}

async function finishRecovery() {
    await chrome.storage.local.set({
        recoveryAvailable: false,
        recoveryTabs: []
    });

    await chrome.storage.local.remove(
        "recoveryWindowId"
    );

    window.close();
}

restoreAllButton.addEventListener(
    "click",
    async () => {
        restoreAllButton.disabled = true;
        restoreAllButton.textContent =
            `Restoring ${recoveryTabs.length} tabs...`;

        await Promise.all(
            recoveryTabs.map(
                tab => restoreTab(tab)
            )
        );

        await finishRecovery();
    }
);

loadRecoveryTabs();