let state = null;
let sessionPlayed = new Set();
let errorStreak = 0;
let currentDuration = 0;
let lastTime = 0;
let playerState = null;
// Guards against one ending reported twice
let started = false;
let handled = false;

const message = document.getElementById("message");
const ytFrame = document.getElementById("yt-player");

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

async function load() {
    const got = await chrome.storage.local.get("ytq");
    return got.ytq || structuredClone(DEFAULT);
}

async function save() {
    await chrome.storage.local.set({ ytq: state });
}

function currentQueue() {
    return state.playlists[state.active];
}

function render() {
    document.documentElement.classList.toggle("light", state.settings.theme === "light");
    for (const box of document.querySelectorAll("#settings [name]")) {
        if (box.type === "checkbox") box.checked = state.settings[box.name];
        else box.value = state.settings[box.name];
    }
    const picker = document.getElementById("playlist");
    picker.replaceChildren(...Object.keys(state.playlists).map(n => new Option(n, n)));
    picker.value = state.active;
    drawQueue();
}

function drawQueue() {
    const q = currentQueue();
    document.getElementById("queue").replaceChildren(...q.videos.map((v, i) => {
        const row = document.createElement("li");
        const title = document.createElement("span");
        title.textContent = `${i + 1}. ${v.title}`;
        title.onclick = () => playVideo(v.video_id);
        if (v.video_id === q.current_id) row.className = "playing";
        row.append(title,
            makeButton("Up", () => move(v.video_id, -1)),
            makeButton("Down", () => move(v.video_id, 1)),
            makeButton("Delete", () => remove(v.video_id)));
        return row;
    }));
}

function makeButton(label, onclick) {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = onclick;
    return b;
}

function ytPost(payload) {
    if (!ytFrame.contentWindow) return;
    ytFrame.contentWindow.postMessage(JSON.stringify(payload), "*");
}

function ytCommand(func, args = "") {
    ytPost({ event: "command", func, args: [args] });
}

function ytListen() {
    ytPost({ event: "listening", id: "yt-player" });
    ytCommand("addEventListener", "onStateChange");
    ytCommand("addEventListener", "onError");
}

// Takes value (number): 0 ended, 1 playing, 2 paused
function onPlayerState(value) {
    playerState = value;
    if (value === 1) {
        started = true;
        errorStreak = 0;
    }
    if (value === 0) finishVideo();
}

// Moves on once per loaded video
function finishVideo() {
    if (!started || handled) return;
    handled = true;
    onEnded(false);
}

function applyTuning() {
    ytCommand("setVolume", state.settings.volume);
    ytCommand("setPlaybackRate", state.settings.speed);
}

async function playVideo(id) {
    const q = currentQueue();
    const idx = q.videos.findIndex(v => v.video_id === id);
    if (idx < 0) return;
    q.current_id = id;
    q.current_index = idx;
    sessionPlayed.add(id);
    await save();
    render();

    message.textContent = "";
    currentDuration = 0;
    lastTime = 0;
    playerState = null;
    started = false;
    handled = false;

    ytFrame.src = `https://www.youtube.com/embed/${id}?enablejsapi=1&autoplay=1&rel=0`;
}

async function move(id, step) {
    const q = currentQueue();
    const i = q.videos.findIndex(v => v.video_id === id);
    const j = i + step;
    if (i < 0 || j < 0 || j >= q.videos.length) return;
    [q.videos[i], q.videos[j]] = [q.videos[j], q.videos[i]];
    const spot = q.videos.findIndex(v => v.video_id === q.current_id);
    if (spot >= 0) q.current_index = spot;
    await save();
    render();
}

async function remove(id) {
    const q = currentQueue();
    const i = q.videos.findIndex(v => v.video_id === id);
    if (i < 0) return;
    q.videos.splice(i, 1);
    if (i < q.current_index) q.current_index--;
    sessionPlayed.delete(id);
    await save();
    render();
}

async function playQueue() {
    const q = currentQueue();
    if (!q.videos.length) {
        message.textContent = "Queue is empty";
        return;
    }
    sessionPlayed.clear();
    errorStreak = 0;
    const pick = state.settings.shuffle
        ? q.videos[Math.floor(Math.random() * q.videos.length)]
        : q.videos[0];
    await playVideo(pick.video_id);
}

let advancing = false;

