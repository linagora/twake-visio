import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Platform, StyleSheet, View } from 'react-native';
import { IconButton, Text, TextInput } from 'react-native-paper';

import {
  CHAT_MAX_LENGTH,
  messageKey,
  normaliseBody,
  startsGroup,
  type ChatMessage,
} from 'src/call/chat';
import type { ChatSnapshot } from 'src/call/chatStore';
import {
  BAR_HIT_SLOP,
  BAR_ICON_COLOR,
  BAR_RIPPLE_COLOR,
  barStyles,
} from 'src/screens/room/controlBar';
import { tokens } from 'src/ui/tokens';

// La hauteur de la rangée de saisie, en dp. 56 est le plancher que
// `react-native-paper` donne lui-même à un `TextInput` `mode="outlined"` sous
// MD3 (`TextInput/constants.tsx`, `MD3_MIN_HEIGHT`) ; posé ICI comme
// `minHeight` de la rangée, il cesse d'être une valeur qu'on subit pour
// devenir une valeur qu'on tient — et sur laquelle un calque extérieur peut
// compter. `alignItems: 'center'` : le `IconButton` de 44 dp est le plus court
// des deux, il ne décide donc jamais de la hauteur.
const COMPOSER_HEIGHT = 56;

// Ce que le bas de ce panneau occupe, depuis le haut de la barre de contrôle :
// la rangée de saisie, plus le rembourrage bas de la racine.
//
//     56 (rangée) + 16 (rembourrage) = 72 dp
//
// Exporté pour `ReactionOverlay`, qui s'ancre en bas à droite — précisément là
// où `chat-send` termine cette rangée. Il ne connaît pas ce panneau ; il reçoit
// un booléen et ajoute ce nombre.
//
// **Ce que ce nombre ne couvre pas** : la zone de saisie est `multiline`, donc
// elle GRANDIT au-delà de 56 dès le second paragraphe tapé. La garde est un
// plancher, pas une garantie — et il n'y a pas de garantie possible sans
// mesurer, ce que ni RNTL ni cette architecture ne permettent ici.
export const CHAT_FOOTER_HEIGHT = COMPOSER_HEIGHT + tokens.spacing.md;

// — Les deux fonds de bulle —
//
// Exportés pour que la spécification les assertisse sans recopier
// d'hexadécimal ; ils vivent ici plutôt que dans `src/ui/tokens` pour la raison
// écrite en tête de `bottomSheet.tsx`.
//
// Le vert sombre du mockup pour ce qu'on reçoit, de la même famille teintée que
// la feuille (#151B18). `textDark` (#ECECEC) y donne 12,29:1.
export const CHAT_BUBBLE_RECEIVED_COLOR = '#232B27';

// CORRIGÉ POUR CONTRASTE. Le mockup pose la bulle envoyée sur le vert de marque
// avec du texte blanc ; `tokens.color.brand` (#1FA45C) ne donne que **3,22:1**
// avec du blanc, sous le seuil AA de 4,5:1 — c'est précisément le fait que
// `src/ui/tokens` consigne (« `brand` ne porte JAMAIS de texte »), et
// `makeTheme` avait déjà dû faire la même substitution pour sa couleur
// primaire. `brandStrong` (#177E44) donne **5,12:1** avec le même blanc, à
// teinte préservée.
export const CHAT_BUBBLE_SENT_COLOR = tokens.color.brandStrong;

const BUBBLE_RADIUS = tokens.radius.lg;

