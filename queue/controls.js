// Playback controls beyond Play

// Skips ahead and keeps the skipped video
async function playNext() {
    if (!loadedId) {
        message.textContent = "Press Play first";
        return;
    }
    foreign = false;
    handled = true;
    await onEnded(true, { manual: true });
}

// Goes back to the last one played, or the one above
async function playPrevious() {
    if (!loadedId) {
        message.textContent = "Press Play first";
        return;
    }
    const ids = currentQueue().videos.map(v => v.video_id);
    let target = null;
    while (history.length && !target) {
        const id = history.pop();
        if (id !== loadedId && ids.includes(id)) target = id;
    }
    const at = ids.indexOf(loadedId);
    target ??= (at >= 0 ? ids[at - 1] : above.findLast(id => ids.includes(id))) ?? null;
    if (!target) {
        message.textContent = "No earlier video";
        return;
    }
    // Going back shouldn't record where we came from
    const kept = [...history];
    await playVideo(target);
    history.splice(0, history.length, ...kept);
}

// Picks up at the saved video, or starts the queue
async function resumeQueue() {
    const q = currentQueue();
    if (q.videos.some(v => v.video_id === q.current_id)) {
        errorStreak = 0;
        await playVideo(q.current_id);
    } else await playQueue();
}

document.getElementById("resume").onclick = resumeQueue;
document.getElementById("next").onclick = playNext;
document.getElementById("previous").onclick = playPrevious;

