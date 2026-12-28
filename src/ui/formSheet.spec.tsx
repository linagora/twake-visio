import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import React from 'react';
import { DeviceEventEmitter, Platform, Text } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FormSheet } from 'src/ui/formSheet';
import { tokens } from 'src/ui/tokens';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// Préambule repris de `src/screens/room/bottomSheet.spec.tsx`, pas réinventé :
// `Modal` vit dans un `Portal`, qui lit les encarts de zone sûre.
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

// `animation.scale` à zéro ramène à zéro les deux animations d'opacité de
// `Modal` (`Modal.tsx:117-144`), qui prendraient sinon 220 ms chacune.
function withPaper(node: React.ReactElement): React.ReactElement {
  return <PaperProvider theme={{ animation: { scale: 0 } }}>{node}</PaperProvider>;
}

function sheet(
  overrides: Partial<React.ComponentProps<typeof FormSheet>> = {},
): React.ReactElement {
  return withPaper(
    <FormSheet
      onSheetDismiss={jest.fn()}
      testID="sheet"
      title="Rejoindre une réunion"
      visible
      {...overrides}
    >
      <Text testID="child">contenu</Text>
    </FormSheet>,
  );
}

// Un écran d'iPhone : 874 de haut, dont 34 d'indicateur d'accueil. Le clavier
// en occupe 330, son bord haut est donc à 544.
const FRAME = { height: 874, width: 402, x: 0, y: 0 };
const KEYBOARD = {
  duration: 250,
  easing: 'keyboard',
  endCoordinates: { height: 330, screenX: 0, screenY: 544, width: 402 },
};

function withInsets(node: React.ReactElement): React.ReactElement {
  return (
    <SafeAreaProvider
      initialMetrics={{ frame: FRAME, insets: { bottom: 34, left: 0, right: 0, top: 59 } }}
    >
      {node}
    </SafeAreaProvider>
  );
}

// RNTL ne dispose aucune vue : la mesure que l'appareil ferait seul est donnée
// ici, comme dans `call.spec.tsx`.
async function measureAvoider(): Promise<void> {
  await fireEvent(screen.getByTestId('sheet-avoider'), 'layout', {
    nativeEvent: { layout: FRAME },
    persist: jest.fn(),
  });
}

async function emitKeyboard(event: string, payload: object): Promise<void> {
  await act(async () => {
    DeviceEventEmitter.emit(event, payload);
  });
}

describe('FormSheet', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  // `visible` est une prop que `Modal` CONSOMME : `props.visible` sur le nœud
  // rendu vaut `undefined`, et une assertion dessus serait verte dans les deux
  // états. On observe donc le RENDU, qui est la conséquence — c'est aussi ce
  // que fait le spec de `BottomSheet`.
  it('ne monte rien tant qu’elle est fermée', async () => {
    await render(sheet({ visible: false }));

    expect(screen.queryByTestId('sheet-surface')).toBe(null);
    expect(screen.queryByTestId('sheet-title')).toBe(null);
    expect(screen.queryByTestId('child')).toBe(null);
  });

  it('monte son contenu quand elle est ouverte', async () => {
    await render(sheet({ visible: true }));

    expect(screen.getByTestId('child')).toBeTruthy();
  });

  // LA raison d'être de ce composant, distinct de `BottomSheet` : une surface
  // CLAIRE. Sans couleur explicite, le `contentContainerStyle` d'un `Modal` est
  // transparent (`Modal.tsx:243-246`) — ce n'est pas une précaution, c'est une
  // obligation.
  it('pose la surface claire explicite', async () => {
    await render(sheet());

    expect(screen.getByTestId('sheet-surface')).toHaveStyle({
      backgroundColor: tokens.color.cardSurface,
    });
  });

  // On force la surface ET le texte, ou ni l'un ni l'autre.
  it('pose la couleur explicite du titre', async () => {
    await render(sheet());

    expect(screen.getByTestId('sheet-title')).toHaveStyle({ color: tokens.color.textPrimary });
  });

  it('affiche son titre', async () => {
    await render(sheet({ title: 'Nouvelle réunion' }));

    expect(screen.getByTestId('sheet-title')).toHaveTextContent('Nouvelle réunion');
  });

  it('rend la poignée de la feuille', async () => {
    await render(sheet());

    expect(screen.getByTestId('sheet-handle')).toBeTruthy();
  });

  // `onSheetDismiss`, jamais `onDismiss` : le nom d'un événement de `Modal`
  // serait trouvé sur notre propre fibre.
  it('remonte la fermeture demandée par le fond', async () => {
    const onSheetDismiss = jest.fn();
    await render(sheet({ onSheetDismiss }));

    await fireEvent.press(screen.getByLabelText('join.close'));

    expect(onSheetDismiss).toHaveBeenCalledTimes(1);
  });

  describe('devant le clavier', () => {
    // LE défaut corrigé : l'évitement vivait DANS la feuille, où il se mesure
    // depuis le haut de la feuille et non de l'écran. Il se croyait donc
    // au-dessus du clavier et ne bougeait pas.
    it('entoure la feuille entière, au lieu de vivre dedans', async () => {
      await render(withInsets(sheet()));

      const avoider = within(screen.getByTestId('sheet-avoider'));
      expect(avoider.getByTestId('sheet-surface')).toBeTruthy();
    });

    // 296 et non 330 : la feuille s'écarte déjà des 34 de l'indicateur
    // d'accueil, et les compter deux fois laisserait un jour sous elle.
    it.each([
      { hide: 'keyboardWillHide', os: 'ios', show: 'keyboardWillShow' },
      { hide: 'keyboardDidHide', os: 'android', show: 'keyboardDidShow' },
    ] as const)('monte puis redescend avec lui sur $os', async ({ hide, os, show }) => {
      jest.replaceProperty(Platform, 'OS', os);
      await render(withInsets(sheet()));
      await measureAvoider();

      await emitKeyboard(show, KEYBOARD);
      expect(screen.getByTestId('sheet-avoider')).toHaveStyle({ paddingBottom: 296 });

      await emitKeyboard(hide, KEYBOARD);
      expect(screen.getByTestId('sheet-avoider')).toHaveStyle({ paddingBottom: 0 });
    });

    // `Modal` est en position absolue, donc sourd au rembourrage de son parent :
    // c'est cette vue DANS LE FLUX qui rétrécit, et lui avec elle.
    it('pose la feuille dans une vue que le rembourrage rétrécit', async () => {
      await render(withInsets(sheet()));

      const area = screen.getByTestId('sheet-area');
      expect(area).toHaveStyle({ flex: 1 });
      expect(within(area).getByTestId('sheet')).toBeTruthy();
    });

    // Les deux vues couvrent tout l'écran en permanence, feuille fermée comprise.
    it('laisse passer les appuis vers l’écran quand elle est fermée', async () => {
      await render(withInsets(sheet({ visible: false })));

      expect(screen.getByTestId('sheet-avoider')).toHaveProp('pointerEvents', 'box-none');
      expect(screen.getByTestId('sheet-area')).toHaveProp('pointerEvents', 'box-none');
    });
  });
});
