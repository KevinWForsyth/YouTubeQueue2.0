// Picture in picture window: the player moves there with a few controls

// Player sizes, width and height (nothing under 200 tall)
const MINI_SIZES = { small: [384, 216], medium: [512, 288], large: [640, 360] };
const MINI_BAR = 40;

// The queue page's own player, and the mini window while open
const mainFrame = ytFrame;
let mini = null;
let opening = false;

// Takes resume ({ at, paused }), loads the current video into the active player
function reloadPlayer(resume) {
    if (!loadedId) return;
    foreign = false;
    playerState = null;
    loadFrame(loadedId, resume);
}

// Takes on (boolean), shows where the video went
function showAway(on) {
    document.querySelector(".screen").classList.toggle("away", on);
    document.getElementById("mini-note").hidden = !on;
    document.getElementById("fullscreen").disabled = on;
}

// Takes name (string), resizes the window so the player matches
function sizeMini(name) {
    const [width, height] = MINI_SIZES[name];
    // resizeTo counts the title bar and borders too
    mini.resizeTo(width + mini.outerWidth - mini.innerWidth,
        height + MINI_BAR + mini.outerHeight - mini.innerHeight);
    markSize(name);
    change(draft => { draft.settings.mini_size = name; });
}

function markSize(name) {
    for (const button of mini.document.querySelectorAll("[data-size]")) {
        button.setAttribute("aria-pressed", String(button.dataset.size === name));
    }
}

// Takes win (Window), adds the player page and buttons, returns the player (iframe)
async function buildMini(win) {
    const doc = win.document;
    doc.title = "Queue";
    // Stylesheet links don't load in this window, so copy the text in
    const style = doc.createElement("style");
    style.textContent = await (await fetch(chrome.runtime.getURL("queue/mini.css"))).text();
    doc.head.append(style);

    const host = doc.createElement("iframe");
    host.allow = "autoplay; encrypted-media; fullscreen";
    const ready = new Promise(done => { host.onload = done; });
    host.src = chrome.runtime.getURL("queue/mini-player.html");

    const hud = doc.createElement("nav");
    hud.id = "hud";
    const add = (label, text, onclick) => {
        const button = doc.createElement("button");
        button.textContent = text;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.onclick = onclick;
        hud.append(button);
        return button;
    };
    const gap = () => {
        const space = doc.createElement("span");
        space.className = "gap";
        hud.append(space);
    };
    add("Previous", "⏮", () => playPrevious());
    add("Play or pause", "⏯", () => togglePlay());
    add("Next", "⏭", () => playNext());
    gap();
    for (const name of Object.keys(MINI_SIZES)) {
        const label = name[0].toUpperCase() + name.slice(1);
        add(label, label[0], () => sizeMini(name)).dataset.size = name;
    }
    gap();
    add("Back to queue", "✕", () => win.close());
    doc.body.append(host, hud);
    await ready;
    return host.contentDocument.getElementById("yt-player");
}

// Takes nothing, moves the player into its own always-on-top window
async function openMini() {
    if (mini || opening) return void mini?.close();
    if (!loadedId) {
        message.textContent = "Press Play first";
        return;
    }
    const resume = { at: lastTime, paused: playerState === 2 };
    const [width, height] = MINI_SIZES[state.settings.mini_size];
    let win = null;
    let frame = null;
    opening = true;
    try {
        win = await documentPictureInPicture.requestWindow({ width, height: height + MINI_BAR });
        frame = await buildMini(win);
        if (!frame) throw new Error("no player");
    } catch {
        win?.close();
        message.textContent = "Edge couldn't open picture in picture";
        return;
    } finally {
        opening = false;
    }

    mini = win;
    if (document.fullscreenElement) document.exitFullscreen();
    mainFrame.src = BLANK_PLAYER;
    ytFrame = frame;
    watchFrame(frame);
    frame.ownerDocument.defaultView.addEventListener("message", onPlayerMessage);
    win.addEventListener("pagehide", closeMini);
    markSize(state.settings.mini_size);
    showAway(true);
    reloadPlayer(resume);
}

// Brings the player back when the window closes
function closeMini() {
    const resume = { at: lastTime, paused: playerState === 2 };
    mini = null;
    ytFrame = mainFrame;
    showAway(false);
    reloadPlayer(resume);
}

document.getElementById("pip").onclick = openMini;
