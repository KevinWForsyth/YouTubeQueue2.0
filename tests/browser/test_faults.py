# One or more tests per fault from the 2.9 review
import time

from harness import check, vid


def current(g):
    return g.evaluate("currentQueue().current_id")


def test_fault1_two_tabs(ext):
    ext.put("abc")
    one, two = ext.queue_page(), ext.queue_page()
    ext.play(one, "a")
    ext.play(two, "b")
    ext.end(one)
    check(ext.titles() == ["b", "c"], f"wrong video removed: {ext.titles()}")


def test_fault1_delete_playing_then_reorder(ext):
    ext.put("abcd")
    g = ext.queue_page()
    ext.play(g, "b")
    g.evaluate("id => remove(id)", vid("b"))
    g.evaluate("id => move(id, -1)", vid("d"))
    ext.end(g)
    check(current(g) == vid("d"), f"skipped to {current(g)}")


def test_fault1_play_next_after_delete(ext):
    ext.put("abc", add_mode="next")
    g = ext.queue_page()
    ext.play(g, "b")
    g.evaluate("id => remove(id)", vid("b"))
    y = ext.youtube()
    y.click(".pb-add")
    y.wait_for_timeout(1200)
    g.bring_to_front()
    ext.end(g)
    check(current(g) == vid("d"), f"play-next video skipped, went to {current(g)}")


def test_fault2_other_video_in_player(ext):
    ext.put("abc")
    g = ext.queue_page()
    ext.play(g, "a")
    ext.say(g, {"videoData": {"video_id": vid("z")}, "currentTime": 49.8, "duration": 50})
    ext.end(g)
    check(ext.titles() == ["a", "b", "c"], f"queued video removed: {ext.titles()}")
    check("different video" in g.text_content("#message"), "no explanation shown")
    # Back on the queued video, it works as usual
    ext.say(g, {"videoData": {"video_id": vid("a")}, "currentTime": 1, "duration": 50})
    ext.say(g, {"playerState": 1})
    ext.end(g)
    check(ext.titles() == ["b", "c"], f"did not recover: {ext.titles()}")


SECOND = """() => { history.pushState({}, '', '/watch?v=bbbbbbbbbbb');
    document.querySelector('h1 yt-formatted-string').textContent = 'Second Song';
    document.title = '(3) Second Song - YouTube'; }"""


def test_fault3_title_after_navigation(ext):
    y = ext.youtube("/watch?v=" + vid("a"))
    y.evaluate(SECOND)
    y.wait_for_timeout(600)
    y.click("#movie_player .pb-add")
    y.wait_for_timeout(1500)
    check(ext.titles() == ["Second Song"], f"saved {ext.titles()}")


def test_fault3_title_from_tab_name(ext):
    y = ext.youtube("/watch?v=" + vid("a"))
    y.evaluate(SECOND)
    y.evaluate("document.querySelector('h1').remove()")
    y.click("#movie_player .pb-add")
    y.wait_for_timeout(1500)
    check(ext.titles() == ["Second Song"], f"saved {ext.titles()}")


def import_text(g, text):
    g.set_input_files("#import-file", files=[{"name": "x.json", "mimeType": "application/json", "buffer": text.encode()}])
    g.wait_for_timeout(700)


def test_fault4_empty_or_foreign_import(ext):
    ext.put("abc")
    g = ext.queue_page()
    for text in ('{"playlists":{}}', '{"playlists":{"x":5}}', '{"playlists":{"x":{"videos":[{"id":"1"}]}}}'):
        import_text(g, text)
        check(ext.titles() == ["a", "b", "c"], f"{text} wiped the queue")
        check("isn't a usable" in g.text_content("#message"), f"{text} not explained")


def test_fault4_confirm_shows_what_changes(ext):
    ext.put("abc")
    g = ext.queue_page()
    ext.answers.append(False)
    # A real backup with an empty queue is still allowed
    import_text(g, '{"playlists":{"My queue":{"videos":[]}}}')
    check("1 playlist, 3 videos" in ext.dialogs[-1] and "1 playlist, 0 videos" in ext.dialogs[-1],
          f"counts missing: {ext.dialogs[-1]}")
    check(ext.titles() == ["a", "b", "c"], "Cancel ignored")


# True if the control is on top at its own center, after scrolling to it
REACHABLE = """id => { const el = document.getElementById(id); el.scrollIntoView({block: 'nearest'});
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }"""


def test_fault5_every_window_size(ext):
    ext.put("abcdefgh")
    g = ext.queue_page()
    for width, height in ((1280, 720), (900, 500), (700, 500), (500, 600), (760, 400)):
        g.set_viewport_size({"width": width, "height": height})
        g.wait_for_timeout(200)
        hidden = [i for i in ("link", "export", "import", "play", "clear", "delete-playlist") if not g.evaluate(REACHABLE, i)]
        check(not hidden, f"{width}x{height} hides {hidden}")
        overlap = g.evaluate("document.querySelector('main').scrollHeight - document.querySelector('main').clientHeight > 1"
                             " && getComputedStyle(document.querySelector('main')).overflowY === 'visible'")
        check(not overlap, f"{width}x{height}: settings spill over the queue")


