// Holds the queue player at its best quality
(() => {
    const framedByExtension = /^(chrome-)?extension:/.test(location.ancestorOrigins[0] || "");
    if (!framedByExtension || new URLSearchParams(location.search).get("ytq_quality") !== "max") return;

    let applied = "";
    let video = "";
    let tries = 0;
    // Levels show up late, so keep looking. Sets once, so manual picks stick
    setInterval(() => {
        const player = document.getElementById("movie_player");
        // Tells the queue page once if YouTube's controls are gone
        if (++tries === 15 && !(player?.getAvailableQualityLevels && player.setPlaybackQualityRange)) {
            parent.postMessage(JSON.stringify({ ytq: "no-quality" }), location.ancestorOrigins[0]);
        }
        // Same player, new video: set it again
        const url = player?.getVideoUrl?.();
        const id = url ? new URL(url).searchParams.get("v") : "";
        if (id && id !== video) {
            video = id;
            applied = "";
        }
        const best = player?.getAvailableQualityLevels?.().find(level => level !== "auto");
        if (!best || best === applied || !player.setPlaybackQualityRange) return;
        player.setPlaybackQualityRange(best, best);
        applied = best;
    }, 1000);
})();
