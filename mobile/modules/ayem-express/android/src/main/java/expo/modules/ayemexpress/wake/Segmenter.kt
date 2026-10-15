package expo.modules.ayemexpress.wake

import kotlin.math.max
import kotlin.math.sqrt

/**
 * Découpe du flux du micro en extraits parlés, par l'énergie (trames de 10 ms).
 * Le seuil suit le bruit ambiant ; un extrait commence après 30 ms au-dessus du
 * seuil (avec 100 ms d'avance) et finit après 250 ms de calme, ou à 3 s.
 */
class Segmenter(
  private val frameSamples: Int = 160,
  private val minRms: Float = 0.006f,
  private val startFrames: Int = 3,
  private val endFrames: Int = 25,
  private val preRollFrames: Int = 10,
  private val maxFrames: Int = 300,
) {
  enum class Event { NONE, STARTED, ONGOING, ENDED }

  private var floor = 0f
  private var calm = 0
  private var loud = 0
  private var quiet = 0
  private var active = false
  private val preRoll = ArrayDeque<FloatArray>()
  private val current = ArrayList<FloatArray>()
  private var last: FloatArray = FloatArray(0)

  val frames: Int get() = current.size

  fun threshold(): Float = max(minRms, floor * 3f)

  fun push(frame: FloatArray): Event {
    var sum = 0f
    for (s in frame) sum += s * s
    val rms = sqrt(sum / max(1, frame.size))
    val loudFrame = rms > threshold()

    if (!active) {
      preRoll.addLast(frame)
      while (preRoll.size > preRollFrames) preRoll.removeFirst()
      if (loudFrame) {
        loud += 1
        if (loud >= startFrames) {
          active = true
          quiet = 0
          current.clear()
          current.addAll(preRoll)
          preRoll.clear()
          return Event.STARTED
        }
      } else {
        loud = 0
        floor = if (calm == 0) rms else floor * 0.95f + rms * 0.05f
        calm += 1
      }
      return Event.NONE
    }

    current.add(frame)
    quiet = if (rms < threshold() * 0.8f) quiet + 1 else 0
    if (quiet >= endFrames || current.size >= maxFrames) {
      val keep = if (quiet >= endFrames) current.size - quiet + 5 else current.size
      last = join(current, keep.coerceIn(1, current.size))
      active = false
      loud = 0
      quiet = 0
      current.clear()
      return Event.ENDED
    }
    return Event.ONGOING
  }

  /** Extrait en cours, depuis son début (avance comprise). */
  fun currentAudio(maxFrames: Int = Int.MAX_VALUE): FloatArray = join(current, minOf(current.size, maxFrames))

  /** Dernier extrait terminé (sans la queue de silence). */
  fun lastSegment(): FloatArray = last

  private fun join(list: List<FloatArray>, count: Int): FloatArray {
    val total = (0 until count).sumOf { list[it].size }
    val out = FloatArray(total)
    var offset = 0
    for (i in 0 until count) {
      val f = list[i]
      System.arraycopy(f, 0, out, offset, f.size)
      offset += f.size
    }
    return out
  }
}
