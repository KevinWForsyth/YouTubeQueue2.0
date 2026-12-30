// Parent of the player in the mini window: scripts run here, not in the window itself
// Takes frame (iframe), text (string) and origin (string), posts to the player
function postToPlayer(frame, text, origin) {
    frame.contentWindow?.postMessage(text, origin);
}
