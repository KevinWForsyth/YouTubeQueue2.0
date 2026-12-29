from harness import check, vid


def test_add_button_and_tab(ext):
    y = ext.youtube()
    y.evaluate("document.querySelector('.pb-add').click()")
    y.wait_for_timeout(700)
    check(ext.stored() is None or ext.titles() == [], "scripted click was accepted")
    y.click(".pb-add")
    y.wait_for_timeout(1500)
    check(ext.titles() == ["Vd"], "real click did not add")


def test_paste_box(ext):
    ext.put("a")
    g = ext.queue_page()
    for link, count in (("https://example.com/watch?v=bbbbbbbbbbb", 1), ("https://youtu.be/ccccccccccc", 2)):
        g.fill("#link", link)
        g.click("#add-form button")
        g.wait_for_timeout(600)
        check(len(ext.titles()) == count, f"{link} gave {ext.titles()}")
    check(ext.titles()[1] == "T", "title was not looked up")


def test_header_rule(ext):
    ident = ext.js("chrome.runtime.id")
    match = lambda origin: ext.js(
        "i => chrome.declarativeNetRequest.testMatchOutcome({url: 'https://www.youtube.com/embed/aaaaaaaaaaa',"
        " type: 'sub_frame', initiator: i}).then(r => r.matchedRules.length)", origin)
    check(match(f"chrome-extension://{ident}") == 1, "rule misses the add-on")
    check(match("https://evil.test") == 0, "rule applies to other sites")


def test_messages_from_others_ignored(ext):
    ext.put("abc")
    g = ext.queue_page()
    ext.play(g, "a")
    g.evaluate("window.postMessage(JSON.stringify({event: 'infoDelivery', info: {playerState: 0}}), '*')")
    g.evaluate("new Promise(r => {const f = document.createElement('iframe'); f.src = 'https://evil.test/';"
               " f.onload = r; document.body.append(f)})")
    [f for f in g.frames if "evil.test" in f.url][0].evaluate(
        "say({event: 'infoDelivery', info: {playerState: 0}})")
    g.wait_for_timeout(800)
    check(ext.titles() == ["a", "b", "c"], "a stranger's message advanced the queue")
