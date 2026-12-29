// Cache and Help panels

document.getElementById("open-help").onclick = () => document.getElementById("help-dialog").showModal();

const dataDialog = document.getElementById("data-dialog");

// Takes key (string), returns that safety copy as a state, or null
async function safetyCopy(key) {
    const got = (await chrome.storage.local.get(key))[key];
    const raw = key === BACKUP_KEY ? got?.data : got;
    if (!isObject(raw) || !isObject(raw.playlists)) return null;
    try {
        return cleanState(raw).state;
    } catch {
        return null;
    }
}

// Fills in what each safety copy holds
async function showCopies() {
    for (const [name, key] of [["import", IMPORT_BACKUP_KEY], ["repair", BACKUP_KEY]]) {
        const copy = await safetyCopy(key);
        document.getElementById(`restore-${name}`).disabled = !copy;
        document.getElementById(`copy-${name}`).textContent = copy ? describe(copy) : "none";
    }
}

// Takes key (string), replaces everything with that copy after asking
async function restoreCopy(key) {
    const copy = await safetyCopy(key);
    if (!copy) return;
    if (!confirm(`Replace your ${describe(state)} with the copy's ${describe(copy)}?`)) return;
    dataDialog.close();
    if (await replaceAll(copy)) message.textContent = "Safety copy restored";
}

const choice = name => document.getElementById(`clear-${name}`);
const eraseWord = document.getElementById("erase-word");

// The button works only once the choice is complete
function checkChoices() {
    const erasing = choice("queues").checked;
    document.getElementById("erase-guard").hidden = !erasing;
    const any = erasing || choice("copies").checked || choice("settings").checked;
    document.getElementById("clear-data").disabled = !any || (erasing && eraseWord.value !== "ERASE");
}

async function clearSelected() {
    const [copies, settings, queues] = ["copies", "settings", "queues"].map(n => choice(n).checked);
    const picked = [copies && "safety copies", settings && "settings", queues && "ALL playlists and videos"].filter(Boolean);
    if (!confirm(`Clear ${picked.join(", ")}?`)) return;
    dataDialog.close();
    try {
        // Erasing queues always leaves two ways back
        const before = queues ? await readState() : null;
        if (before) downloadBackup(before);
        if (copies) await chrome.storage.local.remove([BACKUP_KEY, IMPORT_BACKUP_KEY]);
        if (before) await chrome.storage.local.set({ [IMPORT_BACKUP_KEY]: before });
    } catch (err) {
        message.textContent = `Nothing was erased: ${err.message}`;
        return;
    }
    if (settings || queues) {
        const fresh = defaultState();
        const saved = await change(draft => {
            if (settings) draft.settings = fresh.settings;
            if (!queues) return;
            draft.playlists = fresh.playlists;
            draft.active = fresh.active;
        });
        if (!saved) return;
        if (queues) stopPlayer();
    }
    message.textContent = `Cleared ${picked.join(", ")}`;
}

for (const box of [choice("copies"), choice("settings"), choice("queues")]) box.onchange = checkChoices;
eraseWord.oninput = checkChoices;
document.getElementById("clear-data").onclick = clearSelected;

document.getElementById("open-data").onclick = async () => {
    // Every visit starts with nothing picked
    for (const name of ["copies", "settings", "queues"]) choice(name).checked = false;
    eraseWord.value = "";
    checkChoices();
    const bytes = await chrome.storage.local.getBytesInUse(null);
    document.getElementById("usage").textContent =
        `This add-on stores ${(bytes / 1024).toFixed(1)} KB. Edge's own cache and history are not touched.`;
    await showCopies();
    dataDialog.showModal();
};
document.getElementById("restore-import").onclick = () => restoreCopy(IMPORT_BACKUP_KEY);
document.getElementById("restore-repair").onclick = () => restoreCopy(BACKUP_KEY);
