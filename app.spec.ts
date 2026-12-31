import { IOSConfig } from 'expo/config-plugins';

import app from './app.json';

function pluginOptions(name: string): unknown {
  return app.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === name)?.[1];
}

// Apple refuse une mise à jour qui retire l'iPad d'une app publiée avec lui.
describe('app.json sur iPad', () => {
  it('construit une version iPhone et iPad, qui accepte de partager l’écran', () => {
    expect(IOSConfig.DeviceFamily.getDeviceFamilies(app.expo)).toEqual([1, 2]);
    expect(IOSConfig.RequiresFullScreen.setRequiresFullScreen(app.expo, {})).toMatchObject({
      UIRequiresFullScreen: false,
    });
  });

  it('garde la caméra quand une autre app est affichée à côté', () => {
    expect(pluginOptions('@livekit/react-native-expo-plugin')).toEqual({
      ios: { enableMultitaskingCameraAccess: true },
    });
  });
});

describe('app.json, ce qu’Expo ferait sans qu’on le demande', () => {
  // Les rappels sont programmés sur l'appareil : aucun serveur de push derrière.
  // Sans cette option, Expo pose l'entitlement `aps-environment`, que le profil
  // de signature ne porte pas, et l'archive échoue en CI sur un message qui ne
  // nomme pas `expo-notifications` (v0.9.0, le 2026-08-05). Le jour du push :
  // d'abord un serveur, puis la capacité sur l'App ID, puis `provision-ios.yml`.
  it('ne demande pas les notifications distantes', () => {
    expect(pluginOptions('expo-notifications')).toMatchObject({ enableRemoteNotifications: false });
  });

  // Le SDK 58 active R8 par défaut. LiveKit, WebRTC et nos modules natifs n'ont
  // jamais été essayés avec : à activer exprès, sur appareil, pas par défaut.
  it('ne réduit pas le code natif d’Android', () => {
    expect(pluginOptions('expo-build-properties')).toMatchObject({
      android: { enableMinifyInReleaseBuilds: false },
    });
  });
});
