# YouTube Queue

An Edge add-on that queues YouTube videos and plays them in one tab.
No server and no tracking. Press **Help** on the queue page for how to use it.

Version 4.4. This add-on is not in the Edge Add-ons store, so you load it from a folder.

## Requirements

- Microsoft Edge 121 or newer
- The `YouTube_Queue_Addon.zip` file

## Install

1. Unzip the file into a folder you will keep, such as `Documents`. Edge runs the add-on from this folder, so don't move or delete it.
2. In Edge, open `edge://extensions` (or **Settings and more** > **Extensions** > **Manage extensions**).
3. Turn on **Developer mode**.
4. Press **Load unpacked**.
5. Pick the `YouTube_Queue_Addon` folder, the one that holds `manifest.json`, then press **Select Folder**.
6. Refresh any YouTube tabs that were already open.

## First use

1. Press the **Extensions** button beside the address bar, then **YouTube Queue**. The queue page opens.
2. Add a video with the red **+** on YouTube, by right-clicking a video link, or by pasting a link on the queue page.
3. Press **Play**.

## Picture in picture

1. Start a video, then press **Picture in picture** under the player.
2. Drag the window by its title bar to place it.
3. Under the video: previous, play or pause, next, **S** **M** **L** for size, and **X** to bring the video back.

The video pauses briefly and reloads at the same spot when it moves. Keep the queue tab open, because closing it closes the window.

## Update

1. On the queue page, press **Export Queue** to save your playlists and settings.
2. Copy the new files over the same folder. A different folder gives the add-on a new ID and an empty queue.
3. Press **Reload** on the add-on's card in `edge://extensions`.
4. Refresh open YouTube tabs.

## Move to another computer

1. Press **Export Queue** and copy the saved file and the zip to the other computer.
2. Install as above, then press **Import Queue** and pick the saved file.

## Uninstall

1. Press **Export Queue** first if you want to keep your playlists. Removing the add-on deletes its saved data.
2. Press **Remove** on the add-on's card in `edge://extensions`.
3. Delete the folder.

## Troubleshooting

| Problem | What to do |
|---|---|
| Drops out of full screen | Use the **Full screen** button under the player, or the F key |
| Error 153 | YouTube got no app ID it accepts. Press **Reload** on `edge://extensions`, then reload the queue page |
| Error 101 or 150 | The owner doesn't allow embedding. The queue skips it |
| No red + | Refresh the YouTube tab |
| **Load unpacked** fails | Pick the folder that holds `manifest.json`. If the card shows **Errors**, open it to see why |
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
| `queue/mini*` | Picture in picture window |
| `shared/` | Saved data and link reading |

## Tests

- Code tests: `node --test`
- Browser tests: `python3 tests/browser/run.py` (needs Python Playwright with Chromium). Set `YTQ_HEADED=1` on a screen to also check window sizes

The browser tests use a stand-in for YouTube, so check playback in real Edge after changes.
