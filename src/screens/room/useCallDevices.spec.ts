import { act, renderHook } from '@testing-library/react-native';
import { ConnectionState, RoomEvent, Track, type Room } from 'livekit-client';
import { AppState, type AppStateStatus } from 'react-native';

import * as callService from 'src/call/callService';
import * as camera from 'src/call/camera';
import * as microphone from 'src/call/microphone';
import { useCallDevices, type CallDevices } from 'src/screens/room/useCallDevices';

type Listener = (...args: readonly unknown[]) => void;

let listeners: readonly (readonly [string, Listener])[] = [];
const ROOM = {
  state: ConnectionState.Connected,
  localParticipant: { getTrackPublication: () => undefined },
  on(event: string, listener: Listener): unknown {
    listeners = [...listeners, [event, listener]];
    return this;
  },
  off(event: string, listener: Listener): unknown {
    listeners = listeners.filter(([name, other]) => name !== event || other !== listener);
    return this;
  },
} as unknown as Room & { state: ConnectionState };
const REFUSED = new Error('camera access denied');

let turnOn: jest.SpyInstance;
let turnOff: jest.SpyInstance;
let micOnCall: jest.SpyInstance;
let micOffCall: jest.SpyInstance;
let announce: jest.SpyInstance;
const onNotice = jest.fn();

async function join(entry: { micOn?: boolean; cameraOn?: boolean } = {}): Promise<{
  current: CallDevices;
}> {
  const chosen = { micOn: entry.micOn ?? true, cameraOn: entry.cameraOn ?? true };
  const { result } = await renderHook(() => useCallDevices(ROOM, chosen, onNotice));
  return result;
}

beforeEach(() => {
  jest.restoreAllMocks();
  onNotice.mockReset();
  turnOn = jest.spyOn(camera, 'turnCameraOn').mockResolvedValue();
  turnOff = jest.spyOn(camera, 'turnCameraOff').mockResolvedValue();
  micOnCall = jest.spyOn(microphone, 'turnMicrophoneOn').mockResolvedValue();
  micOffCall = jest.spyOn(microphone, 'turnMicrophoneOff').mockResolvedValue();
  announce = jest.spyOn(callService, 'startCallService').mockResolvedValue();
  ROOM.state = ConnectionState.Connected;
  listeners = [];
});

describe("les périphériques à l'entrée", () => {
  it("allume ce que l'on a choisi avant d'entrer", async () => {
    const devices = await join({ micOn: true, cameraOn: true });

    await act(async () => devices.current.openAtEntry(true));

    expect(micOnCall).toHaveBeenCalledWith(ROOM);
    expect(turnOn).toHaveBeenCalledWith(ROOM, 'user');
    expect(devices.current).toMatchObject({ micOn: true, cameraOn: true, facing: 'user' });
  });

  // Le micro refusé n'est pas un échec ici : on n'en voulait pas.
  it.each([true, false])("n'allume pas ce que l'on a coupé (micro accordé : %s)", async (isOk) => {
    const devices = await join({ micOn: false, cameraOn: false });

    await act(async () => devices.current.openAtEntry(isOk));

    expect(micOnCall).not.toHaveBeenCalled();
    expect(turnOn).not.toHaveBeenCalled();
    expect(devices.current).toMatchObject({ micOn: false, cameraOn: false });
    expect(onNotice).not.toHaveBeenCalled();
  });

  // On vient aussi pour écouter. Ouvrir quand même le micro reposerait à la
  // personne la question à laquelle elle vient de répondre.
  it('entre micro coupé quand son accès vient d’être refusé, et le dit', async () => {
    const devices = await join();

    await act(async () => devices.current.openAtEntry(false));

    expect(devices.current).toMatchObject({ micOn: false, cameraOn: true });
    expect(onNotice).toHaveBeenLastCalledWith('call.microphoneUnavailable');
    expect(micOnCall).not.toHaveBeenCalled();
  });

  it('entre micro coupé quand il ne s’ouvre pas, et le dit', async () => {
    micOnCall.mockRejectedValue(REFUSED);
    const devices = await join();

    await act(async () => devices.current.openAtEntry(true));

    expect(devices.current).toMatchObject({ micOn: false, cameraOn: true });
    expect(onNotice).toHaveBeenLastCalledWith('call.microphoneUnavailable');
  });

  // La connexion est établie : une caméra qui manque n'est pas une réunion
  // manquée.
  it('entre sans image quand la caméra ne s’ouvre pas, et le dit', async () => {
    turnOn.mockRejectedValue(REFUSED);
    const devices = await join();

    await act(async () => devices.current.openAtEntry(true));

    expect(devices.current.cameraOn).toBe(false);
    expect(onNotice).toHaveBeenLastCalledWith('call.cameraUnavailable');
  });

  // Un appui sur « couper » pendant l'ouverture doit passer APRÈS elle. La
  // caméra se demande donc sans attendre le micro.
  it("demande la caméra sans attendre l'ouverture du micro", async () => {
    micOnCall.mockReturnValue(new Promise(() => undefined));
    const devices = await join();

    await act(async () => {
      void devices.current.openAtEntry(true);
    });

    expect(turnOn).toHaveBeenCalledWith(ROOM, 'user');
  });
});