async function onEnded(skipped = false) {
    if (advancing) return;
    advancing = true;
    try {
        const q = currentQueue();
        const done = q.current_id;
        if (!done) return;

        // A deleted video leaves its index pointing at the follower
        const found = q.videos.findIndex(v => v.video_id === done);
        let spot = found >= 0 ? found + 1 : q.current_index;

        if (found >= 0 && state.settings.after_watch === "remove" && !skipped) {
            q.videos.splice(found, 1);
            sessionPlayed.delete(done);
            spot = found;
        }

        const ids = q.videos.map(v => v.video_id);
        const loop = state.settings.end_mode === "loop";
        const unplayed = ids.filter(id => !sessionPlayed.has(id) && id !== done);
        const random = list => list[Math.floor(Math.random() * list.length)];
        let next = null;

        if (state.settings.shuffle) {
            if (unplayed.length) next = random(unplayed);
            else if (loop && ids.length) {
                sessionPlayed.clear();
                const others = ids.filter(id => id !== done);
                next = random(others.length ? others : ids);
            }
        } else if (spot < ids.length) {
            next = ids[spot];
        } else if (loop) {
            next = ids[0] ?? null;
        } else {
            // Catches videos added above
            next = unplayed[0] ?? null;
        }

        if (next) {
            await playVideo(next);
        } else {
            q.current_id = null;
            q.current_index = 0;
            sessionPlayed.clear();
            await save();
            render();
            message.textContent = "Queue finished";
        }
    } finally {
        advancing = false;
    }
}

window.addEventListener("message", event => {
    if (!event.data || typeof event.data !== "string") return;
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    if (data.event === "onReady") {
        ytListen();
        applyTuning();
    }

    if (data.event === "onStateChange") {
        onPlayerState(data.info);
    }

    if (data.event === "onError") {
        errorStreak++;
        const code = data.info;
        message.textContent = `YouTube error ${code}`;
        if (code === 153 || handled) return;
        handled = true;
        if (errorStreak <= currentQueue().videos.length) onEnded(true);
    }

    if (data.event === "infoDelivery" && data.info) {
        if (typeof data.info.currentTime === "number") {
            if (data.info.currentTime > 0) started = true;
            lastTime = data.info.currentTime;
        }
        if (typeof data.info.duration === "number" && data.info.duration > 0) {
            currentDuration = data.info.duration;
        }
        if (typeof data.info.playerState === "number") onPlayerState(data.info.playerState);
    }
});

// Backup ending check, ignored while paused
setInterval(() => {
    if (playerState !== 2 && currentDuration > 0 && lastTime >= currentDuration - 0.5) finishVideo();
}, 1000);

ytFrame.addEventListener("load", () => {
    ytListen();
    setTimeout(() => {
        ytListen();
        applyTuning();
    }, 800);
});

// Takes id (string), returns title, or the id if lookup fails
async function fetchTitle(id) {
    const page = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
    try {
        const reply = await fetch(`https://www.youtube.com/oembed?url=${page}&format=json`, { signal: AbortSignal.timeout(5000) });
        return reply.ok ? (await reply.json()).title || id : id;
    } catch {
        return id;
    }
}

document.getElementById("add-form").onsubmit = async e => {
    e.preventDefault();
    const box = document.getElementById("link");
    const link = box.value.trim();
    box.value = "";

    const id = (() => {
        try {
            const u = new URL(link);
            if (u.hostname.endsWith("youtu.be")) return u.pathname.slice(1);
            return u.searchParams.get("v") || (u.pathname.split("/")[2] ?? "");
        } catch { return ""; }
    })();

    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
        message.textContent = "Paste a YouTube video link";
        return;
    }

    const title = await fetchTitle(id);
    // Read after the lookup, since the queue may have changed
    const q = currentQueue();
    if (q.videos.some(v => v.video_id === id)) {
        message.textContent = "Already queued";
        return;
    }

    q.videos.push({ video_id: id, title });
    await save();
    render();
    message.textContent = "";
};

document.getElementById("play").onclick = playQueue;

document.getElementById("clear").onclick = async () => {
    const q = currentQueue();
    q.videos = [];
    q.current_id = null;
    q.current_index = 0;
    sessionPlayed.clear();
    await save();
    ytFrame.src = "https://www.youtube.com/embed/?enablejsapi=1&autoplay=0";
    render();
};

document.getElementById("new-playlist").onclick = async () => {
    const name = prompt("Name for the new playlist");
    if (!name || state.playlists[name]) return;
    state.playlists[name] = { videos: [], current_id: null, current_index: 0 };
    state.active = name;
    await save();
    render();
};

document.getElementById("delete-playlist").onclick = async () => {
    if (Object.keys(state.playlists).length <= 1) return;
    delete state.playlists[state.active];
    state.active = Object.keys(state.playlists)[0];
    await save();
    render();
};

document.getElementById("playlist").onchange = async e => {
    state.active = e.target.value;
    await save();
    render();
};

document.getElementById("settings").onchange = async e => {
    const box = e.target;
    const value = box.type === "checkbox" ? box.checked
        : box.name === "volume" ? Number(box.value)
            : box.name === "speed" ? Number(box.value)
                : box.value;
    state.settings[box.name] = value;
    await save();
    if (box.name === "theme") render();
    if (box.name === "volume") ytCommand("setVolume", value);
    if (box.name === "speed") ytCommand("setPlaybackRate", value);
};

chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.ytq) {
        state = changes.ytq.newValue;
        render();
    }
});

(async () => {
    state = await load();
    render();
})();