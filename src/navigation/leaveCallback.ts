import { useNavigationContainerRef, useRouter } from 'expo-router';

// expo-router ne déclare aucune route à React Navigation, qui type donc la route
// courante `never`. Ce paramètre lui rend sa forme, sans assertion.
function isCallback(route: { readonly name: string } | undefined): boolean {
  return route?.name === 'callback';
}

/**
 * Ramène de « Connexion en cours… » à l'écran qui a lancé la connexion. Ne fait
 * rien si un autre écran est affiché.
 *
 * Sur Android, expo-router fait du retour OIDC une navigation vers `/callback`,
 * posée PAR-DESSUS l'écran qui attend `signIn`. Quand la connexion échoue, c'est
 * cet écran recouvert qui porte l'erreur.
 *
 * `signIn` peut aussi échouer sans être passé par là : serveur injoignable, ou
 * navigateur quitté pour ouvrir un lien de réunion. `dismissTo` fermerait alors
 * la réunion.
 */
export function useLeaveCallback(): (origin: '/server' | '/welcome') => void {
  const navigation = useNavigationContainerRef();
  const router = useRouter();
  return (origin) => {
    if (isCallback(navigation.getCurrentRoute())) router.dismissTo(origin);
  };
}
