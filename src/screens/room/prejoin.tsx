import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { openBrowserAsync } from 'expo-web-browser';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RTCView } from '@livekit/react-native-webrtc';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ActivityIndicator, Button } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isRoomCode } from 'src/api/roomCode';
import { fetchRoom, joinRoom, type JoinOutcome } from 'src/api/rooms';
import type { ApiError, ApiResult } from 'src/api/types';
import { endGuestSession, rememberGuestName } from 'src/auth/guest';
import { getVisitor, visitorName } from 'src/auth/visitor';
import { computeEntryQuery } from 'src/call/entryChoices';
import { stashRoomAccess } from 'src/call/pendingAccess';
import type { Room } from 'src/call/types';
import { useCameraPreview } from 'src/call/cameraPreview';
import { TERMS_OF_USE_URL } from 'src/constants';
import { rememberVisit } from 'src/rooms/journal';
import { getRoomLabel } from 'src/rooms/titles';
import {
  applyEffect,
  areEffectsSupported,
  readEffect,
  useEffectCameraPreview,
  type BackgroundEffect,
} from 'src/call/backgroundEffect';
import { AudioOutputSheet } from 'src/screens/room/audioOutputControl';
import { EffectsSheet } from 'src/screens/room/effectsSheet';
import { MissingRoom } from 'src/screens/room/missingRoom';
import { useAudioOutput } from 'src/screens/room/useAudioOutput';
import { InitialsAvatar } from 'src/ui/initialsAvatar';
import { readPreferences } from 'src/settings/preferences';
import { tokens } from 'src/ui/tokens';

// L'écran est SOMBRE, comme l'appel — pas clair comme la coque. `makeTheme`
// rendant toujours le thème clair depuis le Lot 1, tout `Text` posé ici DOIT
// porter une couleur explicite, faute de quoi Paper le rend en quasi-noir sur
// du quasi-noir. C'est la règle d'`AGENTS.md`, et elle est certaine ici, plus
// seulement probable.
const BACK_SURFACE = 'rgba(255, 255, 255, 0.08)';
const CONTROL_SURFACE = 'rgba(255, 255, 255, 0.1)';
const NAME_SURFACE = 'rgba(255, 255, 255, 0.07)';
const FOOTER_PADDING = 18;
const CONTROL_SIZE = 54;
const BAR_BOTTOM = 16;
const PREVIEW_GAP = 12;
// Cet écran ne défile pas. iOS sait tripler les textes : le pied prendrait alors
// toute la hauteur, et l'aperçu disparaîtrait avec les commandes qu'il porte.
const MAX_TEXT_SCALE = 2;

