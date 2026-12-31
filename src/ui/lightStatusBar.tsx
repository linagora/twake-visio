import { useNavigation } from 'expo-router';
import { useLayoutEffect } from 'react';

// L'heure et les icônes du système en sombre : presque tous les écrans sont
// clairs. `app/_layout.tsx` la pose sur toute la pile.
export const BASE_STATUS_BAR_STYLE = 'dark';

// L'heure et les icônes du système en clair, tant qu'une surface sombre est
// montée. À poser DANS cette surface.
//
// Une option de l'écran, et non `StatusBar` : depuis le SDK 58, le gabarit
// d'Expo met `UIViewControllerBasedStatusBarAppearance` à vrai, et iOS
// interroge le contrôleur de l'écran affiché. Celui de `react-native-screens`
// ne connaît que cette option (`RNSScreen.mm`, `preferredStatusBarStyle`).
// `StatusBar` y est sans effet et ne le dit pas : l'heure restait noire sur le
// noir de la séance, avec tous les tests au vert.
//
// Une option ne se dépile pas : le retour à la base se fait donc ici.
export function LightStatusBar(): null {
  const navigation = useNavigation();

  useLayoutEffect(() => {
    navigation.setOptions({ statusBarStyle: 'light' });
    return () => navigation.setOptions({ statusBarStyle: BASE_STATUS_BAR_STYLE });
  }, [navigation]);

  return null;
}
