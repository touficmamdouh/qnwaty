package app.qanaaty.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VideoQualitySelectionTest {
    @Test
    fun explicitQualitySelectsEverySupportedTrackAtTheHighestAvailableResolutionUnderTheTarget() {
        val choice = VideoQualitySelection.choose(
            quality = 720,
            candidates = listOf(
                VideoTrackCandidate(groupIndex = 0, trackIndex = 0, height = 360, supported = true),
                VideoTrackCandidate(groupIndex = 0, trackIndex = 1, height = 480, supported = true),
                VideoTrackCandidate(groupIndex = 0, trackIndex = 2, height = 720, supported = true),
                VideoTrackCandidate(groupIndex = 0, trackIndex = 3, height = 1080, supported = true),
            ),
        )

        assertEquals(VideoTrackChoice(groupIndex = 0, trackIndices = listOf(2), height = 720), choice)
    }

    @Test
    fun unavailableExactQualityFallsBackToBestSupportedResolutionBelowTheTarget() {
        val choice = VideoQualitySelection.choose(
            quality = 480,
            candidates = listOf(
                VideoTrackCandidate(groupIndex = 0, trackIndex = 0, height = 360, supported = true),
                VideoTrackCandidate(groupIndex = 0, trackIndex = 1, height = 720, supported = true),
            ),
        )

        assertEquals(VideoTrackChoice(groupIndex = 0, trackIndices = listOf(0), height = 360), choice)
    }

    @Test
    fun autoAndUnsupportedOnlyTracksLeaveAdaptiveSelectionUnrestricted() {
        assertNull(VideoQualitySelection.choose(
            quality = 0,
            candidates = listOf(VideoTrackCandidate(0, 0, 360, supported = true)),
        ))
        assertNull(VideoQualitySelection.choose(
            quality = 720,
            candidates = listOf(VideoTrackCandidate(0, 0, 720, supported = false)),
        ))
    }

    @Test
    fun sameHeightRepresentationsRemainTogetherForAdaptiveBitrateAtFixedResolution() {
        val choice = VideoQualitySelection.choose(
            quality = 720,
            candidates = listOf(
                VideoTrackCandidate(groupIndex = 1, trackIndex = 0, height = 720, supported = true),
                VideoTrackCandidate(groupIndex = 1, trackIndex = 1, height = 720, supported = true),
                VideoTrackCandidate(groupIndex = 1, trackIndex = 2, height = 1080, supported = true),
            ),
        )

        assertEquals(VideoTrackChoice(groupIndex = 1, trackIndices = listOf(0, 1), height = 720), choice)
    }
}
