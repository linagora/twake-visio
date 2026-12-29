const { withMainActivity } = require('expo/config-plugins');

const ANCHOR = 'class MainActivity : ReactActivity() {';

const ON_NEW_INTENT = `
  override fun onNewIntent(intent: android.content.Intent) {
    setIntent(intent)
    super.onNewIntent(intent)
  }
`;

/**
 * Garde le dernier lien reçu, et non celui qui a lancé l'application.
 *
 * Quand Android a tué l'application en arrière-plan, il recrée l'écran avec son
 * PREMIER intent, puis lui remet le nouveau pendant que React Native démarre.
 * Celui-ci jette ce qui arrive trop tôt (`ReactHostImpl.onNewIntent`) et relit
 * l'intent de l'écran (`IntentModule.getInitialURL`) : resté l'ancien, il
 * perdait le lien qu'on venait de toucher, et rouvrait la réunion du matin à qui
 * touchait l'icône. Mesuré le 2026-12-29 sur Android 17.
 */
function keepLatestLink(activity) {
  if (activity.includes('override fun onNewIntent')) return activity;
  if (!activity.includes(ANCHOR)) {
    throw new Error(
      `withLatestLink : « ${ANCHOR} » introuvable dans MainActivity.kt. ` +
        "Le gabarit d'Expo a changé — ce plugin doit être relu avant la prochaine publication.",
    );
  }
  return activity.replace(ANCHOR, `${ANCHOR}${ON_NEW_INTENT}`);
}

module.exports = function withLatestLink(config) {
  return withMainActivity(config, (modConfig) => {
    modConfig.modResults.contents = keepLatestLink(modConfig.modResults.contents);
    return modConfig;
  });
};
module.exports.keepLatestLink = keepLatestLink;
