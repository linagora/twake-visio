import React from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, StyleSheet, Text, View } from 'react-native';
import { Modal, Portal } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tokens } from 'src/ui/tokens';

type Props = {
  readonly visible: boolean;
  readonly title: string;
  // `onSheetDismiss`, jamais `onDismiss` : un nom repris d'un événement du
  // composant hôte serait trouvé par `fireEvent` sur notre propre fibre.
  readonly onSheetDismiss: () => void;
  readonly children: React.ReactNode;
  readonly testID: string;
};

// Une feuille CLAIRE qui accepte une saisie.
//
// Elle ne remplace pas `src/screens/room/bottomSheet.tsx` et ne le touche pas.
// Les deux diffèrent sur les deux points qui comptent :
//
// — `BottomSheet` est une surface SOMBRE, conçue pour être posée sur l'écran
//   d'appel. Celle-ci est claire, posée sur la coque.
// — `BottomSheet` porte dans son en-tête une précondition explicite : « ne
//   jamais placer un `TextInput` dans une feuille avant qu'un évitement de
//   clavier y soit ajouté ». Il n'en a pas. Celle-ci en a un, et c'est sa
//   raison d'exister — la feuille « Rejoindre » est ENTIÈREMENT une saisie.
//
// Ce que `Modal` apporte sans qu'on l'écrive : l'appui sur le fond referme, le
// bouton retour d'Android aussi, les encarts de zone sûre sont reportés en
// marges, et rien n'est monté à l'état fermé (`Modal.tsx:182`) — d'où les
// assertions `queryByTestId(…) → null` du spec.
export function FormSheet({
  visible,
  title,
  onSheetDismiss,
  children,
  testID,
}: Props): React.ReactElement {
  const { t } = useTranslation();
  const { bottom } = useSafeAreaInsets();

  return (
    <Portal>
      {/* AUTOUR de la feuille, jamais dedans. `KeyboardAvoidingView` compare le
          haut du clavier, donné dans la fenêtre, à son propre cadre, donné dans
          son PARENT : posée dans la feuille, elle se croyait en haut de l'écran
          et ne s'écartait de rien.

          Le même rembourrage sur Android : l'app y est en bord à bord
          (`edgeToEdgeEnabled`), donc le clavier recouvre la fenêtre sans la
          rétrécir, malgré `adjustResize` dans le manifeste.

          `-bottom` parce que `Modal` s'écarte déjà de l'indicateur d'accueil.
          `box-none` parce que ces deux vues couvrent l'écran en permanence,
          feuille fermée comprise. */}
      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={-bottom}
        pointerEvents="box-none"
        style={StyleSheet.absoluteFill}
        testID={`${testID}-avoider`}
      >
        {/* `Modal` est en position absolue : il ignore le rembourrage de son
            parent. C'est cette vue, dans le flux, qui rétrécit à sa place. */}
        <View pointerEvents="box-none" style={styles.area} testID={`${testID}-area`}>
          <Modal
            contentContainerStyle={styles.surface}
            onDismiss={onSheetDismiss}
            // Le défaut de Paper est la chaîne anglaise en dur `'Close modal'`
            // (`Modal.tsx:107`), ce qu'interdit la règle « aucune chaîne en dur ».
            overlayAccessibilityLabel={t('join.close')}
            style={styles.wrapper}
            testID={testID}
            visible={visible}
          >
            <View style={styles.content}>
              <View style={styles.handle} testID={`${testID}-handle`} />
              <Text style={styles.title} testID={`${testID}-title`}>
                {title}
              </Text>
              {children}
            </View>
          </Modal>
        </View>
      </KeyboardAvoidingView>
    </Portal>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1 },
  content: { gap: 16 },
  // La poignée du mockup : 42 × 4, centrée.
  handle: {
    alignSelf: 'center',
    backgroundColor: tokens.color.fieldBorder,
    borderRadius: 3,
    height: 4,
    marginBottom: 2,
    marginTop: 6,
    width: 42,
  },
  // Le fond de la feuille. Sans lui, le `contentContainerStyle` d'un `Modal`
  // est TRANSPARENT (`Modal.tsx:243-246`) : ce n'est pas une précaution, c'est
  // une obligation.
  surface: {
    backgroundColor: tokens.color.cardSurface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingBottom: 24,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  title: {
    color: tokens.color.textPrimary,
    fontFamily: tokens.font.extraBold,
    fontSize: 20,
  },
  // Collée en bas, pleine largeur.
  wrapper: { justifyContent: 'flex-end', margin: 0 },
});