// Takes seconds (number), returns "m:ss" or "h:mm:ss"
function clock(seconds) {
    const total = Math.max(0, Math.round(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total / 60) % 60;
    const rest = String(total % 60).padStart(2, "0");
    return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

// Length and time left, corner of the settings panel
function showTimer() {
    document.getElementById("timer").textContent = currentDuration > 0 && !foreign
        ? `Length ${clock(currentDuration)} · Left ${clock(currentDuration - lastTime)}` : "";
}

// The last video deleted, for one Undo
let deleted = null;
const undoButton = document.getElementById("undo");

// Takes gone ({ list, at, video }), turns the Undo button on
function offerUndo(gone) {
    deleted = gone;
    undoButton.disabled = false;
    undoButton.title = gone.video.title;
}

undoButton.onclick = async () => {
    const { list, at, video } = deleted;
    const saved = await change(draft => {
        if (!Object.hasOwn(draft.playlists, list)) return false;
        const q = draft.playlists[list];
        if (q.videos.some(v => v.video_id === video.video_id)) return false;
        const spot = Math.min(at, q.videos.length);
        q.videos.splice(spot, 0, video);
        if (q.current_id && q.current_id !== video.video_id && spot <= q.current_index) q.current_index++;
        if (q.current_id === video.video_id) q.current_index = spot;
    });
    if (saved) {
        undoButton.disabled = true;
        undoButton.title = "";
    }
};

// The video being dragged
let dragged = null;

// Takes row (li) and id (string), lets the row be dragged and dropped on
function makeDraggable(row, id) {
    row.draggable = true;
    const lowerHalf = e => e.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2;
    row.ondragstart = e => {
        dragged = id;
        e.dataTransfer.setData("text/plain", id);
        e.dataTransfer.effectAllowed = "move";
    };
    row.ondragover = e => {
        if (!dragged) return;
        e.preventDefault();
        row.dataset.drop = lowerHalf(e) ? "below" : "above";
    };
    row.ondragleave = () => delete row.dataset.drop;
    row.ondragend = () => { dragged = null; };
    row.ondrop = e => {
        e.preventDefault();
        const after = lowerHalf(e);
        delete row.dataset.drop;
        if (dragged && dragged !== id) moveNextTo(dragged, id, after);
        dragged = null;
    };
}

// Takes id and target (strings), places id before or after target
async function moveNextTo(id, target, after) {
    await change(draft => {
        const q = draft.playlists[draft.active];
        const from = q.videos.findIndex(v => v.video_id === id);
        if (from < 0 || !q.videos.some(v => v.video_id === target)) return false;
        const [video] = q.videos.splice(from, 1);
        const to = q.videos.findIndex(v => v.video_id === target) + (after ? 1 : 0);
        q.videos.splice(to, 0, video);
        const spot = q.videos.findIndex(v => v.video_id === q.current_id);
        if (spot >= 0) q.current_index = spot;
    });
}

// The video waiting in the Move dialog
let moving = null;
const moveDialog = document.getElementById("move-dialog");

// Takes id (string), asks which playlist to move or copy to
function askMove(id) {
    const others = Object.keys(state.playlists).filter(n => n !== state.active);
    if (!others.length) {
        message.textContent = "Create another playlist first, using New";
        return;
    }
    moving = { id, from: state.active };
    document.getElementById("move-title").textContent = currentQueue().videos.find(v => v.video_id === id).title;
    document.getElementById("move-target").replaceChildren(...others.map(n => new Option(n, n)));
    moveDialog.returnValue = "";
    moveDialog.showModal();
}

// Takes keep (true copies), sends the waiting video to the chosen list
async function sendToList(keep) {
    const { id, from } = moving;
    const to = document.getElementById("move-target").value;
    await change(draft => {
        if (!Object.hasOwn(draft.playlists, from) || !Object.hasOwn(draft.playlists, to)) return false;
        const source = draft.playlists[from];
        const target = draft.playlists[to];
        const at = source.videos.findIndex(v => v.video_id === id);
        if (at < 0) return false;
        if (!target.videos.some(v => v.video_id === id)) target.videos.push({ ...source.videos[at] });
        if (keep) return;
        source.videos.splice(at, 1);
        if (at < source.current_index) source.current_index--;
        sessionPlayed.delete(id);
    });
}

moveDialog.onclose = () => {
    if (moveDialog.returnValue === "move") sendToList(false);
    if (moveDialog.returnValue === "copy") sendToList(true);
};

const searchBox = document.getElementById("search");

// Hides rows whose title lacks the search text
function applySearch() {
    const wanted = searchBox.value.trim().toLowerCase();
    const videos = currentQueue().videos;
    let shown = 0;
    for (const v of videos) {
        const match = v.title.toLowerCase().includes(wanted);
        rows.get(v.video_id).hidden = !match;
        if (match) shown++;
    }
    document.getElementById("search-count").textContent = wanted ? `${shown} of ${videos.length}` : "";
}

searchBox.oninput = applySearch;

// Marks this tab as the one shortcuts should reach
async function claimShortcuts() {
    const tab = await chrome.tabs.getCurrent();
    if (tab) await chrome.storage.session.set({ ytqPlayer: tab.id });
}

async function togglePlay() {
    if (!loadedId) return resumeQueue();
    // 1 playing, 3 buffering
    ytCommand(playerState === 1 || playerState === 3 ? "pauseVideo" : "playVideo");
}

const COMMANDS = { "play-pause": togglePlay, next: playNext, previous: playPrevious };

// Only the background sends these, never a web page's tab
chrome.runtime.onMessage.addListener((msg, sender) => {
    if (msg?.type !== "command" || sender.id !== chrome.runtime.id || sender.tab) return;
    chrome.tabs.getCurrent().then(tab => {
        if (tab?.id === msg.tabId && Object.hasOwn(COMMANDS, msg.name)) COMMANDS[msg.name]();
    });
});

// Full screen on our own box, so a rebuilt player stays large
function toggleFullScreen() {
    if (documentPictureInPicture.window) return;
    const change = document.fullscreenElement
        ? document.exitFullscreen()
        : document.querySelector(".screen").requestFullscreen();
    change.catch(() => { message.textContent = "Edge blocked full screen. Click the Full screen button"; });
}

document.getElementById("fullscreen").onclick = toggleFullScreen;

// F key, except while typing or in a panel
document.addEventListener("keydown", e => {
    if (e.key.toLowerCase() !== "f" || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
    if (e.target.closest?.("input, select, textarea, dialog")) return;
    e.preventDefault();
    toggleFullScreen();
});
