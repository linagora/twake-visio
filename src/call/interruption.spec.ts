import { renderHook } from '@testing-library/react-native';
import { Track } from 'livekit-client';
import type { LocalTrackPublication, Room } from 'livekit-client';
import { AppState, type AppStateStatus } from 'react-native';

import * as camera from 'src/call/camera';
import { restartLocalCapture, useInterruptionRecovery } from 'src/call/interruption';
import type { FacingMode } from 'src/call/media';

// Le micro réduit à ce que la reprise lit : l'état coupé et la piste. La caméra,
// elle, appartient à `src/call/camera.ts` et à son propre fichier de test.
function fakeMicrophone(overrides: { isMuted?: boolean; capture?: unknown } = {}): {
  publication: LocalTrackPublication;
  restartTrack: jest.Mock;
} {
  const restartTrack = jest.fn(async () => undefined);
  const track = { restartTrack, mediaStreamTrack: overrides.capture ?? { readyState: 'ended' } };
  return {
    publication: {
      isMuted: overrides.isMuted ?? false,
      track,
    } as unknown as LocalTrackPublication,
    restartTrack,
  };
}

function fakeRoom(microphone?: LocalTrackPublication): Room {
  return {
    localParticipant: {
      getTrackPublication: (source: Track.Source): LocalTrackPublication | undefined =>
        source === Track.Source.Microphone ? microphone : undefined,
    },
  } as unknown as Room;
}

let restartCamera: jest.SpyInstance;
const onCameraLost = jest.fn();

beforeEach(() => {
  jest.restoreAllMocks();
  onCameraLost.mockReset();
  restartCamera = jest.spyOn(camera, 'restartCamera').mockResolvedValue(undefined);
});

describe('restartLocalCapture', () => {
  it("reprend la caméra sur l'objectif en cours", async () => {
    const room = fakeRoom();

    await restartLocalCapture(room, 'environment', onCameraLost);

    expect(restartCamera).toHaveBeenCalledWith(room, 'environment');
    expect(onCameraLost).not.toHaveBeenCalled();
  });

  it('redémarre aussi la capture du micro publié', async () => {
    // Mesuré sur appareil : `Recording active` passe à `false` en arrière-plan,
    // exactement comme la caméra est retirée. Les deux sources sont donc à
    // reprendre, pas seulement celle qui se voit.
    const { publication, restartTrack } = fakeMicrophone();

    await restartLocalCapture(fakeRoom(publication), 'user', onCameraLost);

    expect(restartTrack).toHaveBeenCalledTimes(1);
  });

  it('ne redémarre pas un micro que la personne a délibérément coupé', async () => {
    // La reprise rejoue l'état DÉSIRÉ, et `restartTrack()` recapture sans
    // regarder l'état coupé : la garde doit être ici.
    const { publication, restartTrack } = fakeMicrophone({ isMuted: true });

    await restartLocalCapture(fakeRoom(publication), 'user', onCameraLost);

    expect(restartTrack).not.toHaveBeenCalled();
  });

  it('redémarre même quand la capture se DIT encore vivante', async () => {
    // Ce test garde une DÉCISION, pas un détail : ne pas conditionner la
    // reprise à l'état apparent de la capture. Voir le bloc encadré de
    // `src/call/interruption.ts`.
    const { publication, restartTrack } = fakeMicrophone({
      capture: { readyState: 'live', muted: false, enabled: true },
    });

    await restartLocalCapture(fakeRoom(publication), 'user', onCameraLost);

    expect(restartTrack).toHaveBeenCalledTimes(1);
  });

  it("reprend le micro même quand la caméra n'est pas revenue, et le dit", async () => {
    // Sans isolation, une permission retirée sur l'une laisserait l'autre
    // définitivement muette.
    restartCamera.mockRejectedValue(new Error('caméra refusée'));
    const { publication, restartTrack } = fakeMicrophone();

    await restartLocalCapture(fakeRoom(publication), 'user', onCameraLost);

    expect(restartTrack).toHaveBeenCalledTimes(1);
    expect(onCameraLost).toHaveBeenCalledTimes(1);
  });

  it('ne rejette jamais, même sans rien reprendre', async () => {
    const { publication, restartTrack } = fakeMicrophone();
    restartTrack.mockRejectedValue(new Error('micro refusé'));

    await expect(
      restartLocalCapture(fakeRoom(publication), 'user', onCameraLost),
    ).resolves.toBeUndefined();
  });
});

describe('useInterruptionRecovery', () => {
  // `AppState` est un OBJET exporté : espionner une de ses méthodes mute
  // l'objet lui-même, que l'import nommé du module sous test partage. C'est ce
  // qui distingue ce cas du piège documenté sur `import * as RN` — là, `spyOn`
  // redéfinit la propriété sur une COPIE de namespace que le composant ne lit
  // jamais.
  //
  // Mais dans le préréglage Jest cette méthode est déjà un `jest.fn`, que
  // `jest.spyOn` rend tel quel : `jest.restoreAllMocks()` n'a donc rien à
  // restaurer, et le bouchon fuirait vers les tests suivants. Il est rendu à la
  // main. `mockImplementationOnce`, le choix de `lobby.spec.tsx`, ne convient
  // pas ici : le crochet se réabonne quand l'objectif change.
  const addEventListener = jest.mocked(AppState.addEventListener);
  const presetImplementation = addEventListener.getMockImplementation();

  afterEach(() => {
    addEventListener.mockImplementation(presetImplementation);
  });

  function captureListener(): { emit: (status: AppStateStatus) => void; remove: jest.Mock } {
    const remove = jest.fn();
    let listener: ((status: AppStateStatus) => void) | null = null;
    addEventListener.mockImplementation((_type, handler) => {
      listener = handler as (status: AppStateStatus) => void;
      return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    return {
      emit: (status: AppStateStatus): void => listener?.(status),
      remove,
    };
  }

  it("redémarre la capture au retour à l'avant-plan", async () => {
    const room = fakeRoom();
    const app = captureListener();

    await renderHook(() => useInterruptionRecovery(room, 'user', onCameraLost));
    app.emit('background');
    app.emit('active');

    expect(restartCamera).toHaveBeenCalledTimes(1);
  });

  it("ne redémarre rien tant que l'application n'a pas quitté l'avant-plan", async () => {
    // Sans cette garde, tout `active` reçu à froid recapturerait pour rien —
    // une coupure de capture visible à chaque événement.
    const room = fakeRoom();
    const app = captureListener();

    await renderHook(() => useInterruptionRecovery(room, 'user', onCameraLost));
    app.emit('active');

    expect(restartCamera).not.toHaveBeenCalled();
  });

  it("ne compte pas un passage par 'inactive' comme une interruption", async () => {
    // `'inactive'` est émis par iOS SEULEMENT, et pour des interactions
    // passagères : centre de contrôle, volet de notifications, aperçu du
    // sélecteur d'applications, bandeau d'appel entrant. Aucune ne retire la
    // capture — c'est `'background'` qui le fait, et lui seul.
    //
    // Sans cette distinction, chaque glissement du centre de contrôle
    // recapturerait au retour : une coupure d'une seconde pour un geste qui
    // n'a rien interrompu.
    const room = fakeRoom();
    const app = captureListener();

    await renderHook(() => useInterruptionRecovery(room, 'user', onCameraLost));
    app.emit('inactive');
    app.emit('active');

    expect(restartCamera).not.toHaveBeenCalled();
  });

  it("compte un 'inactive' qui MÈNE à 'background' comme une interruption", async () => {
    // iOS passe par `'inactive'` avant `'background'`. La seconde polarité :
    // ignorer `'inactive'` ne doit pas faire manquer l'arrière-plan qui suit.
    const room = fakeRoom();
    const app = captureListener();

    await renderHook(() => useInterruptionRecovery(room, 'user', onCameraLost));
    app.emit('inactive');
    app.emit('background');
    app.emit('inactive');
    app.emit('active');

    expect(restartCamera).toHaveBeenCalledTimes(1);
  });

  // Le réabonnement que provoque un changement d'objectif ne doit pas faire
  // oublier l'interruption en cours.
  it("reprend l'objectif choisi entre-temps", async () => {
    const room = fakeRoom();
    const app = captureListener();
    const view = await renderHook(
      (props: { facing: FacingMode }) => useInterruptionRecovery(room, props.facing, onCameraLost),
      { initialProps: { facing: 'user' } },
    );

    app.emit('background');
    await view.rerender({ facing: 'environment' });
    app.emit('active');

    expect(restartCamera).toHaveBeenCalledTimes(1);
    expect(restartCamera).toHaveBeenCalledWith(room, 'environment');
  });

  it('se désabonne au démontage', async () => {
    const room = fakeRoom();
    const app = captureListener();

    const view = await renderHook(() => useInterruptionRecovery(room, 'user', onCameraLost));
    // `unmount()` est asynchrone comme tout RNTL 14 : sans ce `await`, le
    // nettoyage de l'effet n'a pas encore tourné quand l'assertion lit l'espion.
    await view.unmount();

    expect(app.remove).toHaveBeenCalledTimes(1);
  });
});
