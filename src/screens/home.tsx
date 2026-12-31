import { openURL } from 'expo-linking';
import { useRouter } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import { getActiveAccount } from 'src/auth/accounts';
import type { CalendarEvent } from 'src/calendar/ics';
import { useUpcomingMeetings } from 'src/calendar/useUpcoming';
import { calendarEventUrl } from 'src/calendar/webCalendar';
import { DEFAULT_SERVER_URL } from 'src/constants';
import { agendaHosts, parseMeetingLink, serverOfLink } from 'src/navigation/deepLinks';
import { useAdministrableRooms } from 'src/rooms/useAdministrableRooms';
import { JoinSheet } from 'src/screens/joinSheet';
import { ActionCard } from 'src/ui/actionCard';
import { AppHeader } from 'src/ui/appHeader';
import { tokens } from 'src/ui/tokens';
import { UpcomingMeetings } from 'src/ui/upcomingMeetings';
import { UpcomingUnavailable } from 'src/ui/upcomingUnavailable';

const styles = StyleSheet.create({
  content: { gap: 12, padding: 18 },
  root: { backgroundColor: tokens.color.appBackground, flex: 1 },
});

// L'hôte à montrer dans la feuille « Rejoindre ». `new URL` GARDÉ, comme
// `agendaHosts` (`deepLinks.ts`) et `toSamePath` le font déjà : cet appel se
// produit à CHAQUE rendu de l'écran principal, pour une valeur que l'écran
// n'utilise même pas — `home.tsx` ne passe pas `onHostChange`, donc la rangée
// de serveur ne se rend pas ici.
//
// CE QUE CE GARDE-FOU ATTRAPE, exactement : sous Node — donc sous Jest — un
// `serverUrl` illisible fait JETER `new URL`, et sans lui tout l'accueil
// tomberait. Sur APPAREIL il ne jette pas : le `URL` de React Native rend une
// chaîne vide, et le repli n'est jamais atteint. Voir la section « Jest et
// l'application n'exécutent PAS le même `URL` » d'`AGENTS.md`. Le garde reste
// — il coûte trois lignes et couvre le cas où l'un des deux moteurs change —
// mais il ne faut pas lui prêter une protection qu'il n'exerce pas là où la
// personne se trouve.
//
// Le repli est le NOM D'HÔTE par défaut, pas la chaîne fautive : la feuille
// affiche un hôte, jamais un URL.
function hostLabel(serverUrl: string): string {
  try {
    return new URL(serverUrl).hostname;
  } catch {
    // Un simple retrait de schéma, PAS un second `new URL` : celui-là
    // demanderait à son tour un garde-fou, et un repli qui peut échouer n'en
    // est pas un.
    return DEFAULT_SERVER_URL.replace(/^https?:\/\//, '');
  }
}

/**
 * L'accueil : deux actions, et les prochaines visioconférences.
 *
 * **La liste « Mes réunions » a été retirée**, décision de Michel-Marie le
 * 2026-08-03. Elle servait `fetchMyRooms()`, les salons que le SERVEUR attribue
 * au compte — ce que l'onglet Historique ne remplace pas, lui qui liste les
 * salons ouverts depuis CET appareil. Les salons dont on est propriétaire sans
 * les avoir ouverts ici ne sont donc plus accessibles qu'à partir de leur lien.
 * `fetchMyRooms` reste dans `src/api/rooms.ts`, sans appelant, pour le jour où
 * on voudra les retrouver.
 */
export function HomeScreen(): React.ReactElement {
  const { t } = useTranslation();
  const router = useRouter();
  const [joinOpen, setJoinOpen] = useState(false);
  const [account] = useState(() => getActiveAccount());
  const upcoming = useUpcomingMeetings();

  // L'hôte de l'instance connectée, seul autorisé à fournir un salon depuis
  // l'agenda. Vide sans compte, ce qui referme la porte plutôt que de l'ouvrir.
  const allowedHosts = useMemo(
    () => (account === null ? [] : agendaHosts(account.instance.serverUrl)),
    [account],
  );

  // Le même analyseur que les liens profonds, mais PAS la même liste d'hôtes.
  // `listKnownHosts()` est l'allowlist de ce qui arrive du dehors, et elle ne
  // contient que deux instances de production : sur toute autre, « Rejoindre »
  // quitterait l'app. Trouvé par un test avant livraison.
  //
  // Ici l'évènement vient de l'agenda de la personne, sur SON instance : c'est
  // cet hôte-là qui fait autorité, et lui seul.
  const slugOf = (event: CalendarEvent): string | null =>
    parseMeetingLink(event.meetUrl, allowedHosts);
  const administrable = useAdministrableRooms(
    account,
    upcoming.status === 'ready' ? upcoming.events.flatMap((event) => slugOf(event) ?? []) : [],
  );

  // L'encart HAUT n'est PAS ici : il appartient à l'en-tête, seule surface qui
  // borde ce bord et qui porte sa propre couleur. Posé sur cette racine, la
  // bande d'état prenait le gris de la page sous un en-tête blanc.
  return (
    <View style={styles.root} testID="home-screen">
      <AppHeader
        onAvatarPress={() => router.push('/reglages')}
        testID="home-header"
        title={t('home.title')}
        userName={account?.displayName ?? ''}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {/* Les deux cartes du mockup. « Créer » pousse un écran, « Rejoindre »
            ouvre une feuille : le premier porte quatre champs dont les
            co-organisateurs, le second tient en une demi-hauteur. */}
        <ActionCard
          filled
          glyph="video-outline"
          onCardPress={() => router.push('/room/create')}
          subtitle={t('home.createSubtitle')}
          testID="home-create"
          title={t('home.createTitle')}
        />
        <ActionCard
          filled={false}
          glyph="login-variant"
          onCardPress={() => setJoinOpen(true)}
          subtitle={t('home.joinSubtitle')}
          testID="home-join"
          title={t('home.joinTitle')}
        />

        {/* Le panneau ne se rend pas tant que le calendrier n'a pas répondu, et
            pas du tout s'il ne répond jamais — voir `UpcomingState`. Une liste
            VIDE, elle, se rend : c'est la différence entre « rien de prévu » et
            « pas de calendrier », et les confondre ferait croire l'application
            cassée à qui n'a pas de réunion aujourd'hui. */}
        {/* L'écran ne se TAIT plus quand l'agenda manque. Il se taisait en
            production — un agenda absent était alors indiscernable d'un agenda
            vide — et parlait en développement une langue de développeur :
            « agenda indisponible — jeton: no-session ».
            Le détail technique n'est pas perdu pour autant : il descend sous la
            phrase, en développement seulement. */}
        {upcoming.status === 'unavailable' ? (
          <UpcomingUnavailable
            cause={upcoming.cause}
            onSignIn={() => router.push('/welcome')}
            testID="upcoming-unavailable"
          />
        ) : null}

        {upcoming.status === 'ready' ? (
          <UpcomingMeetings
            events={upcoming.events}
            now={upcoming.now}
            serverOf={(event) => (slugOf(event) === null ? serverOfLink(event.meetUrl) : null)}
            coOrganizersAction={(event) => {
              const slug = slugOf(event);
              if (slug === null || !administrable.has(slug)) return null;
              return () =>
                router.push({
                  pathname: '/room/[slug]/co-organizers',
                  params: { slug, title: event.summary },
                });
            }}
            onJoin={(event) => {
              const slug = slugOf(event);
              if (slug !== null) {
                router.push(`/room/${slug}/prejoin`);
                return;
              }
              // Teams, Zoom, une autre instance : le système choisit entre l'app
              // du service, si elle est installée, et le navigateur.
              // `openBrowserAsync` imposerait un onglet interne sur iPhone.
              void openURL(event.meetUrl);
            }}
            onOpenEvent={(event) => {
              // L'agenda WEB, dans un onglet du système : la fiche complète
              // d'un évènement — invités, description, pièces jointes — n'a
              // aucun équivalent dans cette application, et n'a pas à en
              // avoir. `openBrowserAsync` garde la personne dans l'app et
              // partage les cookies du navigateur, donc la session SSO déjà
              // ouverte y vaut.
              if (account === null) return;
              const url = calendarEventUrl(account.instance.serverUrl, event.uid);
              // `null` quand l'hôte ne se déduit pas : mieux vaut ne rien
              // ouvrir qu'ouvrir une page d'erreur.
              if (url !== null) void openBrowserAsync(url);
            }}
          />
        ) : null}
      </ScrollView>

      {/* Pas d'`onHostChange` : une personne connectée n'a aucun serveur à
          choisir, celui de son compte est le seul qui vaille. La rangée de
          serveur de la feuille ne se rend donc pas ici — c'est le cas invité,
          hors de cet écran, qui la fait apparaître. */}
      <JoinSheet
        host={hostLabel(account?.instance.serverUrl ?? DEFAULT_SERVER_URL)}
        onJoinRoom={({ slug }) => {
          setJoinOpen(false);
          router.push(`/room/${slug}/prejoin`);
        }}
        onSheetDismiss={() => setJoinOpen(false)}
        testID="home-join-sheet"
        visible={joinOpen}
      />
    </View>
  );
}
