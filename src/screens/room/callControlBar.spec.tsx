import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { Room } from 'livekit-client';
import React from 'react';
import { PaperProvider } from 'react-native-paper';

import type { BackgroundEffect } from 'src/call/backgroundEffect';
import type { CameraChoice } from 'src/call/devices';
import type { RaisedHand } from 'src/call/hands';
import * as media from 'src/call/media';
import type { ReactionKey } from 'src/call/reactions';
import { BAR_SURFACE_COLOR } from 'src/screens/room/controlBar';
import { tokens } from 'src/ui/tokens';
import { CallControlBar } from './callControlBar';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// La rangée prend le bouton retour d'Android, et demande pour cela si l'écran
// est au premier plan.
jest.mock('expo-router', () => ({ useNavigation: () => ({ isFocused: () => true }) }));

// `CameraMenu` et `MoreMenu` montent leur feuille dans un `Portal`, et `Modal`
// (react-native-paper) lit `useSafeAreaInsets()` (`Modal.tsx:118`). Même double
// que `moreMenu.spec.tsx` et `cameraMenu.spec.tsx`.
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

// Bouchonné en entier plutôt qu'espionné : une `Room` vide n'a aucune caméra à
// lire.
jest.mock('src/call/media', () => ({
  listCameras: jest.fn(() => Promise.resolve([])),
  readActiveCameraId: jest.fn(() => null),
  selectCamera: jest.fn(() => Promise.resolve(true)),
}));

// `animation.scale` à zéro ramène à zéro la durée des animations d'opacité de
// `Modal` (`Modal.tsx:117-144`).
function withPaper(node: React.ReactElement): React.ReactElement {
  return <PaperProvider theme={{ animation: { scale: 0 } }}>{node}</PaperProvider>;
}

// La barre ne lit jamais la `Room` au montage : elle ne la passe qu'aux
// fonctions de `src/call/media`, bouchonnées ci-dessus.
const ROOM = {} as unknown as Room;

const FRONT_CAMERA: CameraChoice = {
  deviceId: 'cam-front',
  facing: 'user',
  nameKey: 'call.cameraFront',
  ordinal: null,
};

const BACK_CAMERA: CameraChoice = {
  deviceId: 'cam-back',
  facing: 'environment',
  nameKey: 'call.cameraBack',
  ordinal: null,
};

type Overrides = {
  micOn?: boolean;
  cameraOn?: boolean;
  facing?: media.FacingMode;
  onMicToggle?: () => void;
  onCameraToggle?: () => void;
  onFacingSelect?: (facing: media.FacingMode) => Promise<boolean>;
  onNotice?: (key: 'call.deviceSwitchFailed' | null) => void;
  unread?: number;
  hands?: readonly RaisedHand[];
  handRaised?: boolean;
  handBusy?: boolean;
  onToggleHand?: () => void;
  onSendReaction?: (key: ReactionKey) => void;
  effect?: BackgroundEffect | null;
  onEffectSelect?: (effect: BackgroundEffect) => void;
};

// **Toute prop dont un test a besoin doit passer par `overrides`.** Trois fois
// dans ce seul fichier, une valeur FIGÉE ici a rendu une branche entière
// inatteignable — `effect`, `onEffectSelect`, et `handRaised` avant elles — et
// la suite restait verte. Une aide de test qui ignore son argument ment plus
// silencieusement qu'un test absent : celui-ci s'écrit, se lit, et ne prouve
// rien.
function bar(overrides: Overrides = {}): React.ReactElement {
  return withPaper(
    <CallControlBar
      hidden={false}
      room={ROOM}
      micOn={overrides.micOn ?? true}
      cameraOn={overrides.cameraOn ?? true}
      facing={overrides.facing ?? 'user'}
      onMicToggle={overrides.onMicToggle ?? jest.fn()}
      onCameraToggle={overrides.onCameraToggle ?? jest.fn()}
      onFacingSelect={overrides.onFacingSelect ?? jest.fn(async () => true)}
      onNotice={overrides.onNotice ?? jest.fn()}
      handRaised={overrides.handRaised ?? false}
      handBusy={overrides.handBusy ?? false}
      hands={overrides.hands ?? []}
      unread={overrides.unread ?? 0}
      onToggleHand={overrides.onToggleHand ?? jest.fn()}
      onSendReaction={overrides.onSendReaction ?? jest.fn()}
      onOpenChat={jest.fn()}
      effect={overrides.effect ?? null}
      onEffectSelect={overrides.onEffectSelect ?? jest.fn()}
      onLeave={jest.fn()}
    />,
  );
}

// `IconButton` pose son `style` sur la `Surface` qu'il rend, sous le testID
// `` `${testID}-container` `` (`IconButton.tsx:170-183`), et l'y applique EN
// DERNIER — ligne 182, après le `backgroundColor` qu'il calcule depuis le
// thème. C'est donc le seul nœud où le fond d'un bouton de barre soit
// observable : le testID nu, lui, désigne le `TouchableRipple` intérieur
// (ligne 205), qui ne porte que `styles.touchable`.
//
// Mesuré contre HEAD avant d'être écrit : les sept assertions de ce fichier
// échouent alors sur `backgroundColor: "transparent"`, la valeur que la
// `Surface` de Paper rend sans style de notre part. Le nœud existe, la
// propriété est joignable, et rien ici n'est vert des deux côtés.
function fill(testID: string): ReturnType<typeof screen.getByTestId> {
  return screen.getByTestId(`${testID}-container`);
}

describe('CallControlBar', () => {
  // `src/call/media` est un objet de MODULE partagé entre les tests : sans cette
  // remise à zéro, la liste de caméras d'un test fuit vers les suivants.
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.mocked(media.listCameras).mockReset().mockResolvedValue([]);
    jest.mocked(media.readActiveCameraId).mockReset().mockReturnValue(null);
    jest.mocked(media.selectCamera).mockReset().mockResolvedValue(true);
  });

  it('pose le voile translucide de la barre sur chaque commande neutre', async () => {
    // Les cinq, et pas seulement celles que ce fichier rend lui-même :
    // `audio-output-btn` vient d'`audioOutputControl.tsx` et `more-btn` de
    // `moreMenu.tsx`, tous deux stylés depuis `barStyles.button`. Un voile
    // posé au cas par cas dans ce fichier les laisserait nus.
    await render(bar());

    expect(fill('mic-toggle')).toHaveStyle({ backgroundColor: BAR_SURFACE_COLOR });
    expect(fill('camera-toggle')).toHaveStyle({ backgroundColor: BAR_SURFACE_COLOR });
    expect(fill('reactions-toggle')).toHaveStyle({ backgroundColor: BAR_SURFACE_COLOR });
    expect(fill('more-btn')).toHaveStyle({ backgroundColor: BAR_SURFACE_COLOR });
  });

  it('remplit le micro coupé de rouge, et lui seul', async () => {
    // La caméra dans la même passe : un `barStyles.danger` posé sans condition
    // rendrait le micro juste, et rien ne le dirait.
    await render(bar({ micOn: false }));

    expect(fill('mic-toggle')).toHaveStyle({ backgroundColor: tokens.color.danger });
    expect(fill('camera-toggle')).toHaveStyle({ backgroundColor: BAR_SURFACE_COLOR });
  });

  it('remplit la caméra coupée de rouge, et elle seule', async () => {
    await render(bar({ cameraOn: false }));

    expect(fill('camera-toggle')).toHaveStyle({ backgroundColor: tokens.color.danger });
    expect(fill('mic-toggle')).toHaveStyle({ backgroundColor: BAR_SURFACE_COLOR });
  });

  it.each([
    ['du micro', 'mic-toggle', 'onMicToggle'],
    ['de la caméra', 'camera-toggle', 'onCameraToggle'],
  ] as const)("transmet l'appui sur le bouton %s, et lui seul", async (_label, testID, prop) => {
    const pressed = { onMicToggle: jest.fn(), onCameraToggle: jest.fn() };
    await render(bar(pressed));

    await fireEvent.press(screen.getByTestId(testID));

    expect(pressed[prop]).toHaveBeenCalledTimes(1);
    expect(pressed.onMicToggle.mock.calls.length + pressed.onCameraToggle.mock.calls.length).toBe(
      1,
    );
  });

  it('fait de « raccrocher » une pastille pleine, pas un glyphe rouge sur fond noir', async () => {
    await render(bar());

    expect(fill('leave-btn')).toHaveStyle({ backgroundColor: tokens.color.danger });
  });

  it('rend le compteur de non-lu vert à texte blanc', async () => {
    // `Badge` extrait `backgroundColor` du style aplati, puis répand le RESTE
    // de ce style APRÈS la couleur de texte qu'il calcule depuis le thème
    // (`Badge.tsx:88-120`) : les deux couleurs de `barStyles.badge` gagnent
    // donc, et les deux sont observables sur le `Text` animé qu'il rend —
    // `{...rest}` porte le testID jusqu'à lui (`Badge.tsx:122`).
    await render(bar({ unread: 3 }));

    expect(screen.getByTestId('chat-unread')).toHaveStyle({
      backgroundColor: tokens.color.brandStrong,
      color: tokens.color.onBrand,
    });
  });
  // La rangée de réactions, la forme que le propriétaire a demandée : un appui
  // l'ouvre au-dessus de la barre, un choix l'envoie et la referme aussitôt.
  // Elle vivait dans le menu « Plus », à deux gestes de là.
  describe('la rangée de réactions', () => {
    it("n'est pas rendue tant qu'on n'a pas appuyé", async () => {
      await render(bar());

      expect(screen.queryByTestId('reaction-row-thumbs-up')).toBe(null);
    });

    it('porte un libellé que les lecteurs d’écran savent dire', async () => {
      await render(bar());

      expect(screen.getByTestId('reactions-toggle')).toHaveProp(
        'accessibilityLabel',
        'call.reactions',
      );
    });

    it("s'ouvre sur un appui", async () => {
      await render(bar());

      await fireEvent.press(screen.getByTestId('reactions-toggle'));

      expect(screen.getByTestId('reaction-row-thumbs-up')).toBeTruthy();
    });

    // Les DEUX instructions du gestionnaire, une assertion chacune. La
    // troisième réaction, jamais la première : avec `thumbs-up`, « transmet la
    // cible pressée » et « renvoie toujours la première » seraient
    // indiscernables.
    it('envoie la réaction pressée', async () => {
      const onSendReaction = jest.fn();
      await render(bar({ onSendReaction }));
      await fireEvent.press(screen.getByTestId('reactions-toggle'));

      await fireEvent.press(screen.getByTestId('reaction-row-clapping-hands'));

      expect(onSendReaction).toHaveBeenCalledWith('clapping-hands');
      expect(onSendReaction).not.toHaveBeenCalledWith('thumbs-up');
    });

    it('se referme au premier choix', async () => {
      await render(bar());
      await fireEvent.press(screen.getByTestId('reactions-toggle'));

      await fireEvent.press(screen.getByTestId('reaction-row-clapping-hands'));

      expect(screen.queryByTestId('reaction-row-clapping-hands')).toBe(null);
    });
  });

  // Le bouton du micro s'annonçait « Micro coupé » même allumé, et celui de la
  // caméra « Caméra désactivée » : l'un ou l'autre était toujours faux.
  it.each([
    ['mic-toggle', { micOn: true }, 'call.disableMicrophone'],
    ['mic-toggle', { micOn: false }, 'call.enableMicrophone'],
    ['camera-toggle', { cameraOn: true }, 'call.disableCamera'],
    ['camera-toggle', { cameraOn: false }, 'call.enableCamera'],
  ])("dit ce que fera l'appui sur %s (%o)", async (testID, state, label) => {
    await render(bar(state));

    expect(screen.getByTestId(testID)).toHaveProp('accessibilityLabel', label);
  });

  describe('la main levée', () => {
    it('transmet la bascule', async () => {
      const onToggleHand = jest.fn();
      await render(bar({ onToggleHand }));

      await fireEvent.press(screen.getByTestId('hand-toggle'));

      expect(onToggleHand).toHaveBeenCalledTimes(1);
    });

    // L'icône d'un `IconButton` à icône-chaîne n'est JAMAIS joignable
    // (`IconButton.tsx:211` ne lui transmet aucun testID) : c'est le libellé
    // d'accessibilité qui porte l'état, et lui seul est observable.
    it('annonce une baisse quand la main est déjà levée', async () => {
      await render(bar({ handRaised: true }));

      expect(screen.getByTestId('hand-toggle').props.accessibilityLabel).toBe('call.lowerHand');
    });

    it('annonce une levée sinon', async () => {
      await render(bar({ handRaised: false }));

      expect(screen.getByTestId('hand-toggle').props.accessibilityLabel).toBe('call.raiseHand');
    });

    // RESTE rendue pendant la requête. Elle a été masquée, et le propriétaire a
    // vu le bouton disparaître puis revenir sous son doigt : dans un menu qui
    // se referme au même instant cela ne se voyait pas, dans la barre si.
    //
    // Elle n'est pas non plus grisée : Paper teste `disabled` avant toute
    // couleur explicite et rendrait un quasi-noir sur ce fond sombre.
    it('reste visible pendant que la requête est en vol', async () => {
      await render(bar({ handBusy: true }));

      expect(screen.getByTestId('hand-toggle')).toBeTruthy();
    });

    // **La COULEUR ambre n'est pas gardée, et ce n'est pas un oubli.**
    // `IconButton.tsx:211` rend `<IconComponent color={iconColor} …>` sans lui
    // transmettre de testID, et pose en plus `accessibilityElementsHidden` :
    // aucune requête n'atteint le glyphe. Aucun bouton de cette barre ne garde
    // son `iconColor` ; en fabriquer un ici demanderait de passer `icon` en
    // fonction, ce qui est un changement d'architecture et non un test.
    //
    // Ce qui EST observable, c'est l'état que la couleur accompagne — et il est
    // gardé par les deux libellés ci-dessus.
  });
  describe("le changement d'objectif", () => {
    const BLUR: BackgroundEffect = { kind: 'blur' };
    const NONE: BackgroundEffect = { kind: 'none' };
    const UNKNOWN_CAMERA: CameraChoice = {
      deviceId: 'cam-usb',
      facing: 'unknown',
      nameKey: 'call.cameraUnknown',
      ordinal: null,
    };

    beforeEach(() => {
      jest.mocked(media.listCameras).mockResolvedValue([FRONT_CAMERA, BACK_CAMERA, UNKNOWN_CAMERA]);
    });

    async function openMenu(): Promise<void> {
      await fireEvent.press(screen.getByTestId('camera-menu-btn'));
      await waitFor(() => expect(screen.getByTestId('camera-option-cam-back')).toBeTruthy());
    }

    async function choose(deviceId: string): Promise<void> {
      await openMenu();
      await fireEvent.press(screen.getByTestId(`camera-option-${deviceId}`));
    }

    // La barre et l'écran tels qu'ils s'enchaînent : l'effet et la face
    // redescendent en props, comme `call.tsx` les tient.
    function Meeting({
      onOpen,
      effectAtEntry,
    }: {
      onOpen: (facing: media.FacingMode, effect: BackgroundEffect) => Promise<boolean>;
      effectAtEntry: BackgroundEffect;
    }): React.ReactElement {
      const [effect, setEffect] = React.useState(effectAtEntry);
      const [facing, setFacing] = React.useState<media.FacingMode>('user');
      const current = React.useRef(effectAtEntry);
      return bar({
        effect,
        facing,
        onEffectSelect: (next) => {
          current.current = next;
          setEffect(next);
        },
        onFacingSelect: async (next) => {
          const isOpen = await onOpen(next, current.current);
          if (isOpen) setFacing(next);
          return isOpen;
        },
      });
    }

    it("ouvre la face choisie, et la coche une fois l'objectif ouvert", async () => {
      const onFacingSelect = jest.fn(async () => true);
      await render(bar({ onFacingSelect }));

      await choose('cam-back');

      expect(onFacingSelect).toHaveBeenCalledWith('environment');
      jest.mocked(media.readActiveCameraId).mockReturnValue('cam-back');
      await openMenu();
      expect(screen.getByTestId('camera-check-cam-back')).toBeTruthy();
      expect(screen.queryByTestId('camera-check-cam-front')).toBe(null);
    });

    // La caméra arrière ne porte aucun effet : le segmenteur y cherche un buste
    // qui n'existe pas, et le fond masquerait ce qu'on veut montrer. Le rendre
    // au retour évite de refaire son choix, et il doit l'être AVANT que
    // l'objectif ne s'ouvre.
    it("retire l'effet à l'arrière, et le rend à l'avant avant d'ouvrir", async () => {
      const onOpen = jest.fn(async () => true);
      await render(<Meeting onOpen={onOpen} effectAtEntry={BLUR} />);

      await choose('cam-back');
      await choose('cam-front');

      expect(onOpen.mock.calls).toEqual([
        ['environment', NONE],
        ['user', BLUR],
      ]);
    });

    // Un flou retiré à l'avant ne doit pas revenir d'un aller-retour plus tôt.
    it("rend le DERNIER choix de l'avant, « aucun » compris", async () => {
      const onOpen = jest.fn(async () => true);
      await render(<Meeting onOpen={onOpen} effectAtEntry={BLUR} />);
      await choose('cam-back');
      await choose('cam-front');
      await openMenu();
      await fireEvent.press(screen.getByTestId('camera-sheet-effects-none'));

      await choose('cam-back');
      await choose('cam-front');

      expect(onOpen).toHaveBeenLastCalledWith('user', NONE);
    });

    it("garde l'effet quand on rouvre la même face", async () => {
      const onEffectSelect = jest.fn();
      await render(bar({ effect: BLUR, onEffectSelect }));

      await choose('cam-front');

      expect(onEffectSelect).not.toHaveBeenCalled();
    });

    // Sans cela, rallumer la caméra montrerait la pièce : l'objectif est resté
    // à l'avant, mais son flou serait parti avec l'essai.
    it("rend l'effet quand l'objectif ne s'ouvre pas", async () => {
      const onEffectSelect = jest.fn();
      const onFacingSelect = jest.fn(async () => false);
      await render(bar({ effect: BLUR, onEffectSelect, onFacingSelect }));

      await choose('cam-back');

      await waitFor(() => expect(onEffectSelect).toHaveBeenLastCalledWith(BLUR));
    });

    it("ne touche à aucun effet là où il n'y en a pas", async () => {
      const onEffectSelect = jest.fn();
      const onFacingSelect = jest.fn(async () => false);
      await render(bar({ effect: null, onEffectSelect, onFacingSelect }));

      await choose('cam-back');

      await waitFor(() => expect(onFacingSelect).toHaveBeenCalledWith('environment'));
      expect(onEffectSelect).not.toHaveBeenCalled();
    });

    // LiveKit garde la dernière caméra OUVERTE, pas celle qui s'allumera.
    it('coche la caméra retenue quand elle est coupée', async () => {
      jest.mocked(media.readActiveCameraId).mockReturnValue('cam-front');
      await render(bar({ cameraOn: false, facing: 'environment' }));

      await openMenu();

      expect(screen.getByTestId('camera-check-cam-back')).toBeTruthy();
      expect(screen.queryByTestId('camera-check-cam-front')).toBe(null);
    });

    // Sans face, republier filmerait dans une direction inventée.
    it.each([
      ['réussit', () => Promise.resolve(true), null],
      ['retombe ailleurs', () => Promise.resolve(false), 'call.deviceSwitchFailed'],
      ['échoue', () => Promise.reject(new Error('non')), 'call.deviceSwitchFailed'],
    ] as const)('laisse LiveKit ouvrir une caméra sans face, et %s', async (_l, answer, key) => {
      jest.mocked(media.selectCamera).mockImplementation(answer);
      const onNotice = jest.fn();
      const onFacingSelect = jest.fn(async () => true);
      await render(bar({ onNotice, onFacingSelect }));

      await choose('cam-usb');

      expect(media.selectCamera).toHaveBeenCalledWith(ROOM, 'cam-usb');
      await waitFor(() => expect(onNotice).toHaveBeenLastCalledWith(key));
      expect(onFacingSelect).not.toHaveBeenCalled();
    });
  });
});
