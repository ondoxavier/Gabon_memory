package expo.modules.ayemexpress.wake

/**
 * Détection en continu : chaque extrait parlé est comparé au modèle, dès qu'il a la
 * durée d'un « Ok Ayem » (la personne peut enchaîner sa demande sans pause).
 */
class WakeWordDetector(private val model: WakeWordModel, private val mfcc: Mfcc = Mfcc()) {
  private val segmenter = Segmenter()
  private var decided = false
  var lastScore: Float = Float.MAX_VALUE
    private set

  fun push(frame: FloatArray): Boolean {
    return when (segmenter.push(frame)) {
      Segmenter.Event.STARTED -> {
        decided = false
        false
      }
      Segmenter.Event.ONGOING -> {
        if (!decided && segmenter.frames >= model.decisionFrames()) {
          decided = true
          check(segmenter.currentAudio(model.decisionFrames()))
        } else {
          false
        }
      }
      Segmenter.Event.ENDED -> {
        if (decided) {
          false
        } else {
          decided = true
          check(segmenter.lastSegment())
        }
      }
      Segmenter.Event.NONE -> false
    }
  }

  private fun check(audio: FloatArray): Boolean {
    // Un « Ok Ayem » dure plus de 0,3 s.
    if (audio.size < 4800) return false
    lastScore = model.score(audio, mfcc)
    return model.ready && lastScore <= model.threshold
  }

  companion object {
    /** Prononciation d'enrôlement : un seul extrait net, entre 0,35 et 2 s. */
    fun enrollmentSegment(audio: FloatArray, frameSamples: Int = 160): Pair<FloatArray?, String?> {
      val segmenter = Segmenter(endFrames = 30)
      var segment: FloatArray? = null
      var i = 0
      while (i + frameSamples <= audio.size && segment == null) {
        if (segmenter.push(audio.copyOfRange(i, i + frameSamples)) == Segmenter.Event.ENDED) segment = segmenter.lastSegment()
        i += frameSamples
      }
      if (segment == null && segmenter.frames > 0) segment = segmenter.currentAudio()
      val found = segment ?: return null to "silence"
      val seconds = found.size / 16000f
      return when {
        seconds < 0.35f -> null to "trop_court"
        seconds > 2.0f -> null to "trop_long"
        else -> found to null
      }
    }
  }
}
