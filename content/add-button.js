const VIDEO_LINKS = 'a[href*="/watch?v="], a[href^="/shorts/"]';
const DURATION_RE = /^\d+(:\d+)+$/;

function cleanTitle(text) {
    if (!text) return "";
    text = text.replace(/\s+/g, " ").trim();
    if (!text || DURATION_RE.test(text)) return "";
    return text.slice(0, 200);
}

function titleFor(link) {
    // 1. Thumbnail image inside the link often has the real title in alt/title
    const img = link.querySelector("img[alt], img[title]");
    if (img) {
        const t = cleanTitle(img.getAttribute("alt") || img.getAttribute("title"));
        if (t) return t;
    }
    // 2. aria-label / title on the link itself
    const direct = cleanTitle(link.getAttribute("aria-label") || link.getAttribute("title"));
    if (direct) return direct;
    // 3. Visible text (skip if it's just a duration like 24:53)
    const visible = cleanTitle(link.textContent);
    if (visible) return visible;
    // 4. Fallback: walk up to the tile container and look for a heading/title link
    const tile = link.closest("ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer");
    if (tile) {
        const titleEl = tile.querySelector("#video-title, a#video-title-link, h3 a, h3 span");
        const tileTitle = cleanTitle(titleEl?.getAttribute("title") || titleEl?.textContent);
        if (tileTitle) return tileTitle;
    }
    return "";
}

// Read at click time, since YouTube swaps videos without reloading
function watchTitle() {
    return cleanTitle(
        document.querySelector("h1 yt-formatted-string")?.textContent
        // The tab name can carry a notification count
        || document.title.replace(/^\(\d+\+?\)\s*/, "").replace(/ - YouTube$/, "")
    );
}

function makeAddButton(getLink, getTitle) {
    const button = document.createElement("button");
    button.className = "pb-add";
    button.type = "button";
    button.dataset.state = "add";
    button.title = "Send to queue";
    button.setAttribute("aria-label", "Send to queue");
    button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        // Scripted clicks don't count
        if (!event.isTrusted) return;
        const show = error => {
            button.dataset.state = error ? "fail" : "done";
            button.title = error || "Added";
            setTimeout(() => {
                button.dataset.state = "add";
                button.title = "Send to queue";
            }, 1500);
        };
        try {
            chrome.runtime.sendMessage({ type: "add", link: getLink(), title: getTitle() },
                result => show(result ? result.error : "No reply"));
        } catch {
            show("Add-on was updated. Reload this page");
        }
    });
    return button;
}

function isVideoTile(link) {
    if (link.querySelector("img, video")) return true;
    const box = link.getBoundingClientRect();
    return box.width >= 100 && box.height >= 80;
}

function addButtons(root = document) {
    for (const link of root.querySelectorAll(VIDEO_LINKS)) {
        if (link.querySelector(".pb-add") || !isVideoTile(link)) continue;
        const style = getComputedStyle(link);
        if (style.position === "static") link.style.position = "relative";
        if (style.display === "inline") link.style.display = "block";
        link.append(makeAddButton(() => link.href, () => titleFor(link)));
    }
    const player = document.getElementById("movie_player");
    if (!player) return;
    const own = player.querySelector(":scope > .pb-add");
    if (location.pathname !== "/watch") {
        // The miniplayer's video has no address to send
        own?.remove();
    } else if (!own) {
        player.append(makeAddButton(() => location.href, watchTitle));
    }
}

addButtons();
let pending = false;
const observer = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; addButtons(); }, 200);
});
observer.observe(document.body, { childList: true, subtree: true });