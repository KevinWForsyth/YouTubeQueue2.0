let state = null;
let sessionPlayed = new Set();
let errorStreak = 0;
let currentDuration = 0;
let lastTime = 0;
let stuckCount = 0;
let lastProgressTime = 0;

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
    errorStreak = 0;
    currentDuration = 0;
    lastTime = 0;
    stuckCount = 0;
    lastProgressTime = Date.now();

    ytFrame.src = `https://www.youtube.com/embed/${id}?enablejsapi=1&autoplay=1&rel=0`;
}

async function move(id, step) {
    const q = currentQueue();
    const i = q.videos.findIndex(v => v.video_id === id);
    const j = i + step;
    if (i < 0 || j < 0 || j >= q.videos.length) return;
    [q.videos[i], q.videos[j]] = [q.videos[j], q.videos[i]];
    if (q.current_id) q.current_index = q.videos.findIndex(v => v.video_id === q.current_id);
    await save();
    render();
}

async function remove(id) {
    const q = currentQueue();
    const i = q.videos.findIndex(v => v.video_id === id);
    if (i < 0) return;
    q.videos.splice(i, 1);
    if (i < q.current_index) q.current_index--;
    if (id === q.current_id) q.current_id = null;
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

        // Determine next ID BEFORE removing the finished video
        let next = null;
        const doneIndex = q.videos.findIndex(v => v.video_id === done);
        const ids = q.videos.map(v => v.video_id);

        if (state.settings.shuffle) {
            const fresh = ids.filter(id => !sessionPlayed.has(id) && id !== done);
            if (fresh.length) {
                next = fresh[Math.floor(Math.random() * fresh.length)];
            } else if (state.settings.end_mode === "loop" && ids.length) {
                sessionPlayed.clear();
                const all = ids.filter(id => id !== done);
                next = (all.length ? all : ids)[Math.floor(Math.random() * (all.length || ids.length))];
            }
        } else {
            if (doneIndex >= 0 && doneIndex + 1 < q.videos.length) {
                next = q.videos[doneIndex + 1].video_id;
            } else if (state.settings.end_mode === "loop" && q.videos.length > 1) {
                next = q.videos[0].video_id;
            } else if (state.settings.end_mode === "loop" && q.videos.length === 1) {
                next = q.videos[0].video_id; // loop single video
            }
        }

        // Remove finished video if configured
        if (state.settings.after_watch === "remove" && !skipped) {
            if (doneIndex >= 0) q.videos.splice(doneIndex, 1);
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
        if (data.info === 0) onEnded(false);
        if (data.info === 1) errorStreak = 0;
    }

    if (data.event === "onError") {
        errorStreak++;
        const code = data.info;
        message.textContent = `YouTube error ${code}`;
        if (code === 153) return;
        if (errorStreak <= currentQueue().videos.length) onEnded(true);
    }

    if (data.event === "infoDelivery" && data.info) {
        if (typeof data.info.currentTime === "number") {
            if (data.info.currentTime !== lastTime) {
                lastProgressTime = Date.now();
                stuckCount = 0;
            }
            lastTime = data.info.currentTime;
        }
        if (typeof data.info.duration === "number" && data.info.duration > 0) {
            currentDuration = data.info.duration;
        }
    }
});

// Poll every second: ask for current time and duration; also detect stalled playback
setInterval(() => {
    ytPost({ event: "command", func: "getCurrentTime", args: [] });
    ytPost({ event: "command", func: "getDuration", args: [] });

    if (currentDuration > 0 && lastTime >= currentDuration - 0.5) {
        currentDuration = 0;
        lastTime = 0;
        onEnded(false);
        return;
    }

    // Fallback: video progress stopped for 4 seconds after having started
    if (lastTime > 0 && Date.now() - lastProgressTime > 4000) {
        lastTime = 0;
        lastProgressTime = Date.now();
        onEnded(false);
    }
}, 1000);

ytFrame.addEventListener("load", () => {
    ytListen();
    setTimeout(() => {
        ytListen();
        applyTuning();
    }, 800);
});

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

    const q = currentQueue();
    if (q.videos.some(v => v.video_id === id)) {
        message.textContent = "Already queued";
        return;
    }

    q.videos.push({ video_id: id, title: id });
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