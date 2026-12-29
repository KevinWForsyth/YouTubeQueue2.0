# One or more tests per added feature
import time

from harness import ROOT, check, vid


def current(g):
    return g.evaluate("currentQueue().current_id")


def text(g, selector="#message"):
    return g.text_content(selector)


def press(g, selector, wait=1500):
    g.click(selector)
    g.wait_for_timeout(wait)


def test_01_next_and_previous(ext):
    ext.put("abc", after_watch="remove")
    g = ext.queue_page()
    ext.play(g, "a")
    press(g, "#next")
    check(current(g) == vid("b") and ext.titles() == ["a", "b", "c"], "Next failed or removed the skipped video")
    press(g, "#previous")
    check(current(g) == vid("a"), "Previous failed")
    ext.play(g, "c")
    press(g, "#next", 700)
    check("No next video" in text(g) and current(g) == vid("c"), "Next at the end should keep playing")


def test_02_resume(ext):
    ext.put("abc", "b")
    g = ext.queue_page()
    press(g, "#resume")
    check(current(g) == vid("b") and vid("b") in g.get_attribute("#yt-player", "src"), "did not resume at b")
    ext.put("abc")
    g.wait_for_timeout(600)
    g.reload()
    g.wait_for_timeout(700)
    press(g, "#resume")
    check(current(g) == vid("a"), "with nothing saved, Resume should start the queue")


def test_03_stop_after_this(ext):
    ext.put("abc", after_watch="remove")
    g = ext.queue_page()
    ext.play(g, "a")
    g.check("#stop-after")
    ext.end(g)
    check(ext.titles() == ["b", "c"] and "Stopped" in text(g), f"not stopped: {ext.titles()} {text(g)}")
    check("loadVideoById" not in " ".join(ext.frame(g).evaluate("got")), "next video started anyway")
    check(not g.is_checked("#stop-after"), "the switch should be one-time")
    press(g, "#resume")
    check(current(g) == vid("b"), "Resume did not continue")


def test_04_timer(ext):
    ext.put("ab")
    g = ext.queue_page()
    check(text(g, "#timer") == "", "timer shown with nothing playing")
    ext.play(g, "a")
    ext.say(g, {"currentTime": 65.4, "duration": 3725})
    check(text(g, "#timer") == "Length 1:02:05 · Left 1:01:00", f"timer says {text(g, '#timer')}")
    ext.say(g, {"currentTime": 3700})
    check(text(g, "#timer").endswith("Left 0:25"), "timer did not count down")
    g.evaluate("stopPlayer()")
    check(text(g, "#timer") == "", "timer not cleared")
    box = g.evaluate("() => { const t = document.getElementById('timer').getBoundingClientRect(),"
                     " s = document.getElementById('settings').getBoundingClientRect(); return [s.right - t.right, s.bottom - t.bottom]; }")
    check(box[0] < 30 and box[1] < 30, f"not in the bottom right corner: {box}")


def test_05_undo_delete(ext):
    ext.put("abc", "c")
    g = ext.queue_page()
    check(g.is_disabled("#undo"), "Undo active before any delete")
    g.click("#queue li:nth-child(2) >> text=Delete")
    g.wait_for_timeout(500)
    press(g, "#undo", 600)
    check(ext.titles() == ["a", "b", "c"] and g.is_disabled("#undo"), f"not restored: {ext.titles()}")
    check(ext.stored()["playlists"]["My queue"]["current_index"] == 2, "saved position drifted")


def test_06_thumbnails(ext):
    ext.put("ab")
    g = ext.queue_page()
    images = g.locator("#queue li img")
    check(images.count() == 2, "no thumbnails")
    first = images.first
    check(first.get_attribute("src") == f"https://i.ytimg.com/vi/{vid('a')}/mqdefault.jpg", "wrong address")
    check(first.get_attribute("loading") == "lazy" and first.get_attribute("alt") == "", "should load lazily, silent to readers")
    check(g.text_content("#queue li:first-child .title") == "1. a", "title text changed")


