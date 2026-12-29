import * as Notifications from 'expo-notifications';
import i18next from 'i18next';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { runReminderSync } from 'src/notifications/job';
import { prejoinRoute, slugFromResponse } from 'src/notifications/response';
import { registerCategory } from 'src/notifications/schedule';

type Navigate = (route: string) => void;

/**
 * Branche les rappels sur le cycle de vie de l'application.
 *
 * Monté une seule fois, à la racine, pour la même raison que `useSessionGuard`
 * l'est : c'est la seule surface qui survit à toute navigation. Une réponse de
 * notification peut arriver alors que n'importe quel écran est affiché, ou
 * qu'aucun ne l'est encore.
 *
 * `ready` dit que les traductions sont chargées ET que la pile d'écrans est
 * montée. Le bouton « Rejoindre » attend les premières, l'ouverture d'une
 * réunion attend la seconde. Le gestionnaire de notification, lui, s'installe
 * immédiatement.
 */
export function useReminders(navigate: Navigate, ready: boolean): void {
  useEffect(() => {
    // La catégorie porte le bouton « Rejoindre ». Reposée à chaque démarrage
    // plutôt qu'une fois pour toutes : son libellé est TRADUIT, et changer de
    // langue doit changer le bouton. iOS garde la dernière déclaration.
    //
    // ATTENDRE L'I18N N'EST PAS UNE PRÉCAUTION, C'EST LA CORRECTION D'UN
    // DÉFAUT LIVRÉ. `initI18n()` est asynchrone : sans cette garde,
    // `i18next.t()` rendait `undefined` — mesuré le 2026-08-05 — et le module
    // natif refusait la catégorie entière :
    //
    //   Value for field 'buttonTitle' is required, got nil
    //
    // Le rejet n'était pas le pire. Sans catégorie, le bouton « Rejoindre » du
    // rappel n'apparaît JAMAIS, et l'en-tête de `schedule.ts` dit précisément
    // que cela se produit « sans erreur, sans avertissement » : en production
    // il n'y a pas de bandeau rouge pour le signaler, juste un rappel muet.
    if (!ready) return;
    void registerCategory(i18next.t('notifications.joinAction'));
  }, [ready]);

  useEffect(() => {
    // Une notification qui arrive pendant que l'application est ouverte doit
    // rester visible : sans ce gestionnaire, iOS l'avale silencieusement, et le
    // rappel n'existe que pour qui a fermé l'application.
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  }, []);

  useEffect(() => {
    // Naviguer avant que la pile soit montée fait recréer la coque par
    // expo-router. Elle relisait alors la même réponse et naviguait encore,
    // sans fin : écran blanc quand on touchait un rappel application fermée,
    // mesuré le 2026-12-29. Rien ne se perd à attendre, le système garde la
    // dernière réponse.
    if (!ready) return undefined;

    const open = (response: Notifications.NotificationResponse): void => {
      const slug = slugFromResponse(
        response.actionIdentifier,
        response.notification.request.content.data,
        Notifications.DEFAULT_ACTION_IDENTIFIER,
      );
      if (slug === null) return;
      // Le système la garde tant que le processus vit : rouverte par son icône,
      // l'application retournait à la réunion de l'ancien rappel.
      Notifications.clearLastNotificationResponse();
      navigate(prejoinRoute(slug));
    };

    // La réponse qui a RÉVEILLÉ l'application depuis un état arrêté n'est pas
    // délivrée à l'écouteur : elle est passée avant qu'il n'existe. C'est le
    // cas le plus fréquent pour un rappel, et l'oublier donnerait un bouton qui
    // marche seulement quand l'application tournait déjà.
    void Notifications.getLastNotificationResponseAsync().then((last) => {
      if (last !== null) open(last);
    });

    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => subscription.remove();
  }, [navigate, ready]);

  useEffect(() => {
    // Reprogrammer au RETOUR au premier plan, et non sur une minuterie : c'est
    // le moment où l'agenda a le plus de chances d'avoir changé sans qu'on
    // l'ait su, et c'est gratuit quand rien n'a bougé.
    void runReminderSync();

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void runReminderSync();
    });
    return () => subscription.remove();
  }, []);
}
