# YouTube Queue

An Edge add-on that queues YouTube videos and plays them in one tab.
No server and no tracking. Press **Help** on the queue page for how to use it.

## Install

1. Unzip the folder somewhere you will keep it.
2. Open `edge://extensions` and turn on Developer mode.
3. Press **Load unpacked** and pick the `YouTube_Queue_Addon` folder.

## Update

1. Copy the new files over the same folder. A different folder gives the add-on a new ID and an empty queue.
2. Press **Reload** on `edge://extensions`, then refresh open YouTube tabs.

## Troubleshooting

| Problem | What to do |
|---|---|
| Drops out of full screen | Use the **Full screen** button under the player, or the F key |
| Error 153 | Set `APP_REFERER` in `background.js` to `"https://example.com/"` |
| Error 101 or 150 | The owner doesn't allow embedding. The queue skips it |
| No red + | Refresh the YouTube tab |
| Shortcuts do nothing | Check `edge://extensions/shortcuts` and keep the queue tab open |
| Queue looks wrong | Open **Cache** and restore a safety copy, or use **Import Queue** with a saved file |

## Files

| Path | What it holds |
|---|---|
| `background.js` | Adding videos, right-click menu, shortcuts |
| `content/` | The red + and the quality setting |
| `queue/queue.js` | Queue page and player |
| `queue/controls.js` | Next, Previous, Resume, drag, move, search, timer |
| `queue/panels.js` | Help and Cache |
| `shared/` | Saved data and link reading |

## Tests

- Code tests: `node --test`
- Browser tests: `python3 tests/browser/run.py` (needs Python Playwright with Chromium)

The browser tests use a stand-in for YouTube, so check playback in real Edge after changes.
