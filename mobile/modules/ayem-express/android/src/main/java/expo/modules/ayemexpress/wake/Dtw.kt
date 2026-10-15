package expo.modules.ayemexpress.wake

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** Alignement temporel dynamique (DTW) entre deux suites de coefficients. */
object Dtw {
  private fun cost(a: FloatArray, b: FloatArray): Float {
    var sum = 0f
    for (i in a.indices) {
      val d = a[i] - b[i]
      sum += d * d
    }
    return sqrt(sum)
  }

  /** Distance moyenne le long du meilleur chemin, bande de Sakoe-Chiba. */
  fun distance(a: Array<FloatArray>, b: Array<FloatArray>, band: Float = 0.3f): Float {
    val n = a.size
    val m = b.size
    if (n == 0 || m == 0) return Float.MAX_VALUE
    val width = max((band * max(n, m)).toInt(), abs(n - m) + 1)
    var prev = FloatArray(m) { Float.MAX_VALUE }
    var cur = FloatArray(m)
    for (i in 0 until n) {
      cur.fill(Float.MAX_VALUE)
      val center = i * (m - 1) / max(1, n - 1)
      for (j in max(0, center - width)..min(m - 1, center + width)) {
        val best = when {
          i == 0 && j == 0 -> 0f
          i == 0 -> cur[j - 1]
          j == 0 -> prev[j]
          else -> min(prev[j], min(cur[j - 1], prev[j - 1]))
        }
        if (best != Float.MAX_VALUE) cur[j] = best + cost(a[i], b[j])
      }
      val swap = prev; prev = cur; cur = swap
    }
    val total = prev[m - 1]
    return if (total == Float.MAX_VALUE) Float.MAX_VALUE else total / (n + m)
  }
}
