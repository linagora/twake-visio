package com.linagora.twakevisio.callservice

import android.content.Context
import android.content.Intent
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Démarre et arrête le service de premier plan qui garde caméra et micro
 * vivants pendant une séance.
 *
 * La décision vit en JavaScript : `src/call/connection.ts` démarre et arrête, à
 * côté de la route audio dont le cycle de vie est le même, et
 * `src/screens/room/useCallDevices.ts` redemande quand un accès vient d'être
 * donné.
 */
class TwakeCallServiceModule : Module() {
    private val context: Context
        get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

    override fun definition() = ModuleDefinition {
        Name("TwakeCallService")

        // Les textes viennent de JavaScript pour rester dans les sept langues
        // du dépôt. Voir le commentaire de `CallForegroundService`.
        AsyncFunction("start") { title: String, body: String ->
            val running = CallForegroundService.running
            if (running != null) {
                running.announce(title, body)
            } else if (grantedTypes(context) != 0) {
                launch(title, body)
            }
        }

        AsyncFunction("stop") {
            // Avant même que le système ne l'ait détruit : rejoindre une autre
            // réunion aussitôt doit en démarrer un neuf.
            CallForegroundService.running = null
            context.stopService(Intent(context, CallForegroundService::class.java))
        }

        // Un démontage de l'application ne doit pas laisser une notification
        // annonçant une séance qui n'existe plus — c'est la même raison que le
        // `OnDestroy` de `TwakeAudioDevicesModule`, qui relâche le mode audio.
        OnDestroy {
            context.stopService(Intent(context, CallForegroundService::class.java))
        }
    }

    // `startForegroundService()` LÈVE si l'application est déjà en arrière-plan au
    // moment de l'appel. Ce n'est pas le cas ici — on démarre en rejoignant, écran
    // allumé — mais l'appelant JavaScript rattrape quand même : un service qui ne
    // démarre pas ne doit jamais empêcher d'entrer en séance.
    private fun launch(title: String, body: String) {
        val intent = Intent(context, CallForegroundService::class.java)
            .putExtra(EXTRA_TITLE, title)
            .putExtra(EXTRA_BODY, body)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
    }
}
