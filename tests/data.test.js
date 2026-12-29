// Run from the add-on folder: node --test
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "shared", "store.js"), "utf8");

// Loads store.js with stand-in storage and a real one-at-a-time lock
function load(stored, failSave) {
    const data = { ...stored };
    let line = Promise.resolve();
    const context = vm.createContext({
        chrome: { storage: { local: {
            get: async key => structuredClone({ [key]: data[key] }),
            set: async o => { if (failSave) throw new Error("disk full"); Object.assign(data, structuredClone(o)); }
        } } },
        navigator: { locks: { request: (name, run) => (line = line.then(run, run)) } }
    });
    vm.runInContext(source, context);
    return { context, data };
}

const video = c => ({ video_id: c.repeat(11), title: c });

test("damaged data is repaired and the original kept", async () => {
    const bad = { active: "gone", settings: { volume: 900, theme: "pink" },
        playlists: { A: { videos: [video("a"), { video_id: "<x>" }, null], current_index: -4 }, B: 7 } };
    const { context, data } = load({ ytq: bad });
    await context.updateState(() => {});
    assert.equal(data.ytq.active, "A");
    assert.equal(data.ytq.playlists.A.videos.length, 1);
    assert.equal(data.ytq.settings.volume, 100);
    assert.equal(data.ytq_backup.data.active, "gone");
});

test("older saves are upgraded without being called damaged", async () => {
    const old = { active: "My queue", settings: { volume: 40 },
        playlists: { "My queue": { videos: [video("a")], current_id: null, current_index: 0 } } };
    const { context, data } = load({ ytq: old });
    await context.updateState(() => false);
    assert.equal(data.ytq.version, 1);
    assert.equal(data.ytq.settings.volume, 40);
    assert.equal(data.ytq_backup, undefined);
});

test("data from a newer version is left alone", async () => {
    const { context, data } = load({ ytq: { version: 2 } });
    await assert.rejects(context.updateState(() => {}), /newer version/);
    assert.equal(data.ytq.version, 2);
});

test("changes made at the same time are all kept", async () => {
    const { context, data } = load({});
    await Promise.all(["a", "b", "c"].map(c =>
        context.updateState(s => { s.playlists["My queue"].videos.push(video(c)); })));
    assert.equal(data.ytq.playlists["My queue"].videos.length, 3);
});

test("a failed save is reported", async () => {
    await assert.rejects(load({}, true).context.updateState(() => {}), /disk full/);
});