def test_07_drag_to_reorder(ext):
    ext.put("abcd", "b")
    g = ext.queue_page()
    g.drag_and_drop("#queue li:nth-child(4)", "#queue li:nth-child(1)", target_position={"x": 50, "y": 5})
    g.wait_for_timeout(600)
    check(ext.titles() == ["d", "a", "b", "c"], f"drag up gave {ext.titles()}")
    box = g.locator("#queue li:nth-child(3)").bounding_box()
    g.drag_and_drop("#queue li:nth-child(1)", "#queue li:nth-child(3)", target_position={"x": 50, "y": box["height"] - 5})
    g.wait_for_timeout(600)
    check(ext.titles() == ["a", "b", "d", "c"], f"drag down gave {ext.titles()}")
    check(ext.stored()["playlists"]["My queue"]["current_index"] == 1, "saved position drifted")


def test_08_move_and_copy(ext):
    ext.put("abc", "c")
    g = ext.queue_page()

    def open_row(n):
        g.click(f"#queue li:nth-child({n}) >> text=Move")
        g.wait_for_timeout(200)

    open_row(1)
    check("Create another playlist" in text(g) and not g.is_visible("#move-dialog"), "no guidance with one playlist")
    ext.answers.append("Music")
    press(g, "#new-playlist", 600)
    g.select_option("#playlist", "My queue")
    g.wait_for_timeout(400)
    open_row(1)
    check(g.locator("#move-target option").all_inner_texts() == ["Music"], "wrong choices")
    press(g, "#move-copy", 600)
    check(ext.titles() == ["a", "b", "c"] and ext.titles("Music") == ["a"], "copy failed")
    open_row(1)
    press(g, "#move-move", 600)
    check(ext.titles() == ["b", "c"] and ext.titles("Music") == ["a"], "move made a duplicate or failed")
    check(ext.stored()["playlists"]["My queue"]["current_index"] == 1, "saved position drifted")
    open_row(1)
    g.keyboard.press("Escape")
    g.wait_for_timeout(300)
    check(ext.titles() == ["b", "c"], "Escape changed something")


def test_09_search(ext):
    ext.put("abc")
    ext.js("() => chrome.storage.local.get('ytq').then(g => { ['Cats', 'Dogs', 'Bobcat'].forEach((t, i) =>"
           " g.ytq.playlists['My queue'].videos[i].title = t); return chrome.storage.local.set(g); })")
    g = ext.queue_page()
    shown = lambda: g.locator("#queue li:visible .title").all_inner_texts()
    g.fill("#search", "CAT")
    g.wait_for_timeout(300)
    check(shown() == ["1. Cats", "3. Bobcat"], f"filter shows {shown()}")
    check(text(g, "#search-count") == "2 of 3", "count wrong")
    g.click("#queue li:nth-child(3) >> text=Delete")
    g.wait_for_timeout(500)
    check(shown() == ["1. Cats"] and text(g, "#search-count") == "1 of 2", "filter lost after a change")
    g.fill("#search", "")
    g.wait_for_timeout(300)
    check(len(shown()) == 2 and text(g, "#search-count") == "", "clearing the search did not restore")


def test_10_right_click_add(ext):
    # Raises if the menu item was never created
    ext.js("() => chrome.contextMenus.update('ytq-add', {})")
    ext.js("() => { self.fetch = async () => ({ok: true, json: async () => ({title: 'Looked up'})}); }")
    click = lambda url: ext.js("u => chrome.contextMenus.onClicked.dispatch({menuItemId: 'ytq-add', linkUrl: u})", url)
    badge = lambda: ext.js("() => chrome.action.getBadgeText({})")
    click("https://youtu.be/" + vid("a"))
    time.sleep(1.5)
    check(ext.titles() == ["Looked up"] and badge() == "✓", f"not added: {ext.stored()} {badge()!r}")
    time.sleep(2)
    check(badge() == "", "badge stayed")
    click("https://example.com/watch?v=" + vid("b"))
    time.sleep(1)
    check(ext.titles() == ["Looked up"] and badge() == "!", "bad link not refused")


