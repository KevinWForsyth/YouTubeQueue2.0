import json

from harness import check, vid


def message(g):
    return g.text_content("#message")


def test_damaged_data_repaired(ext):
    ext.js("() => chrome.storage.local.set({ytq: {active: 'My queue', settings: {volume: 999}, playlists:"
           " {'My queue': {videos: [{video_id: 'aaaaaaaaaaa', title: 'A'}, {video_id: 'bad'}]}}}})")
    g = ext.queue_page()
    check(ext.titles() == ["A"] and "repaired" in message(g), "not repaired")
    check(ext.stored("ytq_backup") is not None, "original not kept")


def test_confirm_and_playlist_names(ext):
    ext.put("a")
    g = ext.queue_page()

    def click(selector, reply):
        ext.answers.append(reply)
        g.click(selector)
        g.wait_for_timeout(500)

    click("#clear", False)
    check(ext.titles() == ["a"], "Clear ignored Cancel")
    click("#new-playlist", "constructor")
    check("constructor" in ext.stored()["playlists"], "'constructor' not created")
    click("#new-playlist", "constructor")
    check("already exists" in message(g), "no duplicate message")
    click("#new-playlist", "__proto__")
    check("can't be used" in message(g), "__proto__ not refused")
    click("#delete-playlist", False)
    check("constructor" in ext.stored()["playlists"], "Delete ignored Cancel")
    click("#delete-playlist", True)
    check(list(ext.stored()["playlists"]) == ["My queue"], "not deleted")


def test_switch_stops_video(ext):
    ext.put("a")
    g = ext.queue_page()
    ext.play(g, "a")
    ext.answers.append("Other")
    g.click("#new-playlist")
    g.wait_for_timeout(800)
    check(vid("a") not in g.get_attribute("#yt-player", "src"), "old video kept playing")


def test_simultaneous_changes_and_one_tab(ext):
    ext.put("a")
    y = ext.youtube()
    for button in y.query_selector_all(".pb-add"):
        button.click()
    y.wait_for_timeout(2500)
    check(sorted(ext.titles()) == ["Vd", "Ve", "Vf", "Vg", "a"], f"lost adds: {ext.titles()}")
    ext.js("() => chrome.action.onClicked.dispatch({})")
    y.wait_for_timeout(1000)
    tabs = ext.js("chrome.runtime.getContexts({contextTypes: ['TAB']})"
                  ".then(a => a.filter(x => x.documentUrl.includes('queue.html')).length)")
    check(tabs == 1, f"{tabs} queue tabs")


def test_failed_save_export_import(ext):
    ext.put("ab")
    g = ext.queue_page()
    g.evaluate("() => { window.realSet = chrome.storage.local.set.bind(chrome.storage.local);"
               " chrome.storage.local.set = async () => { throw new Error('quota') }; }")
    g.click("li >> text=Delete")
    g.wait_for_timeout(500)
    check("Could not save" in message(g) and ext.titles() == ["a", "b"], "failed save not handled")
    g.evaluate("() => { chrome.storage.local.set = window.realSet; }")
    with g.expect_download() as download:
        g.click("#export")
    path = download.value.path()
    with open(path) as file:
        check(len(json.load(file)["playlists"]["My queue"]["videos"]) == 2, "export incomplete")
    g.click("#clear")
    g.wait_for_timeout(500)
    g.set_input_files("#import-file", path)
    g.wait_for_timeout(800)
    check(ext.titles() == ["a", "b"], "import did not restore")
    g.set_input_files("#import-file", files=[{"name": "x.json", "mimeType": "application/json", "buffer": b"no"}])
    g.wait_for_timeout(500)
    check("isn't a usable" in message(g), "bad file accepted")


def test_warnings(ext):
    ext.put("a")
    g = ext.queue_page()
    g.evaluate("() => { window.seen = []; new MutationObserver(() => seen.push(message.textContent))"
               ".observe(message, {childList: true}); }")
    ext.play(g, "a")
    g.evaluate("() => { document.getElementById('yt-player').src += '&bare=1'; }")
    g.wait_for_timeout(16500)
    check(any("max quality" in s for s in g.evaluate("seen")), "no quality warning")


def test_silent_player_warning(ext):
    ext.put("a")
    g = ext.queue_page()
    g.evaluate("id => playVideo(id)", vid("a"))
    g.wait_for_timeout(16500)
    check("isn't reporting" in message(g), "no warning")
