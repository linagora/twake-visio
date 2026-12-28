import { useRouter } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { Button, HelperText } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { startGuestSession } from 'src/auth/guest';
import { signIn } from 'src/auth/login';
import { DEFAULT_SERVER_URL, PRIVACY_POLICY_URL } from 'src/constants';
import { useLeaveCallback } from 'src/navigation/leaveCallback';
import { JoinSheet } from 'src/screens/joinSheet';
import { BrandTile } from 'src/ui/brandTile';
import { tokens } from 'src/ui/tokens';

export function WelcomeScreen(): React.ReactElement {
  const { t } = useTranslation();
  const router = useRouter();
  const leaveCallback = useLeaveCallback();
  const [joinOpen, setJoinOpen] = useState(false);
  // L'hôte visé par une session invité. Initialisé au serveur par défaut, et
  // modifiable depuis l'échappatoire « Changer » de la feuille — Décision 3 du
  // partenaire humain : à la différence de `home.tsx`, cet écran passe
  // `onHostChange`, donc la rangée de serveur s'y rend.
  const [host, setHost] = useState(() => new URL(DEFAULT_SERVER_URL).hostname);
  const [signInError, setSignInError] = useState<string | null>(null);

  const handleSignIn = async (): Promise<void> => {
    setSignInError(null);
    const result = await signIn(DEFAULT_SERVER_URL);
    if (result.ok) {
      router.replace('/home');
      return;
    }
    // Pas de « adresse de serveur invalide » ici, à la différence de `/server` :
    // personne n'a saisi d'adresse sur cet écran.
    setSignInError(
      t(result.error === 'unreachable' ? 'server.unreachable' : 'server.signInFailed'),
    );
    leaveCallback('/welcome');
  };

  const handleSignUp = (): void => {
    router.push('/server?register=1');
  };

  const handleOrgServer = (): void => {
    router.push('/server');
  };

  // Les encoches sont appliquées ICI, sur la racine QUI PEINT LE FOND : un
  // rembourrage est peint par la vue qui le porte, donc les deux bandes
  // prennent la couleur de l'écran au lieu du blanc de la vue système. C'était
  // le défaut de la coque, qui les appliquait sans fond. Voir `app/_layout.tsx`.
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.identity}>
        <BrandTile size="lg" testID="welcome-tile" />
        {/* Deux `Text` et non un : le mockup pose « Twake » en texte principal
            et « Visio » en vert de marque. Un seul nœud ne peut pas porter deux
            couleurs, et un `Text` imbriqué compliquerait la garde du spec. */}
        <View style={styles.titleRow}>
          <Text style={styles.title} testID="welcome-title">
            {t('welcome.title')}
          </Text>
          <Text style={[styles.title, styles.titleAccent]} testID="welcome-title-accent">
            {t('welcome.titleAccent')}
          </Text>
        </View>
        <Text style={styles.tagline} testID="welcome-tagline">
          {t('welcome.tagline')}
        </Text>
      </View>

      {/* Hiérarchie INVERSÉE par rapport à l'état d'origine, et délibérément :
          le mockup met « S'inscrire » en bouton plein et « Se connecter » en
          contour, l'application visant d'abord des personnes sans compte.
          Rien ne gardait ce choix — le spec d'origine n'assertait que la
          présence des trois boutons —, d'où les deux tests ajoutés. */}
      <View style={styles.actions}>
        {/* L'entrée invité vient EN TÊTE, au-dessus des trois actions de
            compte, et le filet la sépare d'elles.
            Décision de Michel-Marie le 2026-08-05, APRÈS l'avoir vue sur un
            Pixel : la veille elle était détachée SOUS les trois boutons, et
            l'écran réel a montré qu'elle s'y lisait comme une note de bas de
            page. Quelqu'un qui reçoit un lien n'a rien à faire des trois
            autres, et c'est lui qui arrive ici sans rien connaître de
            l'application. */}
        <Button
          mode="text"
          onPress={() => setJoinOpen(true)}
          testID="join-as-guest-btn"
          textColor={tokens.color.brandStrong}
        >
          {t('welcome.joinAsGuest')}
        </Button>
        <View style={styles.divider} />

        <Button
          buttonColor={tokens.color.brandStrong}
          mode="contained"
          onPress={handleSignUp}
          style={styles.button}
          testID="sign-up-btn"
          textColor={tokens.color.onBrand}
        >
          {t('welcome.signUp')}
        </Button>
        <Button
          mode="outlined"
          onPress={handleSignIn}
          style={styles.button}
          testID="sign-in-btn"
          textColor={tokens.color.brandStrong}
        >
          {t('welcome.signIn')}
        </Button>
        {signInError !== null ? (
          <HelperText style={styles.signInError} testID="sign-in-error" type="error">
            {signInError}
          </HelperText>
        ) : null}
        <Button
          mode="text"
          onPress={handleOrgServer}
          testID="org-server-btn"
          textColor={tokens.color.brandStrong}
        >
          {t('welcome.orgServer')}
        </Button>
        <Button
          accessibilityRole="link"
          compact
          mode="text"
          onPress={() => void openBrowserAsync(PRIVACY_POLICY_URL)}
          testID="privacy-btn"
          textColor={tokens.color.textSecondary}
        >
          {t('settings.privacyPolicy')}
        </Button>
      </View>

      {/* Décision 2 : cette entrée ne vit QUE sur l'accueil, jamais sur
          `/server` — `JoinSheet` n'est montée nulle part ailleurs.
          Décision 3 : le serveur par défaut est `DEFAULT_SERVER_URL`, avec
          l'échappatoire « Changer » de la feuille restant disponible — donc
          `onHostChange` EST fourni ici, à la différence de `home.tsx` qui ne
          le passe pas (une personne connectée n'a aucun serveur à choisir). */}
      <JoinSheet
        host={host}
        onHostChange={setHost}
        onJoinRoom={({ slug, host: chosen }) => {
          setJoinOpen(false);
          // `host` parle en NOM D'HÔTE (`meet.linagora.com`), `startGuestSession`
          // attend une URL COMPLÈTE : convertir ICI, à la frontière. Le
          // manquer laisserait une session invité dont le `serverUrl` est un
          // hôte nu, et tout appel réseau ultérieur construirait une URL
          // malformée en silence.
          startGuestSession(`https://${chosen}`);
          router.push(`/room/${slug}/prejoin`);
        }}
        onSheetDismiss={() => setJoinOpen(false)}
        testID="welcome-join-sheet"
        visible={joinOpen}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { gap: 12, paddingBottom: 34, paddingHorizontal: 22 },
  button: { borderRadius: 14 },
  // Le filet qui sépare l'entrée invité, au-dessus, des trois actions de
  // compte. DÉCORATIF — il ne porte aucune information nécessaire pour
  // identifier une commande — donc WCAG 1.4.11 ne s'applique pas.
  //
  // `fieldBorder` et NON `rowSeparator` : mesuré sur `appBackground`, le
  // premier donne 1,17:1 et le second 1,04:1. À 1,04 le trait n'existe pas à
  // l'œil, et la revue finale l'avait relevé — le détachement ne tenait alors
  // qu'à l'espacement. Michel-Marie a demandé « un petit liseré gris » qu'on
  // VOIE : 1,17 reste discret, mais il est là.
  divider: { backgroundColor: tokens.color.fieldBorder, height: 1 },
  identity: {
    alignItems: 'center',
    flex: 1,
    gap: 18,
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  root: { backgroundColor: tokens.color.appBackground, flex: 1 },
  signInError: { textAlign: 'center' },
  tagline: {
    color: tokens.color.textSecondary,
    fontFamily: tokens.font.medium,
    fontSize: 16,
    lineHeight: 23,
    textAlign: 'center',
  },
  title: {
    color: tokens.color.textPrimary,
    fontFamily: tokens.font.extraBold,
    fontSize: 30,
    letterSpacing: -0.6,
  },
  titleAccent: { color: tokens.color.brandStrong },
  titleRow: { flexDirection: 'row', gap: 8 },
});
