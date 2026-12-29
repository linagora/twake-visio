import { router } from 'expo-router';

/**
 * Ouvre l'accueil après une connexion : seul dans la pile d'écrans, et neuf.
 *
 * `replace` ne retire que l'écran du dessus. Il laissait sous l'accueil ceux par
 * où l'on s'était connecté, que le bouton retour d'Android redécouvrait.
 *
 * Le passage par `/welcome` n'est pas un détour. Quand l'accueil d'une session
 * perdue est resté dessous, `replace('/home')` garderait celui-là, qui a lu le
 * compte à son montage ; retirer d'abord les onglets oblige à les remonter.
 */
export function enterHome(): void {
  if (router.canDismiss()) router.dismissAll();
  router.replace('/welcome');
  router.replace('/home');
}