const styles = StyleSheet.create({
  // Aucun fond propre : le panneau hérite du `backgroundDark` que `call.tsx`
  // force sur `styles.root` dans les deux schémas, comme `ParticipantsPanel`.
  // Poser un fond sans en tirer les conséquences sur le texte est le pire des
  // trois cas.
  root: { flex: 1, padding: tokens.spacing.md, gap: tokens.spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  log: { flex: 1 },
  row: { paddingVertical: tokens.spacing.xs },
  // Le côté. C'est la SEULE chose que le fil sait de l'émetteur — `isLocal`,
  // porté par le message lui-même — et les deux branches doivent donc être
  // gardées séparément : une fixture qui ne contient que des messages reçus
  // laisserait l'alignement et les deux couleurs libres d'être des constantes.
  rowReceived: { alignItems: 'flex-start' },
  rowSent: { alignItems: 'flex-end' },
  bubble: {
    borderRadius: BUBBLE_RADIUS,
    maxWidth: '85%',
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
  },
  // Le coin rentrant du côté de l'émetteur : la seule chose qui distingue les
  // deux bulles quand elles se suivent sans en-tête d'auteur.
  bubbleReceived: {
    backgroundColor: CHAT_BUBBLE_RECEIVED_COLOR,
    borderBottomLeftRadius: tokens.radius.sm,
  },
  bubbleSent: {
    backgroundColor: CHAT_BUBBLE_SENT_COLOR,
    borderBottomRightRadius: tokens.radius.sm,
  },
  // Du blanc franc, pas `textDark` : c'est la paire mesurée à 5,12:1 avec
  // `brandStrong`, et la seule du panneau qui ne soit pas posée sur du sombre.
  textSent: { color: tokens.color.onBrand },
  // Le même gabarit que le titre du panneau des participants et que celui
  // d'une feuille : trois surfaces qui se nomment, un seul gabarit.
  panelTitle: {
    color: tokens.color.textDark,
    fontFamily: tokens.font.extraBold,
    fontSize: 20,
    lineHeight: 26,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.sm,
    minHeight: COMPOSER_HEIGHT,
  },
  // La zone de saisie est la SEULE surface propre de ce panneau : elle porte
  // donc son fond ET ses quatre couleurs (voir les props ci-dessous).
  input: { flex: 1, backgroundColor: tokens.color.surfaceDark },
  // Android seulement : Paper y colle en haut le texte d'un champ `multiline`,
  // sans aucune marge, et la première ligne touchait le liseré.
  inputTextAndroid: {
    textAlignVertical: 'center',
    paddingTop: tokens.spacing.sm,
    paddingBottom: tokens.spacing.sm,
  },
  // Sans cette couleur explicite, chaque libellé retombe sur
  // `theme.colors.onSurface`, qui suit le schéma système — quasi-noir sur un
  // fond forcé sombre. 16,65:1 avec.
  text: { color: tokens.color.textDark },
});

type Row = {
  readonly message: ChatMessage;
  readonly header: boolean;
};

type RowProps = {
  readonly row: Row;
};

// Une ligne, un message. L'en-tête d'auteur n'apparaît qu'en tête de groupe :
// c'est `startsGroup` qui le décide, à partir du fil dans son ordre réel — et
// non de l'ordre inversé dans lequel la liste le rend.
//
// `isLocal` décide de trois choses à la fois — le côté, le fond, la couleur du
// texte — et c'est délibérément UNE lecture pour trois emplois : trois
// prédicats séparés pourraient diverger, et une bulle envoyée alignée à gauche
// n'aurait aucun sens. Chacun des trois reste sa propre cible de mutation.
//
// L'en-tête d'auteur reste HORS de la bulle : c'est ce qui coiffe un groupe, et
// le mettre dedans le répéterait à l'intérieur d'une forme qui dit déjà de quel
// côté vient le message.
function ChatRow({ row }: RowProps): React.ReactElement {
  const { t } = useTranslation();
  const key = messageKey(row.message);
  const name = row.message.name.trim();
  const mine = row.message.isLocal;

  return (
    <View
      testID={`chat-message-${key}`}
      style={[styles.row, mine ? styles.rowSent : styles.rowReceived]}
    >
      {row.header ? (
        // Secondaire par la TAILLE, jamais par un gris : `tokens.color.muted`
        // donne 4,07:1 sur ce fond, sous le seuil AA de 4,5:1.
        <Text testID={`chat-author-${key}`} variant="labelSmall" style={styles.text}>
          {name.length > 0 ? name : t('call.unnamedParticipant')}
        </Text>
      ) : null}
      <View
        testID={`chat-bubble-${key}`}
        style={[styles.bubble, mine ? styles.bubbleSent : styles.bubbleReceived]}
      >
        <Text testID={`chat-body-${key}`} style={[styles.text, mine ? styles.textSent : null]}>
          {row.message.body}
        </Text>
      </View>
    </View>
  );
}

export type ChatPanelProps = {
  readonly chat: ChatSnapshot;
  // Rend `true` quand le message est parti. §6.8 la déclare `void`, mais §7.7
  // exige que la zone de saisie NE SOIT PAS vidée sur échec : avec un rappel
  // `void`, la coquille ne peut pas savoir. La valeur existe déjà côté
  // magasin ; il suffit de ne pas la jeter en route.
  readonly onSend: (body: string) => Promise<boolean>;
  readonly onClose: () => void;
};

// Coquille : elle reçoit un instantané et deux rappels, elle ne va rien
// chercher elle-même et ne connaît RIEN de son hôte — ni sa hauteur, ni sa
// position, ni le clavier. Elle se pose dans une boîte `flex: 1`.
export function ChatPanel({ chat, onSend, onClose }: ChatPanelProps): React.ReactElement {
  const { t } = useTranslation();
  const [draft, setDraft] = useState('');
  // Une requête en vol, jamais un état désiré. Garde par VALEUR : `disabled`
  // est interdit sur cet écran, Paper le teste avant toute couleur explicite.
  const [sending, setSending] = useState(false);

  // Construites dans l'ordre du fil — celui que `startsGroup` attend — puis
  // renversées une fois pour la liste `inverted`, qui rend l'index 0 en bas.
  // C'est ce qui garde le message le plus récent visible sans un seul
  // `scrollToEnd` impératif, appel qu'aucun test ne pourrait exercer.
  const rows = useMemo<readonly Row[]>(
    () =>
      chat.log
        .map((message, index) => ({ message, header: startsGroup(chat.log, index) }))
        .reverse(),
    [chat.log],
  );

  const handleSend = (): void => {
    if (sending) return;
    const body = normaliseBody(draft);
    if (body === null) return;

    setSending(true);
    onSend(body)
      .then((ok) => {
        setSending(false);
        // Vidée seulement sur succès : un message perdu qu'on doit retaper est
        // une deuxième punition pour une panne de réseau.
        if (ok) setDraft('');
      })
      .catch(() => setSending(false));
  };

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text testID="chat-title" style={styles.panelTitle}>
          {t('chat.title')}
        </Text>
        {/* Le point d'entrée est une ligne de feuille, pas une bascule de
            barre : ce panneau porte donc sa propre sortie, atteignable en un
            appui, clavier ouvert compris. */}
        <IconButton
          testID="chat-close"
          icon="close"
          iconColor={BAR_ICON_COLOR}
          rippleColor={BAR_RIPPLE_COLOR}
          style={barStyles.button}
          hitSlop={BAR_HIT_SLOP}
          onPress={onClose}
          accessibilityLabel={t('chat.close')}
        />
      </View>

      {/* Permanente, hors de la liste : c'est la vérité du transport, et une
          interface qui ne la dit pas ment par omission. Une `FlatList`
          inversée la poserait en bas. */}
      <Text testID="chat-not-kept" variant="labelSmall" style={styles.text}>
        {t('chat.notKept')}
      </Text>

      {rows.length === 0 ? (
        <Text testID="chat-empty" style={[styles.log, styles.text]}>
          {t('chat.empty')}
        </Text>
      ) : (
        <FlatList
          testID="chat-log"
          inverted
          style={styles.log}
          data={rows}
          keyExtractor={(row) => messageKey(row.message)}
          renderItem={({ item }) => <ChatRow row={item} />}
        />
      )}

      <View style={styles.composer}>
        <TextInput
          testID="chat-input"
          mode="outlined"
          multiline
          value={draft}
          onChangeText={setDraft}
          placeholder={t('chat.placeholder')}
          maxLength={CHAT_MAX_LENGTH}
          style={styles.input}
          contentStyle={Platform.OS === 'android' ? styles.inputTextAndroid : null}
          // Les quatre couleurs, parce que le fond est forcé juste au-dessus.
          // Le liseré est le seul à ne pas venir de `textDark` : ce n'est pas
          // du texte, et le seuil applicable est celui des objets graphiques.
          textColor={tokens.color.textDark}
          placeholderTextColor={tokens.color.textDark}
          outlineColor={tokens.color.muted}
          activeOutlineColor={tokens.color.primaryDark}
        />
        <IconButton
          testID="chat-send"
          icon="send"
          iconColor={BAR_ICON_COLOR}
          rippleColor={BAR_RIPPLE_COLOR}
          style={barStyles.button}
          hitSlop={BAR_HIT_SLOP}
          onPress={handleSend}
          accessibilityLabel={t('chat.send')}
        />
      </View>
    </View>
  );
}
