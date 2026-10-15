package expo.modules.ayemexpress.wake

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import kotlin.math.max

/**
 * Modèle personnel « Ok Ayem » : trois prononciations (ou plus) de la personne, en
 * coefficients cepstraux, gardées sur le téléphone seulement. Le seuil est calibré
 * sur l'écart entre ses propres prononciations.
 */
class WakeWordModel(val templates: MutableList<Array<FloatArray>> = mutableListOf(), var threshold: Float = 0f) {
  val ready: Boolean get() = templates.size >= REQUIRED

  /** Trames (10 ms) après lesquelles décider, même si la phrase continue. */
  fun decisionFrames(): Int {
    val longest = templates.maxOfOrNull { it.size } ?: return 0
    return (longest * 1.4f).toInt() + 4
  }

  /**
   * Écart entre le début de l'extrait et la prononciation la plus proche. Le début est
   * essayé à plusieurs longueurs autour de celle du modèle, chacune normalisée seule,
   * comme les prononciations enregistrées : « Ok Ayem » enchaîné d'une demande reste
   * comparable à « Ok Ayem » dit seul.
   */
  fun score(audio: FloatArray, mfcc: Mfcc = Mfcc()): Float {
    var best = Float.MAX_VALUE
    var tried = false
    for (template in templates) {
      for (factor in LENGTHS) {
        val frames = (template.size * factor).toInt()
        val samples = (frames - 1) * mfcc.hop + mfcc.frameLength
        if (frames < 2 || samples > audio.size) continue
        tried = true
        best = minOf(best, Dtw.distance(template, mfcc.features(audio.copyOfRange(0, samples))))
      }
    }
    if (!tried || audio.size <= longestSamples(mfcc)) {
      val whole = mfcc.features(audio)
      for (template in templates) best = minOf(best, Dtw.distance(template, whole))
    }
    return best
  }

  fun matches(audio: FloatArray, mfcc: Mfcc = Mfcc()): Boolean = ready && audio.isNotEmpty() && score(audio, mfcc) <= threshold

  private fun longestSamples(mfcc: Mfcc): Int {
    val frames = ((templates.maxOfOrNull { it.size } ?: 0) * LENGTHS.last()).toInt()
    return (frames - 1) * mfcc.hop + mfcc.frameLength
  }

  fun add(features: Array<FloatArray>) {
    templates.add(features)
    while (templates.size > MAX_TEMPLATES) templates.removeAt(0)
    calibrate()
  }

  /** Seuil : un peu au-delà de l'écart le plus grand entre deux prononciations de la personne. */
  fun calibrate() {
    if (templates.size < 2) {
      threshold = 0f
      return
    }
    var widest = 0f
    for (i in templates.indices) for (j in i + 1 until templates.size) {
      widest = max(widest, Dtw.distance(templates[i], templates[j]))
    }
    threshold = (widest * MARGIN).coerceIn(MIN_THRESHOLD, MAX_THRESHOLD)
  }

  fun save(file: File) {
    file.parentFile?.mkdirs()
    DataOutputStream(file.outputStream().buffered()).use { out ->
      out.writeInt(VERSION)
      out.writeFloat(threshold)
      out.writeInt(templates.size)
      for (t in templates) {
        out.writeInt(t.size)
        out.writeInt(t.firstOrNull()?.size ?: 0)
        for (row in t) for (v in row) out.writeFloat(v)
      }
    }
  }

  companion object {
    const val REQUIRED = 3
    private val LENGTHS = floatArrayOf(0.75f, 0.85f, 0.95f, 1.05f, 1.15f, 1.25f, 1.35f)
    private const val MAX_TEMPLATES = 5
    private const val VERSION = 1
    const val MARGIN = 1.15f
    const val MIN_THRESHOLD = 0.9f
    const val MAX_THRESHOLD = 2.4f

    fun load(file: File): WakeWordModel? {
      if (!file.exists()) return null
      return runCatching {
        DataInputStream(file.inputStream().buffered()).use { input ->
          if (input.readInt() != VERSION) return null
          val threshold = input.readFloat()
          val count = input.readInt()
          val templates = MutableList(count) {
            val frames = input.readInt()
            val dims = input.readInt()
            Array(frames) { FloatArray(dims) { input.readFloat() } }
          }
          WakeWordModel(templates, threshold)
        }
      }.getOrNull()
    }
  }
}
