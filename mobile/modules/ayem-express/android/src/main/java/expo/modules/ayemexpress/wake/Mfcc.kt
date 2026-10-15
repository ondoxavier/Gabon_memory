package expo.modules.ayemexpress.wake

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Coefficients cepstraux (MFCC) d'un extrait à 16 kHz, calculés sur le téléphone.
 * Trames de 25 ms toutes les 10 ms ; 12 coefficients et l'énergie, normalisés sur
 * l'extrait (moyenne et écart-type) pour résister au micro et à la pièce.
 * Code sans dépendance Android : testé sur la JVM.
 */
class Mfcc(private val rate: Int = 16000) {
  val frameLength = 400
  val hop = 160
  private val fftSize = 512
  private val melBands = 26
  private val ceps = 12
  val dimensions = ceps + 1

  private val window = FloatArray(frameLength) { (0.54 - 0.46 * cos(2 * PI * it / (frameLength - 1))).toFloat() }
  private val filters = melFilterBank()
  private val dct = Array(ceps) { k ->
    FloatArray(melBands) { n -> cos(PI * (k + 1) * (n + 0.5) / melBands).toFloat() }
  }
  private val bitReverse = IntArray(fftSize).also { table ->
    val bits = Integer.numberOfTrailingZeros(fftSize)
    for (i in 0 until fftSize) table[i] = Integer.reverse(i) ushr (32 - bits)
  }
  private val cosTable = FloatArray(fftSize / 2) { cos(-2 * PI * it / fftSize).toFloat() }
  private val sinTable = FloatArray(fftSize / 2) { sin(-2 * PI * it / fftSize).toFloat() }

  /** Nombre de trames d'un extrait de `samples` échantillons. */
  fun frameCount(samples: Int): Int = if (samples < frameLength) 0 else (samples - frameLength) / hop + 1

  fun features(audio: FloatArray): Array<FloatArray> {
    val frames = frameCount(audio.size)
    if (frames == 0) return emptyArray()
    val re = FloatArray(fftSize)
    val im = FloatArray(fftSize)
    val out = Array(frames) { FloatArray(dimensions) }
    val mel = FloatArray(melBands)
    for (f in 0 until frames) {
      val start = f * hop
      var energy = 0.0
      for (i in 0 until fftSize) {
        if (i < frameLength) {
          val prev = if (start + i > 0) audio[start + i - 1] else 0f
          val sample = (audio[start + i] - 0.97f * prev) * window[i]
          re[i] = sample
          energy += sample * sample
        } else {
          re[i] = 0f
        }
        im[i] = 0f
      }
      fft(re, im)
      for (b in 0 until melBands) {
        var sum = 0.0
        val filter = filters[b]
        for (k in filter.indices) {
          val w = filter[k]
          if (w > 0f) sum += w * (re[k] * re[k] + im[k] * im[k])
        }
        mel[b] = ln(max(sum, 1e-10)).toFloat()
      }
      val row = out[f]
      for (k in 0 until ceps) {
        var c = 0f
        for (n in 0 until melBands) c += dct[k][n] * mel[n]
        row[k] = c
      }
      row[ceps] = ln(max(energy, 1e-10)).toFloat()
    }
    normalize(out)
    return out
  }

  private fun normalize(features: Array<FloatArray>) {
    for (d in 0 until dimensions) {
      var mean = 0.0
      for (row in features) mean += row[d]
      mean /= features.size
      var variance = 0.0
      for (row in features) variance += (row[d] - mean) * (row[d] - mean)
      val std = sqrt(variance / features.size).coerceAtLeast(1e-3)
      for (row in features) row[d] = ((row[d] - mean) / std).toFloat()
    }
  }

  private fun fft(re: FloatArray, im: FloatArray) {
    for (i in 0 until fftSize) {
      val j = bitReverse[i]
      if (j > i) {
        val tr = re[i]; re[i] = re[j]; re[j] = tr
        val ti = im[i]; im[i] = im[j]; im[j] = ti
      }
    }
    var size = 2
    while (size <= fftSize) {
      val half = size / 2
      val step = fftSize / size
      var start = 0
      while (start < fftSize) {
        for (k in 0 until half) {
          val wr = cosTable[k * step]
          val wi = sinTable[k * step]
          val a = start + k
          val b = a + half
          val xr = re[b] * wr - im[b] * wi
          val xi = re[b] * wi + im[b] * wr
          re[b] = re[a] - xr
          im[b] = im[a] - xi
          re[a] += xr
          im[a] += xi
        }
        start += size
      }
      size *= 2
    }
  }

  private fun melFilterBank(): Array<FloatArray> {
    fun hzToMel(hz: Double) = 2595.0 * kotlin.math.log10(1 + hz / 700.0)
    fun melToHz(mel: Double) = 700.0 * (Math.pow(10.0, mel / 2595.0) - 1)
    val bins = fftSize / 2 + 1
    val low = hzToMel(100.0)
    val high = hzToMel(7600.0)
    val points = DoubleArray(melBands + 2) { melToHz(low + (high - low) * it / (melBands + 1)) }
    val index = points.map { (it / rate * fftSize).toInt().coerceIn(0, bins - 1) }
    return Array(melBands) { b ->
      FloatArray(bins).also { filter ->
        val left = index[b]
        val center = max(index[b + 1], left + 1)
        val right = max(index[b + 2], center + 1)
        for (k in left until center.coerceAtMost(bins)) filter[k] = (k - left).toFloat() / (center - left)
        for (k in center until right.coerceAtMost(bins)) filter[k] = (right - k).toFloat() / (right - center)
      }
    }
  }
}
