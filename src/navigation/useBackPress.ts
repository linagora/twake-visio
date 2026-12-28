import { useNavigation } from 'expo-router';
import { useEffect, useEffectEvent } from 'react';
import { BackHandler } from 'react-native';

/**
 * Prend le bouton retour d'Android tant que l'écran appelant est au premier
 * plan : la navigation ne recule plus d'elle-même. Sans effet sur iOS, qui n'a
 * pas ce bouton.
 *
 * Un écran posé par-dessus garde le sien : l'appelant reste monté dessous, et
 * répondrait sinon à sa place.
 */
export function useBackPress(onBackPress: () => void): void {
  const navigation = useNavigation();

  const takeBackPress = useEffectEvent((): boolean => {
    if (!navigation.isFocused()) return false;
    onBackPress();
    return true;
  });

  // Un SEUL abonnement, du montage au démontage. Android sert d'abord le
  // dernier abonné : se réabonner à un rendu passerait devant une feuille
  // ouverte entre-temps, qui doit se refermer la première.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => takeBackPress());
    return () => subscription.remove();
  }, []);
}