describe('les deux bascules', () => {
  it('coupe puis rallume la caméra', async () => {
    const devices = await join();

    await act(async () => devices.current.toggleCamera());
    expect(devices.current.cameraOn).toBe(false);
    expect(turnOff).toHaveBeenCalledWith(ROOM);
    expect(turnOn).not.toHaveBeenCalled();

    await act(async () => devices.current.toggleCamera());
    expect(devices.current.cameraOn).toBe(true);
    expect(turnOn).toHaveBeenCalledWith(ROOM, 'user');
  });

  // Un message d'échec resté à l'écran deviendrait faux.
  it.each([
    ['la caméra', (devices: CallDevices) => devices.toggleCamera()],
    ['le micro', (devices: CallDevices) => devices.toggleMic()],
    ["l'objectif", (devices: CallDevices) => void devices.changeFacing('environment')],
  ])("efface le message du dernier échec dès qu'on touche %s", async (_label, touch) => {
    const devices = await join();

    await act(async () => touch(devices.current));

    expect(onNotice.mock.calls).toEqual([[null]]);
  });

  // Le bouton ne doit jamais annoncer une caméra qui ne filme pas, ni l'inverse.
  it('revient à « coupée » quand la caméra ne s’ouvre pas, et le dit', async () => {
    turnOn.mockRejectedValue(REFUSED);
    const devices = await join({ cameraOn: false });

    await act(async () => devices.current.toggleCamera());

    expect(devices.current.cameraOn).toBe(false);
    expect(onNotice).toHaveBeenLastCalledWith('call.cameraUnavailable');
  });

  it('reste « allumée » quand la caméra ne se coupe pas', async () => {
    turnOff.mockRejectedValue(new Error('hors ligne'));
    const devices = await join();

    await act(async () => devices.current.toggleCamera());

    expect(devices.current.cameraOn).toBe(true);
  });

  it.each([true, false])('bascule le micro, parti de %s', async (micOn) => {
    const devices = await join({ micOn });

    await act(async () => devices.current.toggleMic());

    expect(micOnCall).toHaveBeenCalledTimes(micOn ? 0 : 1);
    expect(micOffCall).toHaveBeenCalledTimes(micOn ? 1 : 0);
    expect(devices.current.micOn).toBe(!micOn);
  });

  it('reste « allumé » quand le micro ne se coupe pas', async () => {
    micOffCall.mockRejectedValue(new Error('hors ligne'));
    const devices = await join({ micOn: true });

    await act(async () => devices.current.toggleMic());

    expect(devices.current.micOn).toBe(true);
  });

  it('revient à « coupé » quand le micro ne s’ouvre pas, et le dit', async () => {
    micOnCall.mockRejectedValue(REFUSED);
    const devices = await join({ micOn: false });

    await act(async () => devices.current.toggleMic());

    expect(devices.current.micOn).toBe(false);
    expect(onNotice).toHaveBeenLastCalledWith('call.microphoneUnavailable');
  });
});

// Un organisateur peut couper notre micro. Le bouton restait « allumé » : on
// parlait sans être entendu, et rien ne le disait.
describe("le micro coupé par quelqu'un d'autre", () => {
  async function report(event: RoomEvent, source: Track.Source, who: unknown): Promise<void> {
    const publication = { source, isMuted: event === RoomEvent.TrackMuted };
    await act(async () =>
      listeners
        .filter(([name]) => name === event)
        .forEach(([, listen]) => listen(publication, who)),
    );
  }

  it.each([
    [RoomEvent.TrackMuted, true, false],
    [RoomEvent.TrackUnmuted, false, true],
  ])('fait suivre le bouton (%s)', async (event, before, after) => {
    const devices = await join({ micOn: before });

    await report(event, Track.Source.Microphone, ROOM.localParticipant);

    expect(devices.current.micOn).toBe(after);
  });

  it.each([
    ['la caméra', Track.Source.Camera, () => ROOM.localParticipant],
    ["le micro d'un autre", Track.Source.Microphone, () => ({})],
  ])('ne suit pas %s', async (_label, source, who) => {
    const devices = await join({ micOn: true });

    await report(RoomEvent.TrackMuted, source, who());

    expect(devices.current.micOn).toBe(true);
  });

  it("ne suit plus rien une fois l'écran fermé", async () => {
    const chosen = { micOn: true, cameraOn: true };
    const { unmount } = await renderHook(() => useCallDevices(ROOM, chosen, onNotice));
    expect(listeners).toHaveLength(2);

    await unmount();

    expect(listeners).toEqual([]);
  });
});

// Android ne laisse en arrière-plan que ce que le service de premier plan
// annonce, et il n'annonce que les accès accordés.
describe("l'accès donné en séance", () => {
  const TOUCHES = [
    ['la caméra', (devices: CallDevices) => devices.toggleCamera()],
    ['le micro', (devices: CallDevices) => devices.toggleMic()],
  ] as const;

  it.each(TOUCHES)("s'annonce au service quand %s s'ouvre", async (_label, touch) => {
    const devices = await join({ micOn: false, cameraOn: false });

    await act(async () => touch(devices.current));

    expect(announce).toHaveBeenCalledTimes(1);
  });

  // Une invite laissée longtemps à l'écran provoque une reconnexion. On n'a pas
  // quitté pour autant : mesuré, le service ne démarrait jamais.
  it.each(TOUCHES)("s'annonce aussi pendant une reconnexion (%s)", async (_label, touch) => {
    const devices = await join({ micOn: false, cameraOn: false });
    ROOM.state = ConnectionState.SignalReconnecting;

    await act(async () => touch(devices.current));

    expect(announce).toHaveBeenCalledTimes(1);
  });

  // Le service arrêté au départ repartirait, et sa notification avec lui.
  it.each(TOUCHES)("ne s'annonce plus quand on a quitté (%s)", async (_label, touch) => {
    const devices = await join({ micOn: false, cameraOn: false });
    ROOM.state = ConnectionState.Disconnected;

    await act(async () => touch(devices.current));

    expect(announce).not.toHaveBeenCalled();
  });

  it.each(TOUCHES)("ne s'annonce pas quand il est refusé (%s)", async (_label, touch) => {
    turnOn.mockRejectedValue(REFUSED);
    micOnCall.mockRejectedValue(REFUSED);
    const devices = await join({ micOn: false, cameraOn: false });

    await act(async () => touch(devices.current));

    expect(announce).not.toHaveBeenCalled();
  });
});

describe("le changement d'objectif", () => {
  it("ouvre l'objectif demandé", async () => {
    const devices = await join();

    await act(async () => {
      await expect(devices.current.changeFacing('environment')).resolves.toBe(true);
    });

    expect(turnOn).toHaveBeenCalledWith(ROOM, 'environment');
    expect(devices.current).toMatchObject({ cameraOn: true, facing: 'environment' });
  });

  // Mesuré sur Android : choisir un objectif, caméra coupée, ENVOYAIT l'image
  // pendant que le bouton disait « coupée ».
  it("caméra coupée, retient l'objectif sans rien envoyer", async () => {
    const devices = await join({ cameraOn: false });

    await act(async () => {
      await expect(devices.current.changeFacing('environment')).resolves.toBe(true);
    });
    expect(turnOn).not.toHaveBeenCalled();
    expect(devices.current).toMatchObject({ cameraOn: false, facing: 'environment' });

    await act(async () => devices.current.toggleCamera());
    expect(turnOn).toHaveBeenCalledWith(ROOM, 'environment');
  });

  it('coupe la caméra quand l’objectif ne s’ouvre pas, et le dit', async () => {
    turnOn.mockRejectedValue(REFUSED);
    const devices = await join();

    await act(async () => {
      await expect(devices.current.changeFacing('environment')).resolves.toBe(false);
    });

    expect(devices.current).toMatchObject({ cameraOn: false, facing: 'user' });
    expect(onNotice).toHaveBeenLastCalledWith('call.cameraUnavailable');
  });
});

describe("au retour d'arrière-plan", () => {
  it("reprend l'objectif en service, et coupe une caméra qui ne revient pas", async () => {
    let change: (status: AppStateStatus) => void = () => undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      change = listener as (status: AppStateStatus) => void;
      return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    const restart = jest.spyOn(camera, 'restartCamera').mockRejectedValue(REFUSED);
    const devices = await join();
    await act(async () => {
      await devices.current.changeFacing('environment');
    });

    await act(async () => {
      change('background');
      change('active');
    });

    expect(restart).toHaveBeenCalledWith(ROOM, 'environment');
    expect(devices.current.cameraOn).toBe(false);
    expect(onNotice).toHaveBeenLastCalledWith('call.cameraUnavailable');
  });
});
