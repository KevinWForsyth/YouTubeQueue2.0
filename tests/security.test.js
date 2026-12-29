// Run from the add-on folder: node --test tests/security.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");

// Loads background.js against a stand-in for the browser
function loadBackground() {
    const seen = { rules: null, saved: null, listener: null };
    const chrome = {
        runtime: {
            id: "abc", getURL: p => p, getContexts: async () => [{}],
            onMessage: { addListener: f => { seen.listener = f; } },
            onInstalled: { addListener() {} }
        },
        action: { onClicked: { addListener() {} } },
        tabs: { create: async () => ({ id: 1 }) },
        windows: { update: async () => {} },
        contextMenus: { onClicked: { addListener() {} } },
        commands: { onCommand: { addListener() {} } },
        storage: { local: { get: async () => ({}), set: async o => { if (o.ytq) seen.saved = o.ytq; } } },
        declarativeNetRequest: { updateDynamicRules: async r => { seen.rules = r; } }
    };
    const navigator = { locks: { request: (name, run) => run() } };
    const context = vm.createContext({ chrome, URL, navigator });
    context.importScripts = (...files) => files.forEach(f => vm.runInContext(read(f), context));
    vm.runInContext(read("background.js"), context);
    return seen;
}

const good = { id: "abc", frameId: 0, url: "https://www.youtube.com/" };
const add = { type: "add", link: "https://youtu.be/aaaaaaaaaaa", title: "A" };
const send = (seen, msg, sender) => new Promise(done => {
    if (seen.listener(msg, sender, done) !== true) done("ignored");
});

test("link parser accepts only YouTube", () => {
    const context = vm.createContext({ URL });
    vm.runInContext(read("shared/link.js"), context);
    const id = context.videoIdFromLink;
    for (const ok of ["https://www.youtube.com/watch?v=aaaaaaaaaaa", "https://youtu.be/aaaaaaaaaaa",
        "https://m.youtube.com/shorts/aaaaaaaaaaa"]) assert.equal(id(ok), "aaaaaaaaaaa");
    for (const bad of ["https://example.com/watch?v=aaaaaaaaaaa", "https://evilyoutu.be/aaaaaaaaaaa",
        "https://youtube.com.evil.test/watch?v=aaaaaaaaaaa", "javascript:alert(1)", "aaaaaaaaaaa"])
        assert.equal(id(bad), null);
});

test("good add request is saved with a trimmed, clean title", async () => {
    const seen = loadBackground();
    await send(seen, { ...add, title: "x\u0000\n" + "y".repeat(500) }, good);
    const title = seen.saved.playlists["My queue"].videos[0].title;
    assert.equal(title.length, 200);
    assert.ok(!/[\u0000-\u001f]/.test(title));
});

test("bad senders and bad messages are ignored", async () => {
    for (const [msg, sender] of [
        [add, { ...good, id: "other" }],
        [add, { ...good, url: "https://evil.test/" }],
        [add, { ...good, url: "https://www.youtube.com.evil.test/" }],
        [add, { ...good, frameId: 3 }],
        [{ ...add, link: 5 }, good],
        [null, good]
    ]) {
        const seen = loadBackground();
        assert.equal(await send(seen, msg, sender), "ignored");
        assert.equal(seen.saved, null);
    }
});

test("header rule is tied to this extension", () => {
    const rule = loadBackground().rules.addRules[0];
    assert.deepEqual([...rule.condition.initiatorDomains], ["abc"]);
    assert.equal(rule.action.requestHeaders[0].value, "https://abc/");
});

test("manifest asks for no more than needed", () => {
    const manifest = JSON.parse(read("manifest.json"));
    assert.deepEqual(manifest.permissions, ["storage", "declarativeNetRequestWithHostAccess", "contextMenus"]);
    assert.deepEqual(manifest.host_permissions, ["https://www.youtube.com/*"]);
});
