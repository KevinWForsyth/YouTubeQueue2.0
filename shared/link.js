// Returns the video ID from a YouTube link, or null for anything else
function videoIdFromLink(link) {
    try {
        const u = new URL(link);
        if (u.protocol !== "https:" && u.protocol !== "http:") return null;
        const host = u.hostname.replace(/^(www|m)\./, "");
        let id = "";
        if (host === "youtu.be") id = u.pathname.slice(1);
        else if (host === "youtube.com" || host === "music.youtube.com") {
            if (u.pathname === "/watch") id = u.searchParams.get("v") || "";
            else if (/^\/(shorts|live|embed)\//.test(u.pathname)) id = u.pathname.split("/")[2] || "";
        }
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    } catch { return null; }
}

// Takes id (string), returns title (string), or null if lookup fails
async function fetchTitle(id) {
    const page = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
    try {
        const reply = await fetch(`https://www.youtube.com/oembed?url=${page}&format=json`, { signal: AbortSignal.timeout(5000) });
        return reply.ok ? (await reply.json()).title || null : null;
    } catch {
        return null;
    }
}
