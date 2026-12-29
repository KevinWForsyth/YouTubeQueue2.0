from harness import check, vid


def current(g):
    return g.evaluate("currentQueue().current_id")


def test_pause_then_end(ext):
    ext.put("abc")
    g = ext.queue_page()
    ext.play(g, "a")
    check(ext.frame(g).evaluate("calls") == ["hd1080"], "top quality not set")
    ext.say(g, {"currentTime": 30, "duration": 600})
    ext.say(g, {"playerState": 2})
    g.wait_for_timeout(5000)
    check(ext.titles() == ["a", "b", "c"], "pause skipped the video")
    ext.end(g)
    check(ext.titles() == ["b", "c"] and current(g) == vid("b"), "did not advance")


def test_deleted_playing_video_still_advances(ext):
    ext.put("abc")
    g = ext.queue_page()
    ext.play(g, "b")
    g.evaluate("id => remove(id)", vid("b"))
    ext.end(g)
    check(current(g) == vid("c"), f"went to {current(g)}")


def test_last_video_ends_plays_unplayed_above(ext):
    ext.put("ab", quality="auto")
    g = ext.queue_page()
    ext.play(g, "b")
    check(ext.frame(g).evaluate("calls") == [], "auto quality changed the player")
    ext.end(g)
    check(current(g) == vid("a"), "video above was not played")


def test_loop_and_remove_single(ext):
    ext.put("a", end_mode="loop")
    g = ext.queue_page()
    ext.play(g, "a")
    ext.end(g)
    check(ext.titles() == [], "video stayed")
