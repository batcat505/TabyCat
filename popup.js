const tabsContainer =
    document.getElementById("tabs");

async function restoreRecentlyClosed(tab) {
    try {
        const newTab = await chrome.tabs.create({
            url: tab.url,
            active: false
        });

        if (!newTab.id) {
            return;
        }

        const result =
            await chrome.storage.local.get(
                "recentlyClosed"
            );

        const recentlyClosed =
            result.recentlyClosed || [];

        const index =
            recentlyClosed.findIndex(
                item =>
                    item.url === tab.url &&
                    item.title === tab.title
            );

        if (index !== -1) {
            recentlyClosed.splice(index, 1);
        }

        await chrome.storage.local.set({
            recentlyClosed
        });

        const element =
            document.querySelector(
                `[data-url="${CSS.escape(tab.url)}"]`
            );

        if (element) {
            element.remove();
        }
    } catch (error) {
        console.error(
            "Failed to restore tab:",
            error
        );
    }
}

async function loadTabs() {
    const result =
        await chrome.storage.local.get([
            "currentTabs",
            "recentlyClosed",
            "recoveryTabs"
        ]);

    const currentTabs =
        result.currentTabs || [];

    const recentlyClosed =
        result.recentlyClosed || [];

    const recoveryTabs =
        result.recoveryTabs || [];

    tabsContainer.innerHTML = "";

    if (recoveryTabs.length > 0) {
        const recoveryTitle =
            document.createElement("h2");

        recoveryTitle.textContent =
            "🐱 Session Recovery";

        tabsContainer.appendChild(
            recoveryTitle
        );

        const recoveryMessage =
            document.createElement("div");

        recoveryMessage.className = "tab";

        recoveryMessage.textContent =
            `${recoveryTabs.length} tabs are available from your last session.`;

        tabsContainer.appendChild(
            recoveryMessage
        );

        const restoreRecoveryButton =
            document.createElement("button");

        restoreRecoveryButton.textContent =
            `Restore All (${recoveryTabs.length})`;

        restoreRecoveryButton.className =
            "restore-all";

        restoreRecoveryButton.addEventListener(
            "click",
            async () => {
                restoreRecoveryButton.disabled =
                    true;

                restoreRecoveryButton.textContent =
                    `Restoring ${recoveryTabs.length} tabs...`;

                for (const tab of recoveryTabs) {
                    try {
                        await chrome.tabs.create({
                            url: tab.url,
                            active: false
                        });
                    } catch (error) {
                        console.error(
                            "Failed to restore:",
                            tab.url,
                            error
                        );
                    }
                }

                await chrome.storage.local.set({
                    recoveryAvailable: false,
                    recoveryTabs: []
                });

                await loadTabs();
            }
        );

        tabsContainer.appendChild(
            restoreRecoveryButton
        );
    }

    if (recentlyClosed.length > 0) {
        const recentlyClosedTitle =
            document.createElement("h2");

        recentlyClosedTitle.textContent =
            "Recently Closed";

        tabsContainer.appendChild(
            recentlyClosedTitle
        );

        const restoreAllButton =
            document.createElement("button");

        restoreAllButton.textContent =
            `Restore All (${recentlyClosed.length})`;

        restoreAllButton.className =
            "restore-all";

        restoreAllButton.addEventListener(
            "click",
            async () => {
                restoreAllButton.disabled =
                    true;

                restoreAllButton.textContent =
                    `Restoring ${recentlyClosed.length} tabs...`;

                for (const tab of recentlyClosed) {
                    try {
                        await chrome.tabs.create({
                            url: tab.url,
                            active: false
                        });
                    } catch (error) {
                        console.error(
                            "Failed to restore:",
                            tab.url,
                            error
                        );
                    }
                }

                await chrome.storage.local.set({
                    recentlyClosed: []
                });

                await loadTabs();
            }
        );

        tabsContainer.appendChild(
            restoreAllButton
        );

        recentlyClosed.forEach(tab => {
            const recoveryElement =
                document.createElement("div");

            recoveryElement.className =
                "tab recovery";

            recoveryElement.dataset.url =
                tab.url;

            const title =
                document.createElement("div");

            title.textContent =
                tab.title || tab.url;

            const restoreButton =
                document.createElement("button");

            restoreButton.textContent =
                "Restore";

            restoreButton.addEventListener(
                "click",
                () => {
                    restoreRecentlyClosed(
                        tab
                    );
                }
            );

            recoveryElement.appendChild(title);
            recoveryElement.appendChild(
                restoreButton
            );

            tabsContainer.appendChild(
                recoveryElement
            );
        });
    }

    const currentTitle =
        document.createElement("h2");

    currentTitle.textContent =
        "Open Tabs";

    tabsContainer.appendChild(
        currentTitle
    );

    currentTabs
        .sort((a, b) => {
            if (a.windowId !== b.windowId) {
                return a.windowId - b.windowId;
            }

            return a.index - b.index;
        })
        .forEach(tab => {
            const tabElement =
                document.createElement("div");

            tabElement.className =
                "tab";

            tabElement.textContent =
                tab.title || tab.url;

            tabElement.addEventListener(
                "click",
                () => {
                    chrome.tabs.update(
                        tab.id,
                        {
                            active: true
                        },
                        () => {
                            if (
                                chrome.runtime.lastError
                            ) {
                                return;
                            }

                            chrome.windows.update(
                                tab.windowId,
                                {
                                    focused: true
                                }
                            );
                        }
                    );
                }
            );

            tabsContainer.appendChild(
                tabElement
            );
        });
}

loadTabs();