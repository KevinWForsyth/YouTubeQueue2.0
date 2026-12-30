let state = null;
let sessionPlayed = new Set();
let errorStreak = 0;
let currentDuration = 0;
let lastTime = 0;
let playerState = null;
// Guards against one ending reported twice
let started = false;
let handled = false;

const YT_ORIGIN = "https://www.youtube.com";
const message = document.getElementById("message");
// The player in use: here, or in the mini window
let ytFrame = document.getElementById("yt-player");

// The video this tab loaded, and what sat above it
let loadedId = null;
// True while the player shows some other video
let foreign = false;
let above = [];
// Videos this tab played earlier, newest last
const history = [];
// Playlist the player is on, and the no-report warning timer
let playingList = null;
let silence = null;
// Quality the loaded frame was built with, whether it has answered
let frameQuality = null;
let alive = false;
// Set while the running player changes videos
let switching = null;
let replaced = null;
let swapTimer = null;
const BLANK_PLAYER = "https://www.youtube.com/embed/?enablejsapi=1&autoplay=0";

// Takes text (string), adds it without hiding an earlier warning
function warn(text) {
    message.textContent = message.textContent ? `${message.textContent}. ${text}` : text;
}

// Takes reason (string), turns every control off
function lockPage(reason) {
    stopPlayer();
    documentPictureInPicture.window?.close();
    for (const control of document.querySelectorAll("button:not(.always), input, select")) control.disabled = true;
    message.textContent = reason;
}

// Takes fn (function on state), returns true if saved
async function change(fn) {
    try {
        state = await updateState(fn);
        render();
        return true;
    } catch (err) {
        render();
        message.textContent = `Could not save: ${err.message}`;
        return false;
    }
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
    // Another playlist is showing, so the old video stops
    if (playingList !== null && playingList !== state.active) stopPlayer();
    trackLoaded();
}

// Remembers what sits above this tab's video, in case it gets deleted
function trackLoaded() {
    const ids = currentQueue().videos.map(v => v.video_id);
    const at = ids.indexOf(loadedId);
    if (at >= 0) above = ids.slice(0, at);
}

// Rows by video ID, reused so only changed ones are redrawn
const rows = new Map();

// Takes id (string), returns a new list row
function makeRow(id) {
    const row = document.createElement("li");
    // A real button, so the keyboard can reach it
    const title = makeButton("", () => playVideo(id));
    title.className = "title";
    const picture = document.createElement("img");
    picture.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    picture.alt = "";
    picture.loading = "lazy";
    picture.draggable = false;
    // A missing picture just leaves the title
    picture.onerror = () => { picture.hidden = true; };
    title.append(picture, document.createElement("span"));
    row.append(title,
        makeButton("Up", () => move(id, -1)),
        makeButton("Down", () => move(id, 1)),
        makeButton("Move…", () => askMove(id)),
        makeButton("Delete", () => remove(id)));
    makeDraggable(row, id);
    return row;
}

function drawQueue() {
    const q = currentQueue();
    const list = document.getElementById("queue");

    // Moving or removing a row drops focus, so note where it was
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    const oldRow = focused?.parentElement;
    const oldPlace = oldRow ? [...list.children].indexOf(oldRow) : -1;
    const oldButton = oldRow ? [...oldRow.children].indexOf(focused) : -1;

    // Gone rows leave first, so the rest keep their places
    const ids = new Set(q.videos.map(v => v.video_id));
    for (const [id, row] of rows) {
        if (ids.has(id)) continue;
        row.remove();
        rows.delete(id);
    }

    let at = list.firstElementChild;
    q.videos.forEach((v, i) => {
        let row = rows.get(v.video_id);
        if (!row) rows.set(v.video_id, row = makeRow(v.video_id));
        const text = `${i + 1}. ${v.title}`;
        const label = row.firstChild.lastChild;
        if (label.textContent !== text) label.textContent = text;
        row.classList.toggle("playing", v.video_id === (loadedId ?? q.current_id));
        if (row === at) at = at.nextElementSibling;
        else list.insertBefore(row, at);
    });

    // Same button again, or its neighbor's if the row was deleted
    if (focused && document.activeElement !== focused) {
        const row = oldRow.isConnected ? oldRow : list.children[Math.min(oldPlace, list.children.length - 1)];
        row?.children[oldButton].focus();
    }

    applySearch();
}

