package app.qanaaty.media

internal data class VideoTrackCandidate(
    val groupIndex: Int,
    val trackIndex: Int,
    val height: Int,
    val supported: Boolean,
)

internal data class VideoTrackChoice(
    val groupIndex: Int,
    val trackIndices: List<Int>,
    val height: Int,
)

internal object VideoQualitySelection {
    private val qualities = setOf(0, 360, 480, 720, 1080)

    fun choose(quality: Int, candidates: List<VideoTrackCandidate>): VideoTrackChoice? {
        require(quality in qualities) { "Invalid playback quality." }
        if (quality == 0) return null

        val best = candidates
            .filter { it.supported && it.height in 1..quality }
            .maxWithOrNull(compareBy<VideoTrackCandidate> { it.height }.thenBy { -it.groupIndex })
            ?: return null
        val sameResolution = candidates
            .asSequence()
            .filter { it.supported && it.groupIndex == best.groupIndex && it.height == best.height }
            .map { it.trackIndex }
            .sorted()
            .toList()
        return VideoTrackChoice(best.groupIndex, sameResolution, best.height)
    }
}
