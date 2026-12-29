package com.linagora.twakevisio.segmentation

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.os.SystemClock
import android.util.Log
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.Segmentation
import com.google.mlkit.vision.segmentation.SegmentationMask
import com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions
import org.webrtc.VideoFrame
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** Ce que l'utilisateur a choisi. `None` est un état, pas une absence. */
sealed interface BackgroundEffect {
  data object None : BackgroundEffect
  data object Blur : BackgroundEffect
  data class Image(val bitmap: Bitmap) : BackgroundEffect
}

/** Une détection confiée à MLKit, qui lit `input` tant que `task` n'a pas abouti. */
private class Detection(
  val input: Bitmap,
  val rotation: Int,
  val startedAt: Long,
  val task: Task<SegmentationMask>,
)

/**
 * Le cœur de l'étape 4 : segmenter, puis composer.
 *
 * **La segmentation tourne à BASSE DÉFINITION et le masque est agrandi.** C'est
 * la décision du propriétaire, et la mesure de l'étape 1 la rendait obligatoire :
 * 17,96 ms à 480p mais 26,04 ms à 720p, sur 33,33 ms disponibles par image — et
 * à 720p une image sur vingt dépassait le budget à elle seule. Segmenter en
 * pleine définition ne laissait la place à rien d'autre.
 *
 * Le coût de ce choix est visible au CONTOUR, pas sur le sujet : la personne
 * reste nette, seule la frontière est un peu moins précise. C'est le compromis
 * que fait aussi le client web de la DINUM.
 *
 * `None` court-circuite tout et rend l'image d'origine. Le décorateur reste donc
 * en place en permanence, et activer un effet **ne reconstruit pas la piste** —
 * donc aucune renégociation au milieu d'une réunion.
 */
class EffectFrameProcessor : SegmentingCapturer.FrameProcessor {

  private val effect = AtomicReference<BackgroundEffect>(BackgroundEffect.None)

  // STREAM_MODE : le mode d'un flux, qui réutilise l'état d'une image à
  // l'autre. C'est celui qui a été mesuré à l'étape 1.
  private val segmenter = Segmentation.getClient(
    SelfieSegmenterOptions.Builder()
      .setDetectorMode(SelfieSegmenterOptions.STREAM_MODE)
      .build(),
  )

  // Une instance par processeur : elle garde des tampons, et deux capteurs
  // simultanés qui les partageraient produiraient des images entrelacées.
  private val conversion = FrameConversion()

  // Réutilisés d'une image à l'autre. Allouer un bitmap par image ferait passer
  // le ramasse-miettes plus souvent que la caméra ne produit d'images.
  private var maskBitmap: Bitmap? = null
  private var maskAt = 0L
  private var late: Detection? = null
  private var confidenceScratch = FloatArray(0)
  private var alphaScratch = IntArray(0)
  private var frameCount = 0L
  private var totalNanos = 0L

  // Le coût de chaque étape, cumulé. Une moyenne globale ne dit PAS où passe le
  // temps : elle a coûté une correction inutile. libyuv sur la conversion de
  // sortie devait rendre 40 ms d'après mon estimation ; la mesure en a rendu 15.
  // L'estimation portait sur une répartition jamais mesurée.
  private var convNanos = 0L
  private var segNanos = 0L
  private var maskNanos = 0L
  private var bgNanos = 0L
  private var compNanos = 0L
  private var outNanos = 0L

  fun setEffect(next: BackgroundEffect) {
    effect.set(next)
  }

  fun dispose() {
    segmenter.close()
    maskBitmap?.recycle()
    maskBitmap = null
  }