def fill(ext, count):
    ext.js("""n => chrome.storage.local.set({ytq: {version: 1, active: 'My queue', settings: {}, playlists: {'My queue': {
        videos: Array.from({length: n}, (_, i) => ({video_id: String(i).padStart(11, 'a'), title: 'Video title ' + i})),
        current_id: null, current_index: 0}}}})""", count)


# Benchmark: one Up/Down, including layout. Limits leave room for a slower computer
def test_fault6_long_queue_speed(ext):
    for count, limit in ((100, 100), (1000, 150), (5000, 450)):
        fill(ext, count)
        g = ext.queue_page()
        g.wait_for_timeout(1000)
        times = sorted(g.evaluate("""async () => {
            const times = [];
            for (let i = 0; i < 5; i++) {
                const start = performance.now();
                await move(currentQueue().videos[0].video_id, 1);
                document.body.offsetHeight;
                times.push(performance.now() - start);
                await new Promise(r => setTimeout(r, 700));
            }
            return times; }"""))
        print(f"  {count} videos: median {times[2]:.0f} ms", flush=True)
        check(times[2] < limit, f"{count} videos took {times[2]:.0f} ms, limit {limit}")
        g.close()


def test_fault6_rows_stay_correct(ext):
    ext.put("abcd")
    g = ext.queue_page()
    shown = lambda: g.evaluate("[...document.querySelectorAll('#queue li .title')].map(e => e.textContent)")
    g.click("#queue li:nth-child(1) >> text=Down")
    g.wait_for_timeout(400)
    g.click("#queue li:nth-child(3) >> text=Delete")
    g.wait_for_timeout(400)
    check(shown() == ["1. b", "2. a", "3. d"], f"rows show {shown()}")
    g.click("#queue li:nth-child(3) >> text=Up")
    g.wait_for_timeout(400)
    check(shown() == ["1. b", "2. d", "3. a"] and ext.titles() == ["b", "d", "a"], f"rows show {shown()}")


def test_fault6_duplicate_entries_removed(ext):
    ext.put("aba")
    g = ext.queue_page()
    check(ext.titles() == ["a", "b"] and g.locator("#queue li").count() == 2, f"duplicates kept: {ext.titles()}")


def test_fault7_no_dead_button_on_miniplayer(ext):
    y = ext.youtube("/watch?v=" + vid("a"))
    # Leaving the watch page changes the address and the page content
    y.evaluate("() => { history.pushState({}, '', '/'); document.body.append(document.createElement('div')); }")
    y.wait_for_timeout(700)
    check(y.locator("#movie_player > .pb-add").count() == 0, "button stayed on the miniplayer")
    y.evaluate("() => { history.pushState({}, '', '/watch?v=ccccccccccc'); document.body.append(document.createElement('div')); }")
    y.wait_for_timeout(700)
    check(y.locator("#movie_player > .pb-add").count() == 1, "button did not come back")


def test_fault8_newer_data_locks_controls(ext):
    ext.js("() => chrome.storage.local.set({ytq: {version: 2}})")
    g = ext.queue_page()
    check("newer version" in g.text_content("#message"), "no explanation")
    enabled = g.evaluate("[...document.querySelectorAll('button, input, select')].filter(e => !e.matches(':disabled, .always')).length")
    check(enabled == 0, f"{enabled} controls still active")
    check(ext.stored() == {"version": 2}, "newer data was changed")


def test_fault8_newer_data_arrives_while_open(ext):
    ext.put("ab")
    g = ext.queue_page()
    ext.js("() => chrome.storage.local.set({ytq: {version: 2}})")
    g.wait_for_timeout(600)
    check(g.locator("#play").is_disabled() and g.locator("#queue button").first.is_disabled(), "controls still active")


FOCUSED = """() => { const e = document.activeElement; const row = e.closest('#queue li');
    return row ? [e.textContent, row.querySelector('.title')?.textContent] : [e.tagName]; }"""


def test_fault9_titles_work_from_keyboard(ext):
    ext.put("ab")
    g = ext.queue_page()
    check(g.locator("#queue button.title").count() == 2, "titles are not buttons")
    g.focus("#queue li:nth-child(2) .title")
    g.keyboard.press("Enter")
    g.wait_for_timeout(1000)
    check(current(g) == vid("b"), "Enter did not play the video")
    check(g.evaluate(FOCUSED) == ["2. b", "2. b"], f"focus went to {g.evaluate(FOCUSED)}")


def test_fault9_focus_stays_after_moving_and_deleting(ext):
    ext.put("abc")
    g = ext.queue_page()

    def press(row, label):
        g.focus(f"#queue li:nth-child({row}) >> text={label}")
        g.keyboard.press("Enter")
        g.wait_for_timeout(500)

    press(1, "Down")
    check(g.evaluate(FOCUSED) == ["Down", "2. a"], f"after Down: {g.evaluate(FOCUSED)}")
    press(3, "Up")
    check(g.evaluate(FOCUSED) == ["Up", "2. c"], f"after Up: {g.evaluate(FOCUSED)}")
    press(2, "Delete")
    check(g.evaluate(FOCUSED) == ["Delete", "2. a"], f"after Delete: {g.evaluate(FOCUSED)}")
    press(2, "Delete")
    check(g.evaluate(FOCUSED) == ["Delete", "1. b"], f"after deleting the last row: {g.evaluate(FOCUSED)}")