function makeButton(label, onclick) {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = onclick;
    return b;
}

function ytPost(payload) {
    if (!ytFrame.contentWindow) return;
    const text = JSON.stringify(payload);
    // The mini window's player only listens to its own window
    const win = ytFrame.ownerDocument.defaultView;
    if (win !== window) win.postToPlayer?.(ytFrame, text, YT_ORIGIN);
    else ytFrame.contentWindow.postMessage(text, YT_ORIGIN);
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
    if (!started || handled || foreign) return;
    handled = true;
    const box = document.getElementById("stop-after");
    const hold = box.checked;
    // One video only
    box.checked = false;
    onEnded(false, { hold });
}

function applyTuning() {
    // Nothing to apply until saved data has loaded
    if (!state) return;
    ytCommand("setVolume", state.settings.volume);
    ytCommand("setPlaybackRate", state.settings.speed);
}

// Clears player state and empties the frame
function stopPlayer() {
    clearTimeout(silence);
    clearTimeout(swapTimer);
    switching = null;
    frameQuality = null;
    alive = false;
    playingList = null;
    loadedId = null;
    foreign = false;
    above = [];
    playerState = null;
    currentDuration = 0;
    lastTime = 0;
    started = false;
    handled = false;
    sessionPlayed.clear();
    history.length = 0;
    showTimer();
    ytFrame.src = BLANK_PLAYER;
}

// Takes id (string) and resume ({ at, paused }), builds a fresh player
function loadFrame(id, { at = 0, paused = false } = {}) {
    switching = null;
    alive = false;
    frameQuality = state.settings.quality;
    ytFrame.src = `https://www.youtube.com/embed/${id}?enablejsapi=1&autoplay=${paused ? 0 : 1}&rel=0&ytq_quality=${frameQuality}`
        + (at >= 1 ? `&start=${Math.floor(at)}` : "");
}

// Takes id (string), hands it to the running player, rebuilding if no reply
function swapVideo(id) {
    switching = id;
    ytCommand("loadVideoById", id);
    applyTuning();
    swapTimer = setTimeout(() => { if (switching === id) loadFrame(id); }, 6000);
}

// Takes data (object), returns true once reports belong to the new video
function fromNewVideo(data) {
    const info = data.event === "infoDelivery" ? data.info ?? {} : { playerState: data.info };
    // Unstarted, buffering, cued
    const starting = [-1, 3, 5].includes(info.playerState);
    const shown = info.videoData?.video_id;
    if (!shown) return starting;
    return shown === switching && (switching !== replaced || starting);
}

// Takes id (string), saves it as current and loads it
async function playVideo(id) {
    let found = false;
    const saved = await change(draft => {
        const q = draft.playlists[draft.active];
        const idx = q.videos.findIndex(v => v.video_id === id);
        if (idx < 0) return false;
        q.current_id = id;
        q.current_index = idx;
        found = true;
    });
    if (!saved || !found) return;

    // A running player can swap videos, which keeps full screen
    const inPlace = alive && loadedId !== null && frameQuality === state.settings.quality;
    replaced = loadedId;

    sessionPlayed.add(id);
    if (loadedId && loadedId !== id) history.push(loadedId);
    playingList = state.active;
    loadedId = id;
    foreign = false;
    claimShortcuts();
    trackLoaded();
    drawQueue();
    message.textContent = "";
    currentDuration = 0;
    lastTime = 0;
    playerState = null;
    started = false;
    handled = false;
    showTimer();

    clearTimeout(swapTimer);
    if (inPlace) swapVideo(id);
    else loadFrame(id);

    // Warns if YouTube stops talking to us
    clearTimeout(silence);
    silence = setTimeout(() => {
        warn("YouTube isn't reporting playback, so auto-advance may not work");
    }, 15000);
}