  override fun process(frame: VideoFrame): VideoFrame? {
    val current = effect.get()
    // LE chemin rapide, et la raison pour laquelle le décorateur peut rester
    // branché en permanence : aucun effet, aucun travail.
    if (current is BackgroundEffect.None) return frame

    val started = SystemClock.elapsedRealtimeNanos()
    return try {
      val i420 = frame.buffer.toI420() ?: return null
      try {
        VideoFrame(composite(i420, current, frame.rotation), frame.rotation, frame.timestampNs)
      } finally {
        i420.release()
      }
    } catch (error: Exception) {
      // JAMAIS l'image d'origine : elle montrerait la pièce aux autres alors
      // que l'app annonce un effet. La vidéo se fige le temps d'une image, et
      // l'appel continue.
      Log.w(TAG, "composition échouée, image sautée", error)
      null
    } finally {
      frameCount += 1
      totalNanos += SystemClock.elapsedRealtimeNanos() - started
      // Une moyenne toutes les 120 images — quatre secondes à 30 i/s. Assez
      // rare pour ne pas peser, assez fréquent pour voir une dérive.
      if (frameCount % 120 == 0L) {
        Log.i(TAG, "coût moyen ${"%.2f".format(totalNanos / frameCount / 1_000_000.0)} ms " +
          "sur $frameCount images")
        Log.i(
          TAG,
          "détail — conv:${avg(convNanos)} seg:${avg(segNanos)} masque:${avg(maskNanos)} " +
            "fond:${avg(bgNanos)} compo:${avg(compNanos)} sortie:${avg(outNanos)}",
        )
      }
    }
  }

