// Saved data: defaults, validation, locked updates
const STORE_KEY = "ytq";
const BACKUP_KEY = "ytq_backup";
const IMPORT_BACKUP_KEY = "ytq_before_import";
const DATA_VERSION = 1;

// Allowed values per setting
const CHOICES = {
    add_mode: ["top", "next", "bottom"],
    after_watch: ["keep", "remove"],
    end_mode: ["stop", "loop"],
    theme: ["dark", "light"],
    quality: ["max", "auto"],
    mini_size: ["small", "medium", "large"],
    speed: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
};

// Returns a new empty state (object)
function defaultState() {
    return {
        version: DATA_VERSION,
        active: "My queue",
        settings: {
            add_mode: "bottom", after_watch: "remove", end_mode: "stop", shuffle: false,
            theme: "dark", volume: 100, speed: 1, quality: "max", mini_size: "medium"
        },
        playlists: { "My queue": { videos: [], current_id: null, current_index: 0 } }
    };
}

function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isVideoId(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{11}$/.test(value);
}

// Takes title (any), returns up to 200 printable characters
function safeTitle(title) {
    if (typeof title !== "string") return "";
    return title.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200);
}

// Takes raw (any), returns { state, repaired }. Raises Error if saved by a newer version
function cleanState(raw) {
    const state = defaultState();
    if (raw === undefined) return { state, repaired: false };
    if (!isObject(raw)) return { state, repaired: true };
    if (raw.version > DATA_VERSION) throw new Error("Data was saved by a newer version of this add-on");

    let repaired = false;

    // Settings
    const saved = isObject(raw.settings) ? raw.settings : {};
    for (const name of Object.keys(state.settings)) {
        const value = saved[name];
        if (value === undefined) continue;
        const valid = name === "shuffle" ? typeof value === "boolean"
            : name === "volume" ? Number.isFinite(value) && value >= 0 && value <= 100
                : CHOICES[name].includes(value);
        if (valid) state.settings[name] = value;
        else repaired = true;
    }

    // Playlists
    const lists = [];
    for (const [name, list] of Object.entries(isObject(raw.playlists) ? raw.playlists : {})) {
        if (name === "__proto__" || !isObject(list) || !Array.isArray(list.videos)) {
            repaired = true;
            continue;
        }
        const seen = new Set();
        const videos = list.videos.filter(v => isObject(v) && isVideoId(v.video_id)
            && !seen.has(v.video_id) && seen.add(v.video_id))
            .map(v => ({ video_id: v.video_id, title: safeTitle(v.title) || v.video_id }));
        if (videos.length !== list.videos.length) repaired = true;
        lists.push([name, {
            videos,
            current_id: isVideoId(list.current_id) ? list.current_id : null,
            current_index: Number.isInteger(list.current_index) && list.current_index >= 0 ? list.current_index : 0
        }]);
    }
    if (lists.length) state.playlists = Object.fromEntries(lists);
    else repaired = true;

    // Active playlist
    if (Object.hasOwn(state.playlists, raw.active)) state.active = raw.active;
    else {
        state.active = Object.keys(state.playlists)[0];
        repaired = true;
    }
    return { state, repaired };
}

// Returns the saved state (object). Raises Error if storage fails
async function readState() {
    const got = await chrome.storage.local.get(STORE_KEY);
    return cleanState(got[STORE_KEY]).state;
}

// Takes change (function on state; false skips the save), returns state (object)
// One change at a time across the queue page and background
function updateState(change) {
    return navigator.locks.request(STORE_KEY, async () => {
        const raw = (await chrome.storage.local.get(STORE_KEY))[STORE_KEY];
        const { state, repaired } = cleanState(raw);
        const keep = change(state) !== false;
        // Keeps the damaged original before writing over it
        if (repaired) await chrome.storage.local.set({ [BACKUP_KEY]: { data: raw, seen: false } });
        if (keep || repaired || raw?.version !== DATA_VERSION) await chrome.storage.local.set({ [STORE_KEY]: state });
        return state;
    });
}
