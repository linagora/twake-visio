import { useNavigation } from 'expo-router';
import { useLayoutEffect } from 'react';

// L'heure et les icônes du système en clair, tant qu'une surface sombre est
// montée. À poser DANS cette surface.
//
// Une option de l'écran, et non `StatusBar` : depuis React Native 0.88, iOS
// interroge le contrôleur de l'écran affiché, et celui de `react-native-screens`
// ne connaît que cette option (`RNSScreen.mm`, `preferredStatusBarStyle`).
// `StatusBar` y est sans effet et ne le dit pas : l'heure restait noire sur le
// noir de la séance, avec tous les tests au vert.
//
// Une option ne se dépile pas : le retour à `dark`, la base posée dans
// `app/_layout.tsx`, se fait donc ici.
export function LightStatusBar(): null {
  const navigation = useNavigation();

  useLayoutEffect(() => {
    navigation.setOptions({ statusBarStyle: 'light' });
    return () => navigation.setOptions({ statusBarStyle: 'dark' });
  }, [navigation]);

  return null;
}
