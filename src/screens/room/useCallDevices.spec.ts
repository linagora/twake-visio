import { act, renderHook } from '@testing-library/react-native';
import type { Room } from 'livekit-client';
import { AppState, type AppStateStatus } from 'react-native';

import * as camera from 'src/call/camera';
import * as media from 'src/call/media';
import { useCallDevices, type CallDevices } from 'src/screens/room/useCallDevices';

const ROOM = {
  localParticipant: { getTrackPublication: () => undefined },
} as unknown as Room;
const REFUSED = new Error('camera access denied');

let turnOn: jest.SpyInstance;
let turnOff: jest.SpyInstance;
let setMicrophone: jest.SpyInstance;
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
  setMicrophone = jest.spyOn(media, 'setMicrophoneEnabled').mockResolvedValue();
});

describe("les périphériques à l'entrée", () => {
  it("allume ce que l'on a choisi avant d'entrer", async () => {
    const devices = await join({ micOn: true, cameraOn: true });

    await act(async () => devices.current.openAtEntry());

    expect(setMicrophone).toHaveBeenCalledWith(ROOM, true);
    expect(turnOn).toHaveBeenCalledWith(ROOM, 'user');
    expect(devices.current).toMatchObject({ micOn: true, cameraOn: true, facing: 'user' });
  });

  it("n'allume pas ce que l'on a coupé", async () => {
    const devices = await join({ micOn: false, cameraOn: false });

    await act(async () => devices.current.openAtEntry());

    expect(setMicrophone).toHaveBeenCalledWith(ROOM, false);
    expect(turnOn).not.toHaveBeenCalled();
    expect(devices.current).toMatchObject({ micOn: false, cameraOn: false });
  });

  // La connexion est établie : une caméra qui manque n'est pas une réunion
  // manquée.
  it('entre sans image quand la caméra ne s’ouvre pas, et le dit', async () => {
    turnOn.mockRejectedValue(REFUSED);
    const devices = await join();

    await act(async () => devices.current.openAtEntry());

    expect(devices.current.cameraOn).toBe(false);
    expect(onNotice).toHaveBeenLastCalledWith('call.cameraUnavailable');
  });

  // Un appui sur « couper » pendant l'ouverture doit passer APRÈS elle. La
  // caméra se demande donc sans attendre le micro.
  it("demande la caméra sans attendre l'ouverture du micro", async () => {
    setMicrophone.mockReturnValue(new Promise(() => undefined));
    const devices = await join();

    await act(async () => {
      void devices.current.openAtEntry();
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
    // Un message d'échec resté à l'écran deviendrait faux.
    expect(onNotice).toHaveBeenLastCalledWith(null);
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

    expect(setMicrophone).toHaveBeenCalledWith(ROOM, !micOn);
    expect(devices.current.micOn).toBe(!micOn);
  });

  it('remet le bouton du micro où il était quand la commande échoue', async () => {
    setMicrophone.mockRejectedValue(new Error('hors ligne'));
    const devices = await join();

    await act(async () => devices.current.toggleMic());

    expect(devices.current.micOn).toBe(true);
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
