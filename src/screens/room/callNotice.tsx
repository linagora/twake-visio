import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Snackbar } from 'react-native-paper';

import { CHAT_FOOTER_HEIGHT } from 'src/screens/room/chatPanel';

const styles = StyleSheet.create({
  // La barre porte déjà l'écart de l'indicateur d'accueil, que Paper ajouterait
  // une seconde fois.
  overBar: { paddingBottom: 0 },
  overChat: { paddingBottom: CHAT_FOOTER_HEIGHT },
});

type Props = {
  // `null` quand il n'y a rien à dire.
  readonly message: string | null;
  readonly isChatOpen: boolean;
  // Vrai en plein écran : rien ne borde plus le bas de l'écran.
  readonly isBarHidden: boolean;
  readonly onNoticeDismiss: () => void;
};

/**
 * Le message bref de la séance, à rendre juste AVANT la barre de commandes.
 *
 * Paper l'ancre en bas de son parent. Rendu à la racine de l'écran, il couvrait
 * donc la barre pendant sept secondes, « Quitter » compris. Ici son parent est
 * une vue sans hauteur, au-dessus de la barre : il se pose sur l'image, et suit
 * la barre quand le clavier la soulève.
 *
 * Toujours monté, comme le veut l'exemple de Paper : seul `visible` bascule.
 */
export function CallNotice({
  message,
  isChatOpen,
  isBarHidden,
  onNoticeDismiss,
}: Props): React.ReactElement {
  const overBar = isChatOpen ? styles.overChat : styles.overBar;

  return (
    <View testID="call-notice-anchor">
      <Snackbar
        onDismiss={onNoticeDismiss}
        testID="call-notice"
        visible={message !== null}
        wrapperStyle={isBarHidden ? undefined : overBar}
      >
        {message ?? ''}
      </Snackbar>
    </View>
  );
}