def test_11_shortcuts(ext):
    names = ext.js("() => chrome.commands.getAll().then(all => all.map(c => c.name))")
    check({"play-pause", "next", "previous"} <= set(names), f"commands missing: {names}")
    ext.put("abc")
    one, two = ext.queue_page(), ext.queue_page()
    ext.play(two, "a")
    fire = lambda name: (ext.js("n => chrome.commands.onCommand.dispatch(n)", name), two.wait_for_timeout(1200))
    sent = lambda: " ".join(ext.frame(two).evaluate("got"))
    fire("play-pause")
    check("pauseVideo" in sent(), "did not pause")
    ext.say(two, {"playerState": 2})
    fire("play-pause")
    check("playVideo" in sent(), "did not play")
    fire("next")
    check(current(two) == vid("b"), "next failed")
    check(vid("b") not in one.get_attribute("#yt-player", "src"), "the idle tab also reacted")
    fire("previous")
    check(current(two) == vid("a"), "previous failed")


def test_12_restore_safety_copy(ext):
    ext.put("abc")
    g = ext.queue_page()
    g.click("#open-data")
    check(g.is_disabled("#restore-import") and g.is_disabled("#restore-repair"), "nothing to restore yet")
    g.click("#data-dialog >> text=Close")
    g.set_input_files("#import-file", files=[{"name": "x.json", "mimeType": "application/json", "buffer":
        b'{"playlists":{"My queue":{"videos":[{"video_id":"zzzzzzzzzzz","title":"z"}]}}}'}])
    g.wait_for_timeout(800)
    check(ext.titles() == ["z"], "import failed")
    g.click("#open-data")
    ext.answers.append(False)
    g.click("#restore-import")
    g.wait_for_timeout(400)
    check(ext.titles() == ["z"] and "3 videos" in ext.dialogs[-1], "Cancel ignored or no counts")
    g.click("#restore-import")
    g.wait_for_timeout(800)
    check(ext.titles() == ["a", "b", "c"], f"not restored: {ext.titles()}")
    # Restoring keeps what it replaced, so it can be undone
    g.click("#open-data")
    g.click("#restore-import")
    g.wait_for_timeout(800)
    check(ext.titles() == ["z"], "could not undo the restore")


def fill_storage(ext):
    ext.put("abc", theme="light", volume=40)
    ext.js("() => chrome.storage.local.get('ytq').then(g => chrome.storage.local.set({ytq_before_import: g.ytq}))")


def test_13_clear_data_guardrails(ext):
    fill_storage(ext)
    g = ext.queue_page()
    g.click("#open-data")
    check(g.is_disabled("#clear-data"), "button active with nothing ticked")
    check(not any(g.is_checked(f"#clear-{n}") for n in ("copies", "settings", "queues")), "something pre-ticked")
    g.check("#clear-queues")
    g.fill("#erase-word", "erase")
    check(g.is_disabled("#clear-data"), "wrong word accepted")
    g.fill("#erase-word", "ERASE")
    ext.answers.append(False)
    g.click("#clear-data")
    g.wait_for_timeout(500)
    check(ext.titles() == ["a", "b", "c"], "Cancel ignored")


def test_13_clear_copies_and_settings_keeps_queue(ext):
    fill_storage(ext)
    g = ext.queue_page()
    g.click("#open-data")
    g.check("#clear-copies")
    g.check("#clear-settings")
    g.click("#clear-data")
    g.wait_for_timeout(900)
    state = ext.stored()
    check(ext.titles() == ["a", "b", "c"], "queue was lost")
    check(state["settings"]["theme"] == "dark" and state["settings"]["volume"] == 100, "settings not reset")
    check(ext.stored("ytq_before_import") is None, "copy not cleared")


def test_13_erase_backs_up_first(ext):
    fill_storage(ext)
    g = ext.queue_page()
    g.click("#open-data")
    g.check("#clear-copies")
    g.check("#clear-queues")
    g.fill("#erase-word", "ERASE")
    with g.expect_download() as download:
        g.click("#clear-data")
    g.wait_for_timeout(900)
    with open(download.value.path()) as file:
        check(vid("a") in file.read(), "backup file is missing the videos")
    check(ext.titles() == [], "not erased")
    check(len(ext.stored("ytq_before_import")["playlists"]["My queue"]["videos"]) == 3, "no copy to undo with")
    g.click("#open-data")
    check(g.is_disabled("#clear-data") and g.input_value("#erase-word") == "", "dialog remembered the last choice")


def test_14_help(ext):
    g = ext.queue_page()
    g.set_viewport_size({"width": 500, "height": 600})
    g.click("#open-help")
    body = g.text_content("#help-dialog")
    for topic in ("Getting started", "Shortcuts", "Troubleshooting", "153", "101", "Cache", "red +"):
        check(topic in body, f"help lacks {topic}")
    box = g.locator("#help-dialog").bounding_box()
    check(box["height"] <= 600 and box["width"] <= 500, f"help does not fit: {box}")
    g.keyboard.press("Escape")
    check(not g.is_visible("#help-dialog"), "Escape did not close")


def test_14_help_works_when_locked(ext):
    ext.js("() => chrome.storage.local.set({ytq: {version: 2}})")
    g = ext.queue_page()
    g.click("#open-help")
    check(g.is_visible("#help-dialog"), "help unavailable")
    g.click("#help-dialog >> text=Close")
    check(not g.is_visible("#help-dialog"), "cannot close")


def test_14_readme(ext):
    readme = (ROOT / "README.md").read_text()
    for topic in ("Install", "Update", "Troubleshooting", "Tests"):
        check(f"## {topic}" in readme, f"README lacks {topic}")


def test_15_disabled_buttons_look_disabled(ext):
    g = ext.queue_page()
    g.click("#open-data")
    look = lambda i: g.evaluate("i => getComputedStyle(document.getElementById(i)).opacity", i)
    check(float(look("clear-data")) < 0.6, "disabled button looks active")


def test_16_locked_page_player_setup_is_quiet(ext):
    ext.js("() => chrome.storage.local.set({ytq: {version: 2}})")
    g = ext.queue_page()
    # The delayed player setup runs after a frame load
    g.evaluate("applyTuning()")
    g.wait_for_timeout(1500)


FULL = "document.fullscreenElement && (document.fullscreenElement.id || document.fullscreenElement.className)"


def sent(ext, g):
    return " ".join(ext.frame(g).evaluate("got"))


def test_17_youtube_full_screen_survives_next_video(ext):
    ext.put("abc")
    g = ext.queue_page()
    ext.play(g, "a")
    ext.frame(g).click("#yt-full")
    g.wait_for_timeout(600)
    check(g.evaluate(FULL) == "yt-player", "did not go full screen")
    ext.end(g)
    check(current(g) == vid("b") and "loadVideoById" in sent(ext, g), "next video not loaded in place")
    check(g.evaluate(FULL) == "yt-player", "full screen was lost")
    ext.say(g, {"playerState": 1})
    ext.end(g)
    check(current(g) == vid("c") and g.evaluate(FULL) == "yt-player", "lost on the second change")


def test_17_old_video_reports_do_not_end_the_new_one(ext):
    ext.put("abc", after_watch="remove")
    g = ext.queue_page()
    ext.play(g, "a")
    ext.frame(g).evaluate("() => { window.deaf = true; }")
    g.evaluate("playNext()")
    g.wait_for_timeout(500)
    # Late reports from the video being replaced
    ext.say(g, {"currentTime": 99.9, "duration": 100, "videoData": {"video_id": vid("a")}})
    ext.say(g, {"playerState": 0})
    g.wait_for_timeout(1500)
    check(ext.titles() == ["a", "b", "c"] and current(g) == vid("b"), f"stale report acted on: {ext.titles()}")
    check("different video" not in text(g), "stale report raised a warning")


def test_17_silent_player_is_reloaded(ext):
    ext.put("abc")
    g = ext.queue_page()
    ext.play(g, "a")
    ext.frame(g).evaluate("() => { window.deaf = true; }")
    g.evaluate("playNext()")
    g.wait_for_timeout(8000)
    check(vid("b") in g.get_attribute("#yt-player", "src"), "no fallback reload")


def test_17_quality_set_again_for_next_video(ext):
    ext.put("abc")
    g = ext.queue_page()
    ext.play(g, "a")
    g.wait_for_timeout(1200)
    ext.end(g)
    g.wait_for_timeout(1500)
    check(ext.frame(g).evaluate("calls") == ["hd1080", "hd1080"], f"calls {ext.frame(g).evaluate('calls')}")


def test_18_full_screen_button_survives_a_reload(ext):
    ext.put("abc")
    g = ext.queue_page()
    ext.play(g, "a")
    press(g, "#fullscreen", 600)
    check(g.evaluate(FULL) == "screen", f"button gave {g.evaluate(FULL)}")
    # A changed quality setting forces a fresh player
    g.evaluate("() => updateState(s => { s.settings.quality = 'auto'; })")
    g.wait_for_timeout(600)
    ext.end(g)
    check(vid("b") in g.get_attribute("#yt-player", "src"), "player was not rebuilt")
    check(g.evaluate(FULL) == "screen", "full screen was lost")
    g.evaluate("document.exitFullscreen()")
    g.wait_for_timeout(500)
    check(g.evaluate(FULL) is None, "could not leave full screen")


def test_18_full_screen_key(ext):
    ext.put("a")
    g = ext.queue_page()
    g.keyboard.press("f")
    g.wait_for_timeout(600)
    check(g.evaluate(FULL) == "screen", "F did nothing")
    g.keyboard.press("f")
    g.wait_for_timeout(600)
    check(g.evaluate(FULL) is None, "F did not leave")
    g.fill("#link", "")
    g.focus("#link")
    g.keyboard.press("f")
    g.wait_for_timeout(400)
    check(g.evaluate(FULL) is None and g.input_value("#link") == "f", "typing was hijacked")


def test_19_cache_button_name(ext):
    g = ext.queue_page()
    check(text(g, "#open-data") == "Cache", f"button says {text(g, '#open-data')}")
    g.click("#open-data")
    check(text(g, "#data-title") == "Cache", "panel heading not renamed")
    g.click("#data-dialog >> text=Close")
    g.click("#open-help")
    body = text(g, "#help-dialog")
    check("Storage" not in body and "Cache button" in body, "help still says Storage")
    check("Storage…" not in (ROOT / "README.md").read_text(encoding="utf-8"), "README still says Storage")


def test_20_queue_buttons_beside_playlist(ext):
    ext.put("ab")
    g = ext.queue_page()
    check(text(g, "#export") == "Export Queue" and text(g, "#import") == "Import Queue", "labels not renamed")
    check(g.locator("aside #export").count() == 1 and g.locator("#settings #export").count() == 0, "not moved")
    top = lambda i: g.locator(i).bounding_box()
    for width, height in ((1280, 720), (700, 500), (500, 600)):
        g.set_viewport_size({"width": width, "height": height})
        g.wait_for_timeout(200)
        gap = top("#export")["y"] - (top("#new-playlist")["y"] + top("#new-playlist")["height"])
        check(0 <= gap < 16, f"{width}x{height}: {gap:.0f}px from New and Delete")
    with g.expect_download():
        g.click("#export")
    with g.expect_file_chooser():
        g.click("#import")
    g.click("#open-help")
    check("Export Queue" in text(g, "#help-dialog") and "Export backup" not in text(g, "#help-dialog"), "help not updated")


def test_21_undo_under_delete(ext):
    ext.put("abc")
    g = ext.queue_page()
    box = lambda i: g.locator(i).bounding_box()
    for width, height in ((1280, 720), (700, 500), (500, 600)):
        g.set_viewport_size({"width": width, "height": height})
        g.wait_for_timeout(200)
        undo, delete, imp = box("#undo"), box("#delete-playlist"), box("#import")
        where = f"{width}x{height}: "
        check(abs(undo["x"] - delete["x"]) < 1 and abs(undo["width"] - delete["width"]) < 1, where + "not under Delete")
        check(abs(undo["y"] - imp["y"]) < 1 and undo["x"] > imp["x"] + imp["width"], where + "not right of Import Queue")
    check(text(g, "#undo") == "Undo Delete", "label")
    g.set_viewport_size({"width": 1280, "height": 720})
    g.wait_for_timeout(200)
    check(box("#export")["height"] < 35, "label wraps")
