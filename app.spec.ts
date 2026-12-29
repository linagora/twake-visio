import { IOSConfig } from 'expo/config-plugins';

import app from './app.json';

// Apple refuse une mise à jour qui retire l'iPad d'une app publiée avec lui.
describe('app.json sur iPad', () => {
  it('construit une version iPhone et iPad, qui accepte de partager l’écran', () => {
    expect(IOSConfig.DeviceFamily.getDeviceFamilies(app.expo)).toEqual([1, 2]);
    expect(IOSConfig.RequiresFullScreen.setRequiresFullScreen(app.expo, {})).toMatchObject({
      UIRequiresFullScreen: false,
    });
  });

  it('garde la caméra quand une autre app est affichée à côté', () => {
    const livekit = app.expo.plugins.find(
      (plugin) => Array.isArray(plugin) && plugin[0] === '@livekit/react-native-expo-plugin',
    );

    expect(livekit?.[1]).toEqual({ ios: { enableMultitaskingCameraAccess: true } });
  });
});
