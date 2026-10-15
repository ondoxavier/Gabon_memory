package expo.modules.ayemexpress.wake

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Mot d'éveil sur de vrais extraits parlés (voix de synthèse de macOS, voir
 * `make_fixtures.sh`) : trois prononciations enregistrées, puis reconnaissance dans
 * un flux continu, avec du silence et un léger bruit autour.
 */
class WakeWordTest {
  private fun wav(name: String): FloatArray {
    val bytes = javaClass.getResourceAsStream("/wake/$name.wav")!!.readBytes()
    val buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    var offset = 12
    while (offset + 8 <= bytes.size) {
      val id = String(bytes, offset, 4, Charsets.US_ASCII)
      val size = buffer.getInt(offset + 4)
      if (id == "data") {
        val samples = FloatArray(size / 2)
        for (i in samples.indices) samples[i] = buffer.getShort(offset + 8 + i * 2) / 32768f
        return samples
      }
      offset += 8 + size + (size and 1)
    }
    error("pas de données dans $name")
  }

  /** Flux du micro : 0,6 s de bruit léger, l'extrait, 0,8 s de bruit léger. */
  private fun stream(audio: FloatArray, seed: Long = 7): FloatArray {
    val random = Random(seed)
    val noise = { n: Int -> FloatArray(n) { (random.nextGaussian() * 0.002).toFloat() } }
    val before = noise(9600)
    val after = noise(12800)
    return before + audio.map { it + (random.nextGaussian() * 0.002).toFloat() }.toFloatArray() + after
  }

  private fun enrolled(): WakeWordModel {
    val model = WakeWordModel()
    val mfcc = Mfcc()
    for (i in 1..3) {
      val (segment, reason) = WakeWordDetector.enrollmentSegment(stream(wav("enroll_$i"), seed = i.toLong()))
      assertNotNull("prononciation $i refusée : $reason", segment)
      model.add(mfcc.features(segment!!))
    }
    assertTrue(model.ready)
    return model
  }

  private fun scoreOf(model: WakeWordModel, name: String, audio: FloatArray = stream(wav(name))): Pair<Boolean, Float> {
    val detector = WakeWordDetector(model)
    var heard = false
    var best = Float.MAX_VALUE
    var i = 0
    while (i + 160 <= audio.size) {
      if (detector.push(audio.copyOfRange(i, i + 160))) heard = true
      best = minOf(best, detector.lastScore)
      i += 160
    }
    println("$name : ${if (heard) "reconnu" else "ignoré"} (écart ${"%.3f".format(best)}, seuil ${"%.3f".format(model.threshold)})")
    return heard to best
  }

  @Test
  fun enrollmentKeepsOneCleanSegment() {
    val (segment, reason) = WakeWordDetector.enrollmentSegment(stream(wav("enroll_2")))
    assertEquals(null, reason)
    val seconds = segment!!.size / 16000f
    assertTrue("durée $seconds s", seconds in 0.35f..2.0f)
    val (none, why) = WakeWordDetector.enrollmentSegment(FloatArray(40000) { 0.001f })
    assertEquals(null, none)
    assertEquals("silence", why)
  }

  @Test
  fun recognizesTheEnrolledVoiceAtOtherSpeeds() {
    val model = enrolled()
    assertTrue(scoreOf(model, "positive_slow").first)
    assertTrue(scoreOf(model, "positive_fast").first)
  }

  @Test
  fun recognizesTheWakeWordFollowedByARequest() {
    // « Ok Ayem », 150 ms de pause (la phrase n'est pas coupée), puis la demande :
    // la décision tombe avant la fin de la phrase.
    val model = enrolled()
    val pause = FloatArray(2400)
    val audio = stream(wav("positive_slow") + pause + wav("negative_maman"))
    assertTrue(scoreOf(model, "ok_ayem+demande", audio).first)
  }

  @Test
  fun reportsTheWakeWordSaidInOneBreath() {
    // Synthèse d'une traite (« Ok Ayem, envoie… ») : prononciation liée, mesurée seulement.
    scoreOf(enrolled(), "positive_command")
  }

  @Test
  fun ignoresOtherPhrases() {
    val model = enrolled()
    for (name in listOf("negative_bonjour", "negative_solde", "negative_google", "negative_meteo", "negative_demain", "negative_maman")) {
      assertFalse("faux réveil sur $name", scoreOf(model, name).first)
    }
  }

  @Test
  fun reportsAnotherSpeaker() {
    // Modèle personnel : une autre voix n'est pas garantie ; on mesure seulement.
    scoreOf(enrolled(), "other_speaker")
  }

  @Test
  fun modelSurvivesSaveAndLoad() {
    val model = enrolled()
    val file = File.createTempFile("ayem", ".bin")
    model.save(file)
    val back = WakeWordModel.load(file)!!
    assertEquals(model.templates.size, back.templates.size)
    assertEquals(model.threshold, back.threshold, 1e-6f)
    assertEquals(model.templates[0][3][5], back.templates[0][3][5], 1e-6f)
    file.delete()
  }

  @Test
  fun dtwOfASequenceWithItselfIsZero() {
    val f = Mfcc().features(wav("enroll_1"))
    assertEquals(0f, Dtw.distance(f, f), 1e-6f)
  }
}
