# Loads the add-on in Chromium against a stand-in YouTube
# Needs Python Playwright with Chromium
import json
import os
import shutil
import tempfile
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]

PLAYER = """<div id=movie_player></div><script>
window.got=[];window.calls=[];window.video=location.pathname.split('/')[2];
addEventListener('message',e=>{got.push(e.data);const m=JSON.parse(e.data);
if(m.func==='loadVideoById'&&!window.deaf){video=m.args[0];say({event:'infoDelivery',info:{playerState:-1,videoData:{video_id:video}}})}});
const p=document.getElementById('movie_player');
if(!location.search.includes('bare')){p.getAvailableQualityLevels=()=>['hd1080','auto'];p.setPlaybackQualityRange=a=>calls.push(a)}
p.getVideoUrl=()=>'https://www.youtube.com/watch?v='+video;
const b=document.createElement('button');b.id='yt-full';b.textContent='full';b.onclick=()=>p.requestFullscreen();document.body.append(b);
window.say=o=>parent.postMessage(JSON.stringify(o),'*');</script>"""
HOME = "<title>Home - YouTube</title>" + "".join(
    f'<a href="/watch?v={c * 11}" style="display:block;width:300px;height:170px">'
    f'<img width=300 height=170 alt="V{c}"></a>' for c in "defg")
WATCH = ("<title>First Song - YouTube</title><h1><yt-formatted-string>First Song</yt-formatted-string></h1>"
         "<div id=movie_player style='position:relative;width:600px;height:300px'></div>")


def check(ok, what):
    if not ok:
        raise AssertionError(what)


def vid(c):
    return c * 11


class Ext:
    def __init__(self, context):
        self.context = context
        self.errors = []
        self.dialogs = []
        self.answers = []
        workers = context.service_workers
        self.worker = workers[0] if workers else context.wait_for_event("serviceworker", timeout=10000)
        self.url = self.worker.evaluate("chrome.runtime.getURL('queue/queue.html')")

    def js(self, code, arg=None):
        return self.worker.evaluate(code, arg)

    def put(self, ids, current=None, **settings):
        state = {"version": 1, "active": "My queue", "settings": settings, "playlists": {"My queue": {
            "videos": [{"video_id": vid(i), "title": i} for i in ids],
            "current_id": current and vid(current), "current_index": ids.index(current) if current else 0}}}
        self.js("s => chrome.storage.local.clear().then(() => chrome.storage.local.set({ytq: s}))", state)

    def stored(self, key="ytq"):
        return self.js("k => chrome.storage.local.get(k).then(g => g[k])", key)

    def titles(self, name="My queue"):
        return [v["title"] for v in self.stored()["playlists"][name]["videos"]]

    def answer(self, dialog):
        self.dialogs.append(dialog.message)
        reply = self.answers.pop(0) if self.answers else True
        if reply is False:
            dialog.dismiss()
        elif reply is True:
            dialog.accept()
        else:
            dialog.accept(reply)

    def watch(self, page):
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.on("dialog", self.answer)
        return page

    def queue_page(self):
        page = self.watch(self.context.new_page())
        page.goto(self.url)
        page.wait_for_timeout(700)
        return page

    def youtube(self, path="/"):
        page = self.watch(self.context.new_page())
        page.goto("https://www.youtube.com" + path)
        page.wait_for_selector(".pb-add")
        return page

    # Player helpers
    def frame(self, page):
        return [f for f in page.frames if "/embed/" in f.url][0]

    def say(self, page, info):
        self.frame(page).evaluate("i => say({event: 'infoDelivery', info: i})", info)
        page.wait_for_timeout(200)

    def play(self, page, c):
        page.evaluate("id => playVideo(id)", vid(c))
        page.wait_for_timeout(1500)
        self.say(page, {"playerState": 1})

    def end(self, page):
        self.say(page, {"playerState": 0})
        page.wait_for_timeout(1300)


def route(request_route):
    url = request_route.request.url
    if "oembed" in url:
        request_route.fulfill(body='{"title":"T"}', content_type="application/json",
                              headers={"Access-Control-Allow-Origin": "*"})
    else:
        body = PLAYER if "/embed/" in url else WATCH if "/watch" in url else HOME
        request_route.fulfill(body=body, content_type="text/html")


@contextmanager
def extension():
    with tempfile.TemporaryDirectory() as folder, tempfile.TemporaryDirectory() as profile:
        # Test copy gets one extra permission so the header rule can be queried
        copy = Path(folder, "ext")
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns("tests", "_metadata"))
        manifest = json.loads(Path(copy, "manifest.json").read_text())
        manifest["permissions"].append("declarativeNetRequestFeedback")
        Path(copy, "manifest.json").write_text(json.dumps(manifest))
        with sync_playwright() as p:
            context = p.chromium.launch_persistent_context(
                profile, channel="chromium", headless=not os.environ.get("YTQ_HEADED"), accept_downloads=True,
                # A real screen lets the mini window take real sizes
                no_viewport=bool(os.environ.get("YTQ_HEADED")),
                args=[f"--disable-extensions-except={copy}", f"--load-extension={copy}"])
            context.route("https://www.youtube.com/**", route)
            context.route("https://i.ytimg.com/**", lambda r: r.fulfill(
                body='<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="gray"/></svg>',
                content_type="image/svg+xml"))
            context.route("https://evil.test/**", lambda r: r.fulfill(
                body="<script>window.say=o=>parent.postMessage(JSON.stringify(o),'*')</script>", content_type="text/html"))
            try:
                yield Ext(context)
            finally:
                context.close()
