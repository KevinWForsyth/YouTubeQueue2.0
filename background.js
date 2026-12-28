const QUEUE_URL = chrome.runtime.getURL("queue/queue.html");

const DEFAULT = {
    active: "My queue",
    settings: {
        add_mode: "bottom",
        after_watch: "remove",
        end_mode: "stop",
        shuffle: false,
        theme: "dark",
        volume: 100,
        speed: 1
    },
    playlists: { "My queue": { videos: [], current_id: null, current_index: 0 } }
};

async function loadState() {
    const got = await chrome.storage.local.get("ytq");
    return got.ytq || structuredClone(DEFAULT);
}

async function saveState(state) {
    await chrome.storage.local.set({ ytq: state });
}

function videoIdFromLink(link) {
    try {
        const u = new URL(link);
        const host = u.hostname.replace(/^www\./, "").replace(/^m\./, "");
        let id = "";
        if (host === "youtu.be") id = u.pathname.slice(1);
        else if (host === "youtube.com" || host === "music.youtube.com") {
            if (u.pathname === "/watch") id = u.searchParams.get("v") || "";
            else if (/^\/(shorts|live|embed)\//.test(u.pathname)) id = u.pathname.split("/")[2] || "";
        }
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    } catch { return null; }
}

async function findQueueTab() {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) {
        if (t.url && t.url.startsWith(QUEUE_URL)) return t;
    }
    return null;
}

let opening = null;

async function ensureQueueTab() {
    const existing = await findQueueTab();
    if (existing) return existing.id;
    if (opening) return opening;
    opening = chrome.tabs.create({ url: QUEUE_URL, active: false }).then(t => {
        opening = null;
        return t.id;
    }).catch(e => { opening = null; throw e; });
    return opening;
}

async function addToQueue(link, title) {
    const id = videoIdFromLink(link);
    if (!id) return { error: "Not a YouTube video link" };

    const state = await loadState();
    const queue = state.playlists[state.active];

    if (queue.videos.some(v => v.video_id === id)) {
        return { error: "Already queued" };
    }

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

    await saveState(state);
    await ensureQueueTab();
    return {};
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg.type !== "add") return;
    addToQueue(msg.link, msg.title)
        .then(reply)
        .catch(err => reply({ error: String(err) }));
    return true;
});

chrome.action.onClicked.addListener(() => {
    chrome.tabs.create({ url: QUEUE_URL });
});