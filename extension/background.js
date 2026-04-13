chrome.tabs.onActivated.addListener(async (activeInfo) => {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    sendUrl(tab.url);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.active) {
        sendUrl(tab.url);
    }
});

async function getOpenTabCount() {
    const tabs = await chrome.tabs.query({});
    return tabs.length;
}

async function sendUrl(url) {
    if (!url) return;
    const tabCount = await getOpenTabCount();
    fetch('http://localhost:3003/browser-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url, tabCount: tabCount })
    }).catch(err => console.log("Server not running yet."));
}