  private fun composite(
    i420: VideoFrame.I420Buffer,
    current: BackgroundEffect,
    rotation: Int,
  ): VideoFrame.Buffer {
    val width = i420.width
    val height = i420.height

    // 1. L'image réduite pour MLKit. `SEGMENTATION_WIDTH` est la définition à
    //    laquelle l'étape 1 a mesuré 17,96 ms.
    //
    // **Et la même image sert à la composition quand les tailles coïncident.**
    // La capture est en 640x480 et `SEGMENTATION_WIDTH` vaut 640 : les deux
    // appels convertissaient donc les MÊMES 307 200 pixels, deux fois par image,
    // par la boucle Kotlin la plus chère du fichier. Le second était invisible à
    // la lecture parce que les deux lignes sont éloignées de quarante lignes et
    // que leurs variables portent des noms qui suggèrent des tailles
    // différentes.
    val conversionStart = SystemClock.elapsedRealtimeNanos()
    val scale = SEGMENTATION_WIDTH.toDouble() / width
    val segWidth = SEGMENTATION_WIDTH.coerceAtMost(width)
    val segHeight = if (segWidth == width) height else (height * scale).toInt().coerceAtLeast(1)
    val sameSize = segWidth == width && segHeight == height
    val full = conversion.toScaledBitmap(i420, width, height)
    // La PREMIÈRE image segmente toujours, quel que soit le rythme : sans
    // masque il n'y a rien à composer, et une condition écrite seulement sur le
    // modulo laisserait passer les images 1 de chaque paire sans jamais rien
    // afficher si la toute première tombait du mauvais côté.
    val segmentNow = !isMaskFresh() || frameCount % SEGMENT_EVERY == 0L
    val small = when {
      !segmentNow -> null
      sameSize -> full
      else -> conversion.toScaledBitmap(i420, segWidth, segHeight)
    }
    convNanos += SystemClock.elapsedRealtimeNanos() - conversionStart

    // 2. Le masque, reconstruit une image sur deux et conservé entre-temps.
    if (small != null) {
      buildMask(small, rotation)
      if (small !== full && small !== late?.input) small.recycle()
    }
    // Sans masque récent, TOUT est fond : la personne est floue comme sa pièce,
    // ou absente du fond choisi, le temps qu'une détection aboutisse.
    val maskSmall = maskBitmap.takeIf { isMaskFresh() }

    // 3. Le fond : flou de l'image elle-même, ou l'image choisie.
    val backgroundStart = SystemClock.elapsedRealtimeNanos()
    val background = when (current) {
      is BackgroundEffect.Blur -> cheapBlur(full)
      // PIVOTÉ, et c'est le défaut que le propriétaire a vu : la composition se
      // fait dans l'orientation NATIVE du capteur — 640x480 paysage — puis
      // `VideoFrame(…, rotation, …)` fait pivoter le tout à l'affichage. Un
      // fond dessiné tel quel arrivait donc couché. Le pivoter à contresens ici
      // le redresse une fois la rotation d'affichage appliquée.
      //
      // La personne, elle, n'a jamais eu ce problème : elle vient de la même
      // image paysage et subit la même rotation.
      is BackgroundEffect.Image -> orientToFrame(current.bitmap, width, height, rotation)
      BackgroundEffect.None -> error("aucun effet à composer")
    }
    bgNanos += SystemClock.elapsedRealtimeNanos() - backgroundStart

    // 4. La composition. `DST_IN` garde la personne là où le masque est opaque ;
    //    le fond est dessiné d'abord, la personne découpée par-dessus. Tout est
    //    fait par `Canvas`, donc en natif — c'est ce qui rend le coût tenable.
    val compositionStart = SystemClock.elapsedRealtimeNanos()
    val result = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(result)
    val destination = Rect(0, 0, width, height)
    canvas.drawBitmap(background, null, destination, null)

    if (maskSmall != null) {
      val cutout = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
      val cutoutCanvas = Canvas(cutout)
      cutoutCanvas.drawBitmap(full, 0f, 0f, null)
      val maskPaint = Paint().apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN) }
      cutoutCanvas.drawBitmap(maskSmall, null, destination, maskPaint)
      canvas.drawBitmap(cutout, 0f, 0f, null)
      cutout.recycle()
    }
    compNanos += SystemClock.elapsedRealtimeNanos() - compositionStart

    val outputStart = SystemClock.elapsedRealtimeNanos()
    val buffer = conversion.toI420Buffer(result)
    outNanos += SystemClock.elapsedRealtimeNanos() - outputStart

    // `maskSmall` n'est PAS relâché ici : il est conservé pour l'image suivante,
    // et `buildMask` relâchera le précédent au moment de le remplacer. Le
    // recycler ici rendrait une image sur deux à partir d'un bitmap mort.
    if (full !== late?.input) full.recycle()
    result.recycle()
    // `orientToFrame` et `cheapBlur` rendent tous deux une COPIE : on relâche
    // toujours, et jamais le bitmap d'origine gardé en cache.
    background.recycle()

    return buffer
  }

  /**
   * Segmente une image et remplace le masque conservé.
   *
   * Un bitmap d'alpha : 255 là où la personne est, 0 ailleurs. C'est LUI qu'on
   * agrandit à la composition — pas le masque flottant, qu'il faudrait
   * interpoler à la main.
   *
   * L'ancien masque est relâché ici, sur le fil de capture, le seul qui le
   * touche. C'est ce qui rend la conservation entre deux images sûre sans
   * verrou.
   */
  private fun buildMask(input: Bitmap, rotation: Int) {
    val segmentationStart = SystemClock.elapsedRealtimeNanos()
    // Une détection en retard est attendue de nouveau, jamais doublée : MLKit les
    // traite une par une, et en ajouter une par image remplirait la mémoire d'un
    // téléphone lent sans jamais rendre de masque à temps.
    val detection = late ?: Detection(
      input,
      rotation,
      segmentationStart,
      // **La ROTATION est transmise, et ce n'est pas un détail de confort.**
      // Le tampon du capteur est en 640x480 PAYSAGE ; sur un téléphone tenu en
      // portrait, la personne y est couchée. Le segmenteur *selfie* est
      // entraîné sur des bustes droits — lui donner une personne à l'horizontale
      // lui fait rendre un masque vague, presque uniforme, et c'est ce que le
      // propriétaire a vu : sa pièce visible tout autour de lui.
      //
      // Le code SAVAIT déjà que l'image est couchée : vingt lignes plus haut, le
      // fond est contre-pivoté pour cette raison exacte. Les deux endroits se
      // contredisaient, et seul celui-ci était faux.
      segmenter.process(InputImage.fromBitmap(input, rotation)),
    )
    late = detection
    val mask = try {
      Tasks.await(detection.task, SEGMENTATION_TIMEOUT_MS, TimeUnit.MILLISECONDS)
    } catch (error: Exception) {
      if (!detection.task.isComplete) {
        Log.w(TAG, "détection en retard")
        return
      }
      Log.w(TAG, "détection échouée", error)
      null
    }
    late = null
    if (detection.input !== input) detection.input.recycle()
    if (mask == null) return
    segNanos += SystemClock.elapsedRealtimeNanos() - segmentationStart

    val maskStart = SystemClock.elapsedRealtimeNanos()
    val confidences = mask.buffer
    confidences.rewind()

    // Les confiances lues en UN SEUL bloc, pas flottant par flottant.
    //
    // `confidences.float` traverse une barrière de bornes à chaque appel, et il
    // y en a un par pixel : 307 200 pour une image 640x480, mesurés à 14,8 ms
    // avec la construction du bitmap. `asFloatBuffer().get(tableau)` est un
    // `memcpy`, après quoi la boucle ne touche que des tableaux.
    val pixelCount = mask.width * mask.height
    if (confidenceScratch.size < pixelCount) confidenceScratch = FloatArray(pixelCount)
    if (alphaScratch.size < pixelCount) alphaScratch = IntArray(pixelCount)
    confidences.asFloatBuffer().get(confidenceScratch, 0, pixelCount)
    val alphaPixels = alphaScratch
    for (index in 0 until pixelCount) {
      val confidence = confidenceScratch[index]
      // La confiance brute NE PEUT PAS servir d'alpha telle quelle, et c'est le
      // défaut qui rendait le sujet translucide : MLKit rend souvent 0,6 ou 0,8
      // à l'INTÉRIEUR de la personne, pas 1. « Probablement une personne »
      // devenait donc « à moitié transparente ».
      //
      // On durcit : opaque au-dessus du seuil haut, transparent en dessous du
      // seuil bas, et une rampe entre les deux. La rampe est ce qui garde un
      // bord doux plutôt qu'un découpage à l'emporte-pièce — c'est elle qui
      // évite l'aspect « autocollant » d'un masque binaire.
      val alpha = when {
        confidence >= OPAQUE_ABOVE -> 255
        confidence <= CLEAR_BELOW -> 0
        else -> (((confidence - CLEAR_BELOW) / (OPAQUE_ABOVE - CLEAR_BELOW)) * 255).toInt()
      }
      alphaPixels[index] = alpha.coerceIn(0, 255) shl 24
    }

    // Une SONDE, temporaire : le propriétaire voit sa pièce autour de lui alors
    // que le fond est censé la couvrir. Avant de corriger, on regarde ce que le
    // masque contient réellement — sa taille, celle de l'image, et la part de
    // pixels que le seuil déclare « personne ». Un masque presque tout opaque
    // et un masque mal cadré produisent la même plainte et demandent deux
    // corrections opposées.
    if (frameCount % 120 == 0L) {
      var opaque = 0
      var clear = 0
      var minC = Float.MAX_VALUE
      var maxC = -Float.MAX_VALUE
      for (index in 0 until pixelCount) {
        val c = confidenceScratch[index]
        if (c < minC) minC = c
        if (c > maxC) maxC = c
        when (alphaPixels[index] ushr 24) {
          255 -> opaque += 1
          0 -> clear += 1
        }
      }
      Log.i(
        TAG,
        "masque ${mask.width}x${mask.height} pour image ${input.width}x${input.height} — " +
          "opaque ${100 * opaque / pixelCount}%, transparent ${100 * clear / pixelCount}%, " +
          "confiance [${"%.3f".format(minC)} .. ${"%.3f".format(maxC)}]",
      )
    }

    // `setPixels` sur un bitmap neuf plutôt que `createBitmap(tableau, …)` : ce
    // dernier exige un tableau de la taille EXACTE, ce qui interdirait de
    // réutiliser un tampon dimensionné une fois pour toutes.
    val upright = Bitmap.createBitmap(mask.width, mask.height, Bitmap.Config.ARGB_8888)
    upright.setPixels(alphaPixels, 0, mask.width, 0, 0, mask.width, mask.height)

    // MLKit rend son masque dans l'orientation REDRESSÉE, celle qu'on vient de
    // lui annoncer. La composition, elle, travaille dans le tampon couché : il
    // faut donc le recoucher. Sans ce retour, le masque serait appliqué à 90°
    // du sujet — un défaut bien plus visible que celui qu'on corrige.
    val next = if (detection.rotation % 360 == 0) {
      upright
    } else {
      val matrix = Matrix().apply { postRotate(-detection.rotation.toFloat()) }
      Bitmap.createBitmap(upright, 0, 0, upright.width, upright.height, matrix, true)
    }
    if (next !== upright) upright.recycle()
    maskBitmap?.recycle()
    maskBitmap = next
    maskAt = detection.startedAt
    maskNanos += SystemClock.elapsedRealtimeNanos() - maskStart
  }

  /** Un masque trop vieux découperait la pièce là où la personne n'est plus. */
  private fun isMaskFresh(): Boolean =
    maskBitmap != null && SystemClock.elapsedRealtimeNanos() - maskAt < MASK_MAX_AGE_NANOS

  /**
   * Redresse et cadre un fond pour la composition.
   *
   * Deux opérations, dans cet ordre : pivoter de `-rotation` pour annuler la
   * rotation que l'affichage appliquera, puis RECADRER en conservant les
   * proportions. Un `drawBitmap` sur un rectangle plein étirerait l'image —
   * c'est ce que faisait la version précédente, et sur une vignette 107x60
   * étirée en 640x480 le résultat était méconnaissable.
   */
  private fun orientToFrame(source: Bitmap, width: Int, height: Int, rotation: Int): Bitmap {

    // Recadrage « couvrir », sur le rapport de l'image AFFICHÉE — pas celui du
    // tampon.
    //
    // Le tampon est en 640x480 paysage, mais la rotation de 90° le présente en
    // 480x640 portrait. Découper sur 640/480 revenait à cadrer pour un écran
    // couché : on prenait une bande horizontale du fond redressé, d'où l'effet
    // de zoom que le propriétaire a signalé.
    //
    // Une rotation de 90 ou 270 ÉCHANGE les côtés vus. C'est ce rapport-là qu'il
    // faut viser.
    val swapped = rotation % 180 != 0
    val displayWidth = if (swapped) height else width
    val displayHeight = if (swapped) width else height
    val targetRatio = displayWidth.toFloat() / displayHeight
    val sourceRatio = source.width.toFloat() / source.height
    val cropWidth: Int
    val cropHeight: Int
    if (sourceRatio > targetRatio) {
      cropHeight = source.height
      cropWidth = (cropHeight * targetRatio).toInt().coerceAtMost(source.width)
    } else {
      cropWidth = source.width
      cropHeight = (cropWidth / targetRatio).toInt().coerceAtMost(source.height)
    }
    // On découpe d'ABORD, à la bonne proportion d'affichage, PUIS on redresse.
    // L'ordre inverse — redresser puis découper — cadrait sur une image déjà
    // pivotée et reprenait le mauvais rapport.
    val cropped = Bitmap.createBitmap(
      source,
      (source.width - cropWidth) / 2,
      (source.height - cropHeight) / 2,
      cropWidth,
      cropHeight,
    )
    val matrix = Matrix().apply { postRotate(-rotation.toFloat()) }
    val upright = if (rotation % 360 == 0) cropped else Bitmap.createBitmap(
      cropped, 0, 0, cropped.width, cropped.height, matrix, true,
    )
    val scaled = Bitmap.createScaledBitmap(upright, width, height, true)
    if (upright !== cropped) upright.recycle()
    if (cropped !== source) cropped.recycle()
    return scaled
  }

  /**
   * Un flou par réductions et agrandissements SUCCESSIFS.
   *
   * La version précédente réduisait d'un coup d'un facteur 12 puis réétirait :
   * le résultat n'était pas un flou, c'étaient de gros carrés. Le propriétaire
   * l'a vu immédiatement sur appareil, et le commentaire qui promettait « un
   * flou convaincant » était faux.
   *
   * La correction tient à l'arithmétique du filtrage bilinéaire : il n'échantillonne
   * que les QUATRE voisins immédiats. Réduire d'un facteur 12 en une passe jette
   * donc 143 pixels sur 144 sans les moyenner — d'où les blocs. Enchaîner des
   * réductions de moitié fait entrer chaque pixel dans la moyenne à chaque
   * passe, ce qui approche un vrai noyau gaussien.
   *
   * Quatre allers-retours de moitié coûtent quelques opérations natives, là où
   * un noyau gaussien à la main coûterait la surface de l'image par le carré du
   * rayon.
   */
  private fun cheapBlur(source: Bitmap): Bitmap {
    var current = source
    var owned = false
    // Descente : quatre passes de moitié, soit un seizième de la définition.
    repeat(BLUR_PASSES) {
      val next = Bitmap.createScaledBitmap(
        current,
        (current.width / 2).coerceAtLeast(1),
        (current.height / 2).coerceAtLeast(1),
        true,
      )
      if (owned) current.recycle()
      current = next
      owned = true
    }
    // Remontée : on repasse par les mêmes paliers plutôt que d'étirer d'un
    // coup. Chaque palier remoyenne, et c'est ce qui efface les arêtes.
    repeat(BLUR_PASSES) {
      val next = Bitmap.createScaledBitmap(
        current,
        (current.width * 2).coerceAtMost(source.width),
        (current.height * 2).coerceAtMost(source.height),
        true,
      )
      current.recycle()
      current = next
    }
    return if (current.width == source.width && current.height == source.height) {
      current
    } else {
      val exact = Bitmap.createScaledBitmap(current, source.width, source.height, true)
      current.recycle()
      exact
    }
  }

  /** La moyenne d'une étape, en millisecondes, sur les images déjà traitées. */
  private fun avg(nanos: Long): String =
    if (frameCount == 0L) "—" else "%.1f".format(nanos / frameCount / 1_000_000.0)

  private companion object {
    const val TAG = "TwakeSegEffect"
    // La définition mesurée à l'étape 1 : 17,96 ms de médiane.
    // **640, et 320 a été essayé puis abandonné sur mesure.** La spécification
    // dit « segmenter à basse définition et agrandir le masque » ; à 640, avec
    // une capture en 640x480, cette réduction ne réduit RIEN — la consigne est
    // inerte, sans qu'aucune ligne soit fausse.
    //
    // La rendre effective à 320 a rapporté 5 %, pas les 4x qu'un quart de
    // pixels laisse espérer : MLKit dépend peu de la taille de son entrée
    // (15,3 unités à 640, 12,1 à 320), et ce que le masque gagne, la
    // composition le rend en agrandissant ce masque (3,7 unités à 640, 6,0 à
    // 320). Cinq pour cent ne paient pas un contour plus grossier.
    //
    // C'est le RYTHME de la segmentation qui est le vrai levier, pas sa
    // définition — voir `SEGMENT_EVERY`.
    const val SEGMENTATION_WIDTH = 640

    // Une segmentation toutes les DEUX images, le masque de l'image précédente
    // servant pour l'autre.
    //
    // MLKit pesait 15,3 unités sur 34,6, soit 44 % du coût, pour redécouvrir
    // une silhouette qui n'a pas bougé en 33 ms. Un masque vieux d'une image
    // décale la frontière de quelques pixels sur un mouvement rapide ; c'est
    // invisible à l'œil, et c'est le compromis que fait tout pipeline de ce
    // genre.
    //
    // Tout reste sur le fil de capture : le masque est possédé par le
    // processeur et remplacé au même endroit. Une segmentation ASYNCHRONE ferait
    // mieux encore — elle sortirait MLKit du chemin critique — mais elle fait
    // écrire un bitmap par un fil pendant qu'un autre le dessine, et ce n'est
    // pas une course qu'on introduit sans mesure préalable.
    const val SEGMENT_EVERY = 2L
    const val SEGMENTATION_TIMEOUT_MS = 200L
    const val MASK_MAX_AGE_NANOS = 1_000_000_000L
    // Quatre passes de moitié : un seizième de la définition, atteint par
    // moyennes successives plutôt que d'un seul saut.
    const val BLUR_PASSES = 4
    // Au-dessus : franchement la personne. En dessous : franchement le fond.
    // Entre les deux, une rampe de 0,25 de large, qui fait le bord doux.
    const val OPAQUE_ABOVE = 0.55f
    const val CLEAR_BELOW = 0.30f
  }
}
