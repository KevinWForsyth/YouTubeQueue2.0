# Picture in picture window
# Sizes are only checked with YTQ_HEADED=1 on a real or virtual screen
import os

from harness import check, vid

SIZES = {"small": (384, 216), "medium": (512, 288), "large": (640, 360)}


# Takes ext, returns (queue page, mini window page) with video a playing
def open_mini(ext, ids="abc"):
    ext.put(ids)
    g = ext.queue_page()
    ext.play(g, "a")
    with ext.context.expect_page() as opened:
        g.click("#pip")
    mini = opened.value
    g.wait_for_timeout(1500)
    return g, mini


# Takes queue page, returns the frame inside the mini window
def player(g):
    return g.evaluate("() => ytFrame.ownerDocument !== document && ytFrame.src")


# Takes page and info (object), reports from the mini player
def say(ext, g, mini, info):
    [f for f in mini.frames if "/embed/" in f.url][0].evaluate("i => say({event: 'infoDelivery', info: i})", info)
    g.wait_for_timeout(300)


def test_pip_01_opens_with_player_and_hud(ext):
    g, mini = open_mini(ext)
    check(vid("a") in player(g), "video did not move to the window")
    names = mini.eval_on_selector_all("#hud button", "b => b.map(x => x.getAttribute('aria-label'))")
    check(names == ["Previous", "Play or pause", "Next", "Small", "Medium", "Large", "Back to queue"], str(names))
    check(vid("a") not in g.eval_on_selector(".screen iframe", "f => f.src"), "queue page still plays it too")
    check(g.is_visible("#mini-note") and g.is_disabled("#fullscreen"), "queue page doesn't say where it went")


def test_pip_02_keeps_place_and_commands(ext):
    ext.put("abc")
    g = ext.queue_page()
    ext.play(g, "a")
    ext.say(g, {"currentTime": 42, "duration": 100})
    with ext.context.expect_page() as opened:
        g.click("#pip")
    mini = opened.value
    g.wait_for_timeout(1500)
    check("start=42" in player(g) and "autoplay=1" in player(g), player(g))
    say(ext, g, mini, {"playerState": 1})
    frame = [f for f in mini.frames if "/embed/" in f.url][0]
    frame.evaluate("window.from = []; addEventListener('message', e => from.push(e.source === parent))")
    mini.click("[aria-label='Play or pause']")
    g.wait_for_timeout(300)
    check("pauseVideo" in str(frame.evaluate("got")), "pause not sent")
    check(all(frame.evaluate("from")), "commands don't come from the player's own window")


def test_pip_03_next_previous_and_ending(ext):
    g, mini = open_mini(ext)
    say(ext, g, mini, {"playerState": 1})
    mini.click("[aria-label='Next']")
    g.wait_for_timeout(1000)
    check(g.evaluate("loadedId") == vid("b"), "Next did nothing")
    say(ext, g, mini, {"playerState": 1, "videoData": {"video_id": vid("b")}})
    say(ext, g, mini, {"playerState": 0})
    g.wait_for_timeout(1200)
    check(g.evaluate("loadedId") == vid("c"), "ending did not advance")
    say(ext, g, mini, {"playerState": 1, "videoData": {"video_id": vid("c")}})
    mini.click("[aria-label='Previous']")
    g.wait_for_timeout(1000)
    # b was watched to the end and removed, so a is the one before
    check(g.evaluate("loadedId") == vid("a"), "Previous did nothing")


def test_pip_04_three_sizes_remembered(ext):
    g, mini = open_mini(ext)
    for name, (width, height) in SIZES.items():
        mini.click(f"[aria-label='{name.title()}']")
        g.wait_for_timeout(500)
        got = g.evaluate("() => [documentPictureInPicture.window.innerWidth, documentPictureInPicture.window.innerHeight]")
        video = mini.eval_on_selector("iframe", "f => [f.clientWidth, f.clientHeight]")
        # A headless browser ignores window sizes
        if os.environ.get("YTQ_HEADED"):
            check(got[0] == width and video == [width, height], f"{name}: window {got}, video {video}")
        check(min(width, height) >= 200, "player under 200px")
        check(ext.stored()["settings"]["mini_size"] == name, "size not saved")
        check(mini.get_attribute(f"[aria-label='{name.title()}']", "aria-pressed") == "true", "size not marked")


def test_pip_05_back_to_queue(ext):
    g, mini = open_mini(ext)
    say(ext, g, mini, {"playerState": 1, "currentTime": 30, "duration": 100})
    mini.click("[aria-label='Back to queue']")
    g.wait_for_timeout(1500)
    src = g.eval_on_selector("#yt-player", "f => f.src")
    check(vid("a") in src and "start=30" in src, src)
    check(g.is_hidden("#mini-note") and g.is_enabled("#fullscreen"), "queue page not restored")
    ext.say(g, {"playerState": 1})
    ext.end(g)
    check(g.evaluate("loadedId") == vid("b"), "queue page player stopped advancing")


def test_pip_06_needs_a_video(ext):
    ext.put("a")
    g = ext.queue_page()
    g.click("#pip")
    g.wait_for_timeout(500)
    check(g.text_content("#message") == "Press Play first" and len(ext.context.pages) <= 2, "opened empty")
