importScripts("shared/link.js", "shared/store.js");

const QUEUE_URL = chrome.runtime.getURL("queue/queue.html");
// The one value YouTube sees as this app's ID
const APP_REFERER = `https://${chrome.runtime.id}/`;

// Sets the Referer for players opened by this add-on only
chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [1],
    addRules: [{
        id: 1,
        priority: 1,
        action: { type: "modifyHeaders", requestHeaders: [{ header: "referer", operation: "set", value: APP_REFERER }] },
        condition: { initiatorDomains: [chrome.runtime.id], urlFilter: "||www.youtube.com/embed/", resourceTypes: ["sub_frame"] }
    }]
}).catch(err => console.error("Referer rule failed", err));

// Returns the open queue tab's context, without the tabs permission
async function findQueueTab() {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
    return contexts.find(c => c.documentUrl?.startsWith(QUEUE_URL)) || null;
}

let opening = null;

async function ensureQueueTab() {
    const existing = await findQueueTab();
    if (existing) return existing.tabId;
    if (opening) return opening;
    opening = chrome.tabs.create({ url: QUEUE_URL, active: false }).then(t => {
        opening = null;
        return t.id;
    }).catch(e => { opening = null; throw e; });
    return opening;
}

// Takes link (string) and title (string), returns {} or { error }
async function addToQueue(link, title) {
    const id = videoIdFromLink(link);
    if (!id) return { error: "Not a YouTube video link" };

    let duplicate = false;
    await updateState(state => {
        const queue = state.playlists[state.active];
        duplicate = queue.videos.some(v => v.video_id === id);
        if (duplicate) return false;

        const video = { video_id: id, title: title || id };
        const mode = state.settings.add_mode;
        const playing = queue.videos.some(v => v.video_id === queue.current_id);
        if (mode === "top") queue.videos.unshift(video);
        // Deleted current video: its old index is already "next"
        else if (mode === "next" && queue.current_id) queue.videos.splice(queue.current_index + (playing ? 1 : 0), 0, video);
        else queue.videos.push(video);

        // Keeps the saved index on the right spot after a top insert
        if (playing) queue.current_index = queue.videos.findIndex(v => v.video_id === queue.current_id);
        else if (mode === "top" && queue.current_id) queue.current_index++;
    });
    if (duplicate) return { error: "Already queued" };

    await ensureQueueTab();
    return {};
}

// Right-click a YouTube link anywhere to queue it
chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.removeAll(() => chrome.contextMenus.create({
        id: "ytq-add",
        title: "Add to YouTube Queue",
        contexts: ["link"],
        targetUrlPatterns: ["*://*.youtube.com/*", "*://youtu.be/*"]
    }));
});

// Takes ok (boolean), flashes a mark on the toolbar icon
async function flashBadge(ok) {
    await chrome.action.setBadgeText({ text: ok ? "✓" : "!" });
    setTimeout(() => chrome.action.setBadgeText({ text: "" }), 2000);
}

chrome.contextMenus.onClicked.addListener(async info => {
    if (info.menuItemId !== "ytq-add") return;
    try {
        const id = videoIdFromLink(info.linkUrl);
        const title = id ? safeTitle(await fetchTitle(id)) : "";
        const result = await addToQueue(info.linkUrl, title);
        await flashBadge(!result.error);
    } catch (err) {
        console.error("Could not add from the menu", err);
        await flashBadge(false);
    }
});

// Shortcuts go to the queue tab that played last
chrome.commands.onCommand.addListener(async name => {
    try {
        const tabs = (await chrome.runtime.getContexts({ contextTypes: ["TAB"] }))
            .filter(c => c.documentUrl?.startsWith(QUEUE_URL));
        if (!tabs.length) return void await ensureQueueTab();
        const { ytqPlayer } = await chrome.storage.session.get("ytqPlayer");
        const tabId = (tabs.find(c => c.tabId === ytqPlayer) || tabs[0]).tabId;
        await chrome.runtime.sendMessage({ type: "command", name, tabId });
    } catch (err) {
        console.error("Shortcut failed", err);
    }
});

// True only for our own script in a YouTube tab's top frame
function fromYouTube(sender) {
    return sender.id === chrome.runtime.id && sender.frameId === 0
        && sender.url?.startsWith("https://www.youtube.com/") === true;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.type !== "add" || typeof msg.link !== "string" || !fromYouTube(sender)) return;
    addToQueue(msg.link, safeTitle(msg.title))
        .then(reply)
        .catch(err => reply({ error: `Could not add: ${err.message}` }));
    return true;
});

// Toolbar icon goes to the open queue tab, or opens one
chrome.action.onClicked.addListener(async () => {
    try {
        const tab = await chrome.tabs.update(await ensureQueueTab(), { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
    } catch (err) {
        console.error("Could not open the queue", err);
    }
});