// Takes id (string) and step (number), swaps the video with its neighbor
async function move(id, step) {
    await change(draft => {
        const q = draft.playlists[draft.active];
        const i = q.videos.findIndex(v => v.video_id === id);
        const j = i + step;
        if (i < 0 || j < 0 || j >= q.videos.length) return false;
        [q.videos[i], q.videos[j]] = [q.videos[j], q.videos[i]];
        const spot = q.videos.findIndex(v => v.video_id === q.current_id);
        if (spot >= 0) q.current_index = spot;
    });
}

// Takes id (string), removes that video
async function remove(id) {
    let gone = null;
    const saved = await change(draft => {
        const q = draft.playlists[draft.active];
        const i = q.videos.findIndex(v => v.video_id === id);
        if (i < 0) return false;
        gone = { list: draft.active, at: i, video: q.videos[i] };
        q.videos.splice(i, 1);
        if (i < q.current_index) q.current_index--;
        sessionPlayed.delete(id);
    });
    if (saved && gone) offerUndo(gone);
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

// Takes skipped (keep the video), manual (Next button), hold (stop here)
async function onEnded(skipped = false, { manual = false, hold = false } = {}) {
    if (advancing) return;
    advancing = true;
    try {
        // This tab's own video, not whatever was saved last
        const done = loadedId;
        if (!done) return;
        let next = null;
        const saved = await change(draft => {
            const q = draft.playlists[draft.active];

            // A deleted video's follower sits below the last survivor above it
            const before = q.videos.map(v => v.video_id);
            const found = before.indexOf(done);
            let spot = found >= 0 ? found + 1
                : Math.max(-1, ...above.map(id => before.indexOf(id))) + 1;

            if (found >= 0 && draft.settings.after_watch === "remove" && !skipped) {
                q.videos.splice(found, 1);
                sessionPlayed.delete(done);
                spot = found;
            }

            const ids = q.videos.map(v => v.video_id);
            const loop = draft.settings.end_mode === "loop";
            const unplayed = ids.filter(id => !sessionPlayed.has(id) && id !== done);
            const random = list => list[Math.floor(Math.random() * list.length)];

            if (draft.settings.shuffle) {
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

            // Next with nothing left changes nothing
            if (!next && manual) return false;

            // Stopping here leaves the marker on what comes next, for Resume
            if (next && hold) {
                q.current_id = next;
                q.current_index = ids.indexOf(next);
            }

            // Another tab may have moved the saved marker elsewhere
            if (!next && q.current_id === done) {
                q.current_id = null;
                q.current_index = 0;
            }
            if (!next) sessionPlayed.clear();
        });
        if (!saved) return;

        if (next && !hold) await playVideo(next);
        else if (manual) message.textContent = "No next video";
        else {
            loadedId = null;
            drawQueue();
            message.textContent = hold && next ? "Stopped as asked. Press Resume to carry on" : "Queue finished";
        }
    } finally {
        advancing = false;
    }
}

function onPlayerMessage(event) {
    // Only our own player frame gets a say
    if (event.origin !== YT_ORIGIN || event.source !== ytFrame.contentWindow) return;
    if (!event.data || typeof event.data !== "string") return;
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    if (!data) return;

    // Quality script couldn't find YouTube's controls
    if (data.ytq === "no-quality") {
        warn("Couldn't set max quality. YouTube's player may have changed");
        return;
    }
    if (["onReady", "onStateChange", "onError", "infoDelivery"].includes(data.event)) clearTimeout(silence);

    if (["onReady", "onStateChange", "infoDelivery"].includes(data.event)) alive = true;

    // Late reports from the old video are dropped
    if (switching && (data.event === "onStateChange" || data.event === "infoDelivery")) {
        if (!fromNewVideo(data)) return;
        switching = null;
        clearTimeout(swapTimer);
    }
    if (data.event === "onError") {
        switching = null;
        clearTimeout(swapTimer);
    }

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
        if (code === 153 || handled || foreign) return;
        handled = true;
        if (errorStreak <= currentQueue().videos.length) onEnded(true);
    }

    if (data.event === "infoDelivery" && data.info) {
        // Picking a suggestion inside the player must not touch the queue
        const shown = data.info.videoData?.video_id;
        if (shown && loadedId) {
            const other = shown !== loadedId;
            if (other && !foreign) message.textContent = "A different video is playing. Click a title to resume the queue";
            // Its timings don't belong to the queued video
            if (other !== foreign) {
                currentDuration = 0;
                lastTime = 0;
            }
            foreign = other;
        }
        if (typeof data.info.currentTime === "number") {
            if (data.info.currentTime > 0) started = true;
            lastTime = data.info.currentTime;
        }
        if (typeof data.info.duration === "number" && data.info.duration > 0) {
            currentDuration = data.info.duration;
        }
        showTimer();
        if (typeof data.info.playerState === "number") onPlayerState(data.info.playerState);
    }
}

window.addEventListener("message", onPlayerMessage);

// Backup ending check, ignored while paused
setInterval(() => {
    if (!switching && playerState !== 2 && currentDuration > 0 && lastTime >= currentDuration - 0.5) finishVideo();
}, 1000);

// Takes frame (iframe), greets each player it loads
function watchFrame(frame) {
    frame.addEventListener("load", () => {
        ytListen();
        setTimeout(() => {
            ytListen();
            applyTuning();
        }, 800);
    });
}

watchFrame(ytFrame);

document.getElementById("add-form").onsubmit = async e => {
    e.preventDefault();
    const box = document.getElementById("link");
    const link = box.value.trim();
    box.value = "";

    const id = videoIdFromLink(link);

    if (!id) {
        message.textContent = "Paste a YouTube video link";
        return;
    }

    const title = await fetchTitle(id);
    let duplicate = false;
    const saved = await change(draft => {
        const list = draft.playlists[draft.active];
        duplicate = list.videos.some(v => v.video_id === id);
        if (duplicate) return false;
        list.videos.push({ video_id: id, title: safeTitle(title) || id });
    });
    if (!saved) return;
    message.textContent = duplicate ? "Already queued"
        : title ? "" : "Added, but YouTube didn't return a title";
};

document.getElementById("play").onclick = playQueue;

document.getElementById("clear").onclick = async () => {
    const name = state.active;
    const count = currentQueue().videos.length;
    if (!count || !confirm(`Remove all ${count} videos from "${name}"? This can't be undone.`)) return;
    const saved = await change(draft => {
        if (!Object.hasOwn(draft.playlists, name)) return false;
        draft.playlists[name] = { videos: [], current_id: null, current_index: 0 };
    });
    if (saved) stopPlayer();
};

document.getElementById("new-playlist").onclick = async () => {
    const name = (prompt("Name for the new playlist") || "").trim().slice(0, 50);
    if (!name) return;
    if (name === "__proto__") {
        message.textContent = "That name can't be used";
        return;
    }
    let taken = false;
    await change(draft => {
        taken = Object.hasOwn(draft.playlists, name);
        if (taken) return false;
        draft.playlists[name] = { videos: [], current_id: null, current_index: 0 };
        draft.active = name;
    });
    if (taken) message.textContent = "A playlist with that name already exists";
};

document.getElementById("delete-playlist").onclick = async () => {
    const name = state.active;
    if (Object.keys(state.playlists).length <= 1) {
        message.textContent = "You can't delete your only playlist";
        return;
    }
    const count = currentQueue().videos.length;
    if (!confirm(`Delete playlist "${name}" and its ${count} videos? This can't be undone.`)) return;
    await change(draft => {
        if (!Object.hasOwn(draft.playlists, name) || Object.keys(draft.playlists).length <= 1) return false;
        delete draft.playlists[name];
        draft.active = Object.keys(draft.playlists)[0];
    });
};

document.getElementById("playlist").onchange = async e => {
    const name = e.target.value;
    await change(draft => {
        if (!Object.hasOwn(draft.playlists, name)) return false;
        draft.active = name;
    });
};

document.getElementById("settings").onchange = async e => {
    const box = e.target;
    if (!box.name) return;
    const value = box.type === "checkbox" ? box.checked
        : box.name === "volume" || box.name === "speed" ? Number(box.value)
            : box.value;
    if (!await change(draft => { draft.settings[box.name] = value; })) return;
    if (box.name === "volume") ytCommand("setVolume", value);
    if (box.name === "speed") ytCommand("setPlaybackRate", value);
};

// Takes data (state), saves it to the Downloads folder
function downloadBackup(data) {
    const file = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = `youtube-queue-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Takes data (state), keeps a copy of the current one, then replaces it
async function replaceAll(data) {
    try {
        await chrome.storage.local.set({ [IMPORT_BACKUP_KEY]: await readState() });
    } catch (err) {
        message.textContent = `Could not save: ${err.message}`;
        return false;
    }
    const saved = await change(draft => { Object.assign(draft, data); });
    if (saved) stopPlayer();
    return saved;
}

// Backup: download everything as a file
document.getElementById("export").onclick = async () => {
    try {
        downloadBackup(await readState());
    } catch (err) {
        message.textContent = `Could not export: ${err.message}`;
    }
};

document.getElementById("import").onclick = () => document.getElementById("import-file").click();

// Takes data (state), returns its video total
function countVideos(data) {
    return Object.values(data.playlists).reduce((sum, list) => sum + list.videos.length, 0);
}

// Takes data (state), returns a phrase like "2 playlists, 5 videos"
function describe(data) {
    const lists = Object.keys(data.playlists).length;
    const videos = countVideos(data);
    return `${lists} playlist${lists === 1 ? "" : "s"}, ${videos} video${videos === 1 ? "" : "s"}`;
}

// Restore: check the file, confirm, keep a copy, then replace
document.getElementById("import-file").onchange = async e => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    let copy;
    try {
        if (file.size > 5_000_000) throw new Error("too large");
        const raw = JSON.parse(await file.text());
        if (!isObject(raw) || !isObject(raw.playlists)) throw new Error("no playlists");
        copy = cleanState(raw);
        // Refuses files that would leave nothing behind by mistake
        const lists = Object.values(raw.playlists).filter(l => isObject(l) && Array.isArray(l.videos));
        const offered = lists.reduce((sum, l) => sum + l.videos.length, 0);
        if (!lists.length || (offered && !countVideos(copy.state))) throw new Error("nothing usable");
    } catch {
        message.textContent = "That file isn't a usable queue backup";
        return;
    }
    const skipped = copy.repaired ? " Damaged entries in the file will be skipped." : "";
    if (!confirm(`Replace your ${describe(state)} with the backup's ${describe(copy.state)}? Settings are replaced too.${skipped}`)) return;
    if (await replaceAll(copy.state)) message.textContent = "Backup restored";
};

chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[STORE_KEY]) return;
    try {
        state = cleanState(changes[STORE_KEY].newValue).state;
        render();
    } catch (err) {
        lockPage(err.message);
    }
});

(async () => {
    try {
        // Repairs and upgrades older saves once
        state = await updateState(() => {});
        render();
        const backup = (await chrome.storage.local.get(BACKUP_KEY))[BACKUP_KEY];
        if (backup && !backup.seen) {
            message.textContent = "Some saved data was damaged and has been repaired. The original was kept";
            await chrome.storage.local.set({ [BACKUP_KEY]: { ...backup, seen: true } });
        }
    } catch (err) {
        lockPage(`Could not load your queue: ${err.message}`);
    }
})();
