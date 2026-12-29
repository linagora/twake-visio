import { router } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';

import { getActiveAccount } from 'src/auth/accounts';
import { startGuestSession } from 'src/auth/guest';
import { APP_SCHEME, DEFAULT_SERVER_URL } from 'src/constants';
import { listKnownHosts } from 'src/instance/knownInstances';
import { deferToCurrentMeeting } from 'src/navigation/currentMeeting';
import { parseMeetingLink } from 'src/navigation/deepLinks';

export type DeepLinkTarget =
  | {
      readonly route: string;
      // Non nul = il faut ouvrir une session invité avant de naviguer.
      readonly guestServerUrl: string | null;
    }
  | { readonly browserUrl: string };

// `parseMeetingLink` et son allowlist STRICTE, jamais `parsePastedMeeting` :
// un lien profond arrive sans qu'on l'ait demandé. C'est toute la différence
// de posture entre les deux, et l'élargir ici annulerait la protection.
export function resolveDeepLink(
  url: string,
  allowedHosts: readonly string[],
  accountServerUrl: string | null,
): DeepLinkTarget | null {
  const slug = parseMeetingLink(url, allowedHosts);
  if (slug === null) return null;

  const route = `/room/${slug}/prejoin`;
  // `new URL` ne jette plus ici — `parseMeetingLink` a déjà validé la même
  // chaîne plus haut, donc un second appel ne jette pas davantage. Une
  // première version de ce code entourait cet appel d'un `try`/`catch` pour
  // le schéma applicatif : cette branche ne pouvait JAMAIS s'exécuter, et un
  // lien `twakevisio://` ouvert sans compte démarrait alors une session
  // invité sur `https://room` — l'hôte littéral du schéma, pas une instance.
  // Trouvé le 2026-08-05 en écrivant le test qui suit, avant tout code.
  const { protocol, host } = new URL(url);
  // Cette branche a été INATTEIGNABLE sur appareil jusqu'au 2026-08-05, et son
  // test y était vide de sens : `parseMeetingLink` rendait alors `null` pour
  // tout `twakevisio://`, faute de pouvoir en lire l'hôte sous le `URL` de
  // React Native. Elle est vivante depuis que ce lecteur ne passe plus par
  // `URL` — voir `slugFromAppLink`.
  //
  // `protocol`, lui, a toujours été correct sur les deux moteurs : c'est le
  // seul accesseur de ce polyfill qui ne soit pas ancré sur `^https?://`.
  const hostless = protocol === `${APP_SCHEME}:`;

  if (accountServerUrl !== null) {
    // Les hôtes reconnus mènent tous à la même instance. Un compte ouvert
    // ailleurs n'y a pas cette réunion : le navigateur, lui, saura y entrer.
    const accountHost = new URL(accountServerUrl).host.toLowerCase();
    if (hostless || allowedHosts.includes(accountHost)) return { route, guestServerUrl: null };
    return { browserUrl: url };
  }

  if (hostless) {
    // Un lien `twakevisio://room/<slug>` ne porte aucun hôte exploitable :
    // « room » est un littéral fixe du schéma, jamais une instance. Et rien
    // dans l'application ne génère un tel lien pour le partage — `handleShare`
    // et `handleCopyLink` de `call.tsx` émettent tous deux `https://<serveur>/
    // <slug>` — donc aucun hôte n'est à récupérer ni à deviner : le serveur
    // par défaut est la seule information disponible, pas un pis-aller.
    return { route, guestServerUrl: DEFAULT_SERVER_URL };
  }

  // L'hôte du LIEN, pas le serveur par défaut : le lien dit sur quelle
  // instance la réunion se tient, et c'est la seule source qui le sache.
  return { route, guestServerUrl: `https://${host}` };
}

export type IncomingLink = {
  readonly path: string;
  // Vrai quand ce lien a LANCÉ l'application, faux quand elle tournait déjà.
  readonly initial: boolean;
};

/**
 * L'écran où mène un lien reçu du système, `null` pour rester où l'on est.
 *
 * Expo-router l'appelle AVANT de naviguer (`app/+native-intent.tsx`), et c'est
 * lui qui navigue, une fois. Naviguer nous-mêmes depuis la coque donnait deux
 * défauts, mesurés le 2026-12-29 : application fermée, la navigation partait
 * avant que les écrans existent et se perdait ; ouverte, expo-router posait en
 * plus dessous sa page « Unmatched Route », que Retour découvrait.
 */
export function redirectSystemPath({ path, initial }: IncomingLink): string | null {
  const accountServerUrl = getActiveAccount()?.instance.serverUrl ?? null;
  const target = resolveDeepLink(path, listKnownHosts(), accountServerUrl);
  // Tout le reste garde sa route, à commencer par le retour de la connexion.
  if (target === null) return path;
  if ('browserUrl' in target) {
    void openBrowserAsync(target.browserUrl);
    return initial ? '/' : null;
  }

  const { route, guestServerUrl } = target;
  // Avant la navigation : `prejoin.tsx` interroge le serveur dès son montage.
  const enter = (): void => {
    if (guestServerUrl !== null) startGuestSession(guestServerUrl);
  };
  const isDeferred = deferToCurrentMeeting(route, () => {
    enter();
    router.push(route);
  });
  if (isDeferred) return null;
  enter();
  return route;
}

/** Ouvre l'entrée d'une réunion depuis l'application, sauf à être déjà dans une. */
export function openEntry(route: string): void {
  const open = (): void => router.push(route);
  if (!deferToCurrentMeeting(route, open)) open();
}