const styles = StyleSheet.create({
  back: {
    alignItems: 'center',
    backgroundColor: BACK_SURFACE,
    borderRadius: 12,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  bar: {
    bottom: BAR_BOTTOM,
    flexDirection: 'row',
    // 28 entre les GROUPES, 12 à l'intérieur : c'est ce rapport qui fait lire
    // deux blocs plutôt que quatre boutons. Un écart identique partout et le
    // regroupement ne se voit pas ; trop grand, la rangée se disloque.
    gap: 28,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
  },
  group: { flexDirection: 'row', gap: 12 },
  control: {
    alignItems: 'center',
    backgroundColor: CONTROL_SURFACE,
    borderRadius: CONTROL_SIZE / 2,
    height: CONTROL_SIZE,
    justifyContent: 'center',
    width: CONTROL_SIZE,
  },
  controlOff: { backgroundColor: tokens.color.danger },
  errorRoot: {
    backgroundColor: tokens.color.backgroundDark,
    flex: 1,
    gap: tokens.spacing.md,
    justifyContent: 'center',
    padding: tokens.spacing.md,
  },
  errorText: { color: tokens.color.textDark, fontFamily: tokens.font.bold, fontSize: 16 },
  footer: { gap: 12, padding: FOOTER_PADDING },
  header: { alignItems: 'center', flexDirection: 'row', gap: 12, padding: 18 },
  join: { borderRadius: 16 },
  joinError: {
    color: tokens.color.textDark,
    fontFamily: tokens.font.semiBold,
    fontSize: 13,
    textAlign: 'center',
  },
  nameCard: { backgroundColor: NAME_SURFACE, borderRadius: 14, gap: 4, padding: 14 },
  nameLabel: {
    color: tokens.color.muted,
    fontFamily: tokens.font.bold,
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  // Mêmes graisse et taille que `nameValue`, qu'il remplace pour un invité :
  // c'est la même ligne, éditable ou non, et elle ne doit pas sauter d'une
  // taille à l'autre selon qui regarde l'écran.
  nameInput: { color: tokens.color.textDark, fontFamily: tokens.font.bold, fontSize: 15 },
  nameValue: { color: tokens.color.textDark, fontFamily: tokens.font.bold, fontSize: 15 },
  preview: {
    backgroundColor: tokens.color.surfaceDark,
    borderRadius: 22,
    flex: 1,
    marginHorizontal: 18,
    overflow: 'hidden',
  },
  previewIdle: {
    alignItems: 'center',
    flex: 1,
    gap: PREVIEW_GAP,
    justifyContent: 'center',
    // `bar` est posée par-dessus : la place qu'elle prend n'est pas au libellé.
    paddingBottom: BAR_BOTTOM + CONTROL_SIZE + PREVIEW_GAP,
    paddingHorizontal: tokens.spacing.lg,
  },
  previewLabel: {
    // Pas `muted` : 3,9:1 sur ce fond, et ce libellé dit parfois quoi faire.
    color: tokens.color.textDark,
    fontFamily: tokens.font.semiBold,
    fontSize: 13,
    textAlign: 'center',
  },
  root: { backgroundColor: tokens.color.backgroundDark, flex: 1 },
  // `flexShrink` : sans lui, un intitulé long sort de l'écran au lieu de se
  // tronquer. Même raison que le titre de `callHeader.tsx`.
  roomName: {
    color: tokens.color.textDark,
    flexShrink: 1,
    fontFamily: tokens.font.extraBold,
    fontSize: 16,
  },
  terms: {
    color: tokens.color.textDark,
    fontFamily: tokens.font.medium,
    fontSize: 12.5,
    textAlign: 'center',
    textDecorationLine: 'underline',
  },
  video: { flex: 1 },
});

// Les seules raisons que cet écran sait dire, à la lecture du salon comme à la
// demande d'entrée. La salle d'attente n'y figure pas : ce n'est pas un échec,
// c'est l'une des deux issues normales de `joinRoom`.
type MessageKey =
  | 'error.network'
  | 'error.unauthorized'
  | 'error.forbidden'
  | 'error.notFound'
  | 'error.roomDeleted'
  | 'error.serverTooOld'
  | 'error.serverError';

function toPrejoinMessage(error: ApiError): MessageKey {
  switch (error.kind) {
    case 'unauthorized':
      return 'error.unauthorized';
    case 'forbidden':
      return 'error.forbidden';
    case 'not-found':
      return 'error.notFound';
    case 'gone':
      return 'error.roomDeleted';
    // La route manque, pas la réunion : la dire « introuvable » enverrait
    // chercher un lien qui est peut-être juste.
    case 'missing-route':
      return 'error.serverTooOld';
    case 'server':
      return 'error.serverError';
    default:
      return 'error.network';
  }
}

export function PrejoinScreen(): React.ReactElement {
  const { t } = useTranslation();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const [room, setRoom] = useState<Room | null>(null);
  // Lu une fois : qui frappe à la porte ne change pas pendant qu'on regarde cet
  // écran — compte ou invité, la même garantie que l'ancien `account`.
  const [visitor] = useState(() => getVisitor());
  // Le nom que CET écran affiche et que les autres verront. Pour un compte,
  // c'est une valeur figée, celle du profil ; pour un invité, `setName` la
  // fait bouger à chaque frappe — voir l'encart « VOTRE NOM » plus bas, seul
  // endroit qui la modifie.
  const [name, setName] = useState(() => (visitor === null ? '' : visitorName(visitor)));
  // La raison du refus, quand il y en a une. `null` tant qu'on attend : les
  // deux ensemble donnent les trois états de cet écran — on attend, le salon
  // est lu, on est refusé — là où `room` seul n'en distinguait que deux et
  // laissait le troisième se confondre avec l'attente.
  //
  // Sans visiteur — ni compte ni session invité —, il n'y a personne au nom de
  // qui lire le salon : l'état de DÉPART le dit, comme le font l'état de départ
  // de `lobby.tsx` et celui de `call.tsx`. Le poser depuis l'effet appellerait
  // `setState` de façon synchrone, ce que `react-hooks/set-state-in-effect`
  // refuse.
  //
  // Ce garde-fou manquait ICI, et c'est l'écran qui donne son nom au défaut :
  // l'effet sortait sans rien poser, le salon restait nul, et le rendu tombait
  // sur l'`ActivityIndicator` du bas — le sablier éternel que tout ce lot dit
  // refermer.
  const [failure, setFailure] = useState<MessageKey | null>(() =>
    visitor === null ? 'error.unauthorized' : null,
  );
  // La raison d'un échec de la demande d'ENTRÉE, distincte de `failure`, qui
  // dit pourquoi le salon n'a pas pu être lu. Celle-ci s'affiche sous le
  // bouton, et le pré-join reste là avec les choix de la personne : l'écran
  // d'erreur n'a qu'une sortie, qui pour un invité referme la session, donc un
  // simple trou de réseau lui ferait tout recommencer.
  const [joinFailure, setJoinFailure] = useState<MessageKey | null>(null);
  // Les deux interrupteurs portent l'état *coupé* et non l'état actif : leurs
  // libellés sont « Caméra désactivée » et « Micro coupé ». Un interrupteur
  // dont la position haute contredit son libellé se lit à l'envers.
  //
  // La valeur de départ vient des Réglages, lue une seule fois au montage : la
  // relire à chaque rendu écraserait ce que la personne vient de basculer ici.
  const [cameraOff, setCameraOff] = useState(() => readPreferences().cameraOffOnJoin);
  const [micOff, setMicOff] = useState(() => readPreferences().micOffOnJoin);
  // L'aperçu suit la bascule caméra : la couper relâche la caméra, la rallumer
  // la réacquiert. Le module possède ce cycle, y compris le flux qui arrive
  // après le démontage.
  // DEUX aperçus, et un seul est monté à la fois.
  //
  // Là où le natif existe, la caméra passe par le décorateur d'effets — c'est
  // la seule façon de VOIR le flou avant d'entrer. Ailleurs, on garde la voie
  // `getUserMedia` d'origine.
  //
  // Les deux crochets sont appelés inconditionnellement, jamais dans un `if` :
  // `react-hooks/rules-of-hooks` l'exige, et c'est le drapeau `enabled` qui
  // décide lequel acquiert réellement une caméra.
  const effectsOn = areEffectsSupported();
  // Une caméra qui ne s'ouvre pas se coupe : l'interrupteur dit vrai, et l'on
  // entre sans image au lieu d'échouer en séance.
  const [isCameraUnavailable, setIsCameraUnavailable] = useState(false);
  const handleCameraUnavailable = useCallback((): void => {
    setIsCameraUnavailable(true);
    setCameraOff(true);
  }, []);
  const plainPreviewUrl = useCameraPreview(!cameraOff && !effectsOn, handleCameraUnavailable);
  const effectPreviewUrl = useEffectCameraPreview(!cameraOff && effectsOn, handleCameraUnavailable);
  const previewUrl = effectsOn ? effectPreviewUrl : plainPreviewUrl;

  const handleCameraSwitch = (): void => {
    setIsCameraUnavailable(false);
    setCameraOff((previous) => !previous);
  };

  const getCameraLabel = (): string => {
    if (isCameraUnavailable) return t('call.cameraUnavailable');
    return cameraOff ? t('prejoin.cameraOff') : t('prejoin.cameraPreview');
  };

  // L'effet choisi AVANT d'entrer. Il est appliqué au natif dès la sélection,
  // donc l'aperçu au-dessus le montre — c'est le seul aperçu qui vaille, les
  // vignettes du panneau ne sont que des numéros.
  const [effect, setEffect] = useState<BackgroundEffect>(readEffect);
  const [effectsOpen, setEffectsOpen] = useState(false);

  // Cet écran n'a pas de Snackbar : un échec de routage y serait muet. Le
  // signaler demanderait une surface que le pré-join n'a pas, et l'inventer
  // pour un cas que personne n'a rencontré serait prématuré — la feuille, elle,
  // montre l'appareil CONSTATÉ, donc un routage refusé se voit à la coche qui
  // ne bouge pas.
  const audio = useAudioOutput(() => undefined);

  const handleEffectSelect = (next: BackgroundEffect): void => {
    setEffect(next);
    applyEffect(next);
  };

  useEffect(() => {
    const currentVisitor = getVisitor();
    if (currentVisitor === null || slug === undefined) return;

    // L'existence du salon et son nom, rien d'autre : entrer d'emblée ou passer
    // par la salle d'attente, c'est « Rejoindre » qui l'apprend. Un salon qui
    // exige une attente se lit donc comme un autre, et le pré-join reste là.
    fetchRoom(currentVisitor, slug)
      .then((result) => {
        if (result.ok) {
          setRoom(result.value);
          return;
        }
        // Sans salon lu, il n'y a rien à rejoindre : l'échec prend la place du
        // pré-join, avec sa raison et une sortie. Le cas mesuré sur appareil
        // est une session expirée, qui rend `unauthorized`.
        setFailure(toPrejoinMessage(result.error));
      })
      .catch(() => setFailure('error.network'));
  }, [slug]);

  // La garde du second appui. Une REF et non un état : pendant la demande,
  // rien ne s'affiche autrement — ni `disabled`, interdit sur cet écran, ni
  // sablier —, donc il n'y a rien à rendre de nouveau ; il suffit que le
  // second appui trouve le drapeau levé. Elle ne retombe que sur un échec, la
  // seule issue qui laisse le bouton à l'écran.
  const joiningRef = useRef(false);

  // Levé dès que la personne quitte l'écran, par l'une de ses sorties ou par un
  // démontage qui n'y passe pas. Une réponse arrivée APRÈS ne fait plus rien :
  // sans cela, une admission tardive remplacerait par la séance l'écran où la
  // personne est retournée.
  const leftRef = useRef(false);
  useEffect(() => {
    leftRef.current = false;
    return () => {
      leftRef.current = true;
    };
  }, []);

  // Asynchrone, mais lié au bouton par `() => void handleJoin()` : le bouton
  // n'a que faire de la promesse, et `fireEvent.press` de RNTL 14, lui, la
  // rend (`fire-event.js`). Un test qui l'attend attendrait alors la RÉPONSE,
  // et ne verrait plus la demande en vol — ni le double appui, ni la sortie
  // qui la précède.
  const handleJoin = async (): Promise<void> => {
    if (joiningRef.current) return;
    // Pour le typage seulement : le bouton n'est rendu qu'une fois le salon lu,
    // et le salon n'est lu qu'au nom d'un visiteur, sur la route d'un salon.
    // Aucun test ne peut distinguer cette branche.
    if (visitor === null || room === null || slug === undefined) return;
    joiningRef.current = true;
    setJoinFailure(null);
    const query = computeEntryQuery({ camera: cameraOff ? '0' : '1', mic: micOff ? '0' : '1' });
    // Le journal de l'onglet Historique s'écrit ICI et non à l'entrée en
    // séance : `call.tsx` est disputé par quatorze branches, et rejoindre est
    // le dernier geste dont ce lot est certain. On enregistre l'entrée seule —
    // la durée exigerait un point d'accroche à la FIN de l'appel.
    // Le nom que CET écran affiche, pas un autre : c'est celui que la personne
    // vient de lire, donc celui qu'elle reconnaîtra dans l'historique.
    //
    // Un invité n'a PAS d'historique : rien ne l'authentifie d'une visite à
    // l'autre, donc aucun compte ne pourrait jamais relire une ligne écrite
    // ici. Il mémorise son nom pour la PROCHAINE fois à la place.
    //
    // DÉTOURÉ à l'écriture : le bouton qui déclenche ce geste se rend sur
    // `name.trim()`, mais c'est `name` brut qui partait dans le magasin. Or la
    // salle d'attente le relit de là pour l'envoyer avec sa demande d'entrée, et
    // le pré-join suivant pour se pré-remplir. (`joinRoom` détoure de son côté
    // le nom qu'il envoie, celui que les autres liront sur la vignette.)
    if (visitor.kind === 'guest') {
      rememberGuestName(name.trim());
    } else {
      rememberVisit(slug, getRoomLabel(room), Date.now());
    }

    let result: ApiResult<JoinOutcome>;
    try {
      result = await joinRoom(visitor, slug, name);
    } catch {
      // L'autre forme d'échec, une promesse rejetée : sans ce rattrapage,
      // l'appui resterait sans effet visible, ce qui se lit comme un bouton mort.
      result = { ok: false, error: { kind: 'network' } };
    }
    if (leftRef.current) return;

    if (!result.ok) {
      joiningRef.current = false;
      setJoinFailure(toPrejoinMessage(result.error));
      return;
    }
    if (result.value.kind === 'lobby') {
      router.replace(`/room/${slug}/lobby${query}`);
      return;
    }
    // La séance ne demande rien au serveur : ce jeton est le seul qu'elle
    // aura, et elle le prend dans ce magasin, une seule fois.
    stashRoomAccess(slug, result.value.access);
    router.replace(`/room/${slug}/call${query}`);
  };

  // Les DEUX sorties de cet écran — le chevron de l'en-tête et le bouton de
  // l'écran d'erreur — et la même règle que `handleLeave` dans `call.tsx` et
  // dans `lobby.tsx` : la session invité se referme AVANT la navigation, et
  // un invité repart vers `/welcome`, jamais vers `/home`.
  //
  // C'est ici que le manque coûtait le plus cher : le pré-join est le PREMIER
  // écran qu'un invité atteint, et le seul qu'il atteigne quand le code est
  // faux. On le déposait alors sur l'accueil authentifié — un nom vide, une
  // carte « Nouvelle réunion » qui rendra 401, un Historique qui n'est pas le
  // sien, un onglet Réglages qui propose de se déconnecter — pendant que la
  // session invité restait ouverte dans MMKV.
  //
  // `getVisitor()` relu plutôt que le `visitor` du montage, pour que les trois
  // écrans portent la même forme et se retrouvent d'un `grep`.
  const handleExit = (): void => {
    leftRef.current = true;
    const current = getVisitor();
    if (current?.kind === 'guest') endGuestSession();
    router.dismissTo(current?.kind === 'guest' ? '/welcome' : '/home');
  };

  const handleRoomReady = (created: Room): void => {
    setRoom(created);
    setFailure(null);
  };

  // Les encoches sont appliquées ICI, sur la racine QUI PEINT LE FOND : un
  // rembourrage est peint par la vue qui le porte, donc les deux bandes
  // prennent la couleur de l'écran au lieu du blanc de la vue système. C'était
  // le défaut de la coque, qui les appliquait sans fond. Voir `app/_layout.tsx`.
  //
  // Un littéral de style est INÉVITABLE ici, à l'inverse de la règle du dépôt :
  // `StyleSheet.create` fige ses valeurs au chargement du module, et une
  // encoche n'est connue qu'à l'exécution. Le reste du style vient bien de la
  // feuille.
  const insets = useSafeAreaInsets();
  // Seul un compte peut créer la réunion qui manque, et seulement sous un code
  // que le client web accepte : toute autre adresse y resterait injoignable. Le
  // serveur et le site lisent les codes en minuscules, un lien peut en avoir
  // d'autres.
  const code = slug?.toLowerCase();
  if (
    failure === 'error.notFound' &&
    visitor?.kind === 'account' &&
    code !== undefined &&
    isRoomCode(code)
  ) {
    return (
      <MissingRoom
        account={visitor.account}
        code={code}
        onExit={handleExit}
        onRoomReady={handleRoomReady}
      />
    );
  }

  // L'échec passe AVANT l'attente : un échec à la lecture laisse
  // `room === null`, et tester l'attente d'abord rendrait le sablier pour
  // toujours, ce qui est exactement le défaut corrigé ici.
  if (failure !== null) {
    return (
      <View style={[styles.errorRoot, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <StatusBar style="light" />
        <Text style={styles.errorText} testID="prejoin-error">
          {t(failure)}
        </Text>
        {/* Même raison que `error-leave-btn` et `connecting-leave-btn` de
            `call.tsx` : l'en-tête est masqué par le Stack, donc sans ce bouton
            l'écran est un cul-de-sac dont on ne sort qu'en tuant
            l'application. */}
        <Button mode="contained" testID="prejoin-leave-btn" onPress={handleExit}>
          {t('call.leave')}
        </Button>
      </View>
    );
  }

  if (room === null) return <ActivityIndicator testID="prejoin-loading" />;

  return (
    // Le champ du nom borde le bas : sans ce rembourrage, un invité le tape
    // sous le clavier. L'encart du bas est porté par le pied d'écran, comme il
    // l'est par la barre dans `call.tsx`, d'où `-insets.bottom`.
    <KeyboardAvoidingView
      behavior="padding"
      keyboardVerticalOffset={-insets.bottom}
      style={[styles.root, { paddingTop: insets.top }]}
      testID="prejoin-root"
    >
      <StatusBar style="light" />
      <View style={styles.header}>
        <Pressable
          accessibilityLabel={t('prejoin.back')}
          onPress={handleExit}
          style={styles.back}
          testID="prejoin-back-btn"
        >
          <MaterialCommunityIcons color={tokens.color.textDark} name="chevron-left" size={20} />
        </Pressable>
        <Text
          maxFontSizeMultiplier={MAX_TEXT_SCALE}
          numberOfLines={1}
          style={styles.roomName}
          testID="prejoin-room-name"
        >
          {getRoomLabel(room)}
        </Text>
      </View>

      <View style={styles.preview} testID="prejoin-preview">
        {previewUrl === null ? (
          // Trois raisons de n'avoir pas d'image — caméra coupée, acquisition en
          // cours, permission refusée — et une seule chose à montrer : qui l'on
          // est. L'avatar vaut mieux qu'un rectangle noir, qui se lit comme une
          // panne.
          <View style={styles.previewIdle} testID="prejoin-preview-idle">
            <InitialsAvatar name={name} size="lg" testID="prejoin-avatar" />
            <Text
              maxFontSizeMultiplier={MAX_TEXT_SCALE}
              style={styles.previewLabel}
              testID="prejoin-camera-label"
            >
              {getCameraLabel()}
            </Text>
          </View>
        ) : (
          // `mirror` n'est pas décoratif : la caméra frontale rend une image
          // inversée, et sans miroir on se voit comme les autres nous voient —
          // déroutant au moment de vérifier son cadrage.
          <RTCView mirror objectFit="cover" streamURL={previewUrl} style={styles.video} />
        )}

        {/* DEUX groupes, séparés par un écart plus large que celui qui sépare
            deux boutons d'un même groupe : le son à gauche, l'image à droite.
            L'ordre d'avant les entrelaçait — micro, caméra, effets, son — et
            rien ne disait que le dernier bouton commandait la même chose que le
            premier. Demande du propriétaire, faite en regardant la rangée. */}
        <View style={styles.bar}>
          <View style={styles.group}>
            <Pressable
              accessibilityLabel={t('call.muted')}
              accessibilityRole="switch"
              accessibilityState={{ checked: micOff }}
              onPress={() => setMicOff((previous) => !previous)}
              style={[styles.control, micOff ? styles.controlOff : null]}
              testID="mic-switch"
            >
              <MaterialCommunityIcons
                color={tokens.color.textDark}
                name={micOff ? 'microphone-off' : 'microphone'}
                size={24}
              />
            </Pressable>
            <Pressable
              accessibilityLabel={t('call.audioOutput')}
              accessibilityRole="button"
              onPress={audio.onOpen}
              style={styles.control}
              testID="prejoin-audio-btn"
            >
              <MaterialCommunityIcons color={tokens.color.textDark} name="volume-high" size={20} />
            </Pressable>
          </View>

          <View style={styles.group}>
            <Pressable
              accessibilityLabel={t('prejoin.cameraOff')}
              accessibilityRole="switch"
              accessibilityState={{ checked: cameraOff }}
              onPress={handleCameraSwitch}
              style={[styles.control, cameraOff ? styles.controlOff : null]}
              testID="camera-switch"
            >
              <MaterialCommunityIcons
                color={tokens.color.textDark}
                name={cameraOff ? 'video-off' : 'video'}
                size={24}
              />
            </Pressable>
            {/* Masqué là où le natif n'existe pas : une commande qu'on ne peut
                pas honorer coûte plus cher que son absence. Cette garde a SAUTÉ
                en regroupant les boutons, et rien ne l'a dit : aucun test ne la
                couvrait. */}
            {effectsOn ? (
              <Pressable
                accessibilityLabel={t('effects.open')}
                accessibilityRole="button"
                onPress={() => setEffectsOpen(true)}
                style={styles.control}
                testID="prejoin-effects-btn"
              >
                <MaterialCommunityIcons color={tokens.color.textDark} name="blur" size={20} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>

      <AudioOutputSheet
        visible={audio.open}
        onDismiss={audio.onDismiss}
        mode={audio.mode}
        outputs={audio.outputs}
        chosen={audio.chosen}
        devices={audio.devices}
        currentDeviceId={audio.currentDeviceId}
        manual={audio.manual}
        onSelect={audio.onSelect}
        onSelectDevice={audio.onSelectDevice}
        onAutomatic={audio.onAutomatic}
      />

      <EffectsSheet
        current={effect}
        onEffectSelect={handleEffectSelect}
        onSheetDismiss={() => setEffectsOpen(false)}
        testID="prejoin-effects"
        visible={effectsOpen}
      />

      <View
        style={[styles.footer, { paddingBottom: FOOTER_PADDING + insets.bottom }]}
        testID="prejoin-footer"
      >
        <View style={styles.nameCard}>
          <Text
            maxFontSizeMultiplier={MAX_TEXT_SCALE}
            style={styles.nameLabel}
            testID="prejoin-name-label"
          >
            {t('prejoin.yourName')}
          </Text>
          {/* Un invité choisit ce que les autres liront ; un compte le porte
              déjà, figé, dans son profil — rien à saisir de plus.

              Borné à 50, comme le champ du nom du client web ; meet en
              accepterait 255. */}
          {visitor?.kind === 'guest' ? (
            <TextInput
              maxFontSizeMultiplier={MAX_TEXT_SCALE}
              maxLength={50}
              onChangeText={setName}
              placeholder={t('prejoin.yourNamePrompt')}
              placeholderTextColor={tokens.color.muted}
              style={styles.nameInput}
              testID="prejoin-name-input"
              value={name}
            />
          ) : (
            <Text
              maxFontSizeMultiplier={MAX_TEXT_SCALE}
              numberOfLines={1}
              style={styles.nameValue}
              testID="prejoin-name"
            >
              {name}
            </Text>
          )}
        </View>
        {/* Masqué, jamais grisé : un bouton `disabled` de Paper retombe sur
            `onSurfaceDisabled`, un quasi-noir qu'aucune couleur explicite ne
            rattrape sur cet écran sombre — la règle d'AGENTS.md. Un invité
            sans nom n'a donc AUCUN bouton à regarder, plutôt qu'un bouton
            mort.

            La garde ne vaut QUE pour un invité, et c'est tout son sujet : lui
            seul dispose du champ qui le sortirait de là. Écrite pour tout
            visiteur, elle transformait un nom vide en cul-de-sac sur le
            chemin AUTHENTIFIÉ — sans bouton pour entrer, et sans champ pour se
            nommer. Et un compte peut parfaitement porter un nom vide :
            `users.ts:22` calcule `full_name ?? short_name ?? email`, or `??`
            ne rattrape pas `""`, et un utilisateur Django sans prénom ni nom a
            justement un `full_name` vide. */}
        {visitor?.kind !== 'guest' || name.trim().length > 0 ? (
          <Button
            buttonColor={tokens.color.brandStrong}
            maxFontSizeMultiplier={MAX_TEXT_SCALE}
            mode="contained"
            onPress={() => void handleJoin()}
            style={styles.join}
            testID="join-call-btn"
            textColor={tokens.color.onBrand}
          >
            {t('prejoin.join')}
          </Button>
        ) : null}
        {joinFailure === null ? null : (
          <Text
            maxFontSizeMultiplier={MAX_TEXT_SCALE}
            style={styles.joinError}
            testID="prejoin-join-error"
          >
            {t(joinFailure)}
          </Text>
        )}
        {/* Ici plutôt qu'à l'accueil : un compte déjà connecté et un invité
            arrivé par un lien ne passent pas par l'accueil, tous passent ici. */}
        <Pressable
          accessibilityRole="link"
          hitSlop={12}
          onPress={() => void openBrowserAsync(TERMS_OF_USE_URL)}
          testID="prejoin-terms-btn"
        >
          <Text maxFontSizeMultiplier={MAX_TEXT_SCALE} style={styles.terms} testID="prejoin-terms">
            {t('prejoin.acceptTerms')}
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
