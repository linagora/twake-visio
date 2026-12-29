import { permissions } from '@livekit/react-native-webrtc';
import { ConnectionState, Track, TrackEvent, type Room } from 'livekit-client';

import { applyEffect } from 'src/call/backgroundEffect';
import { restartCamera, turnCameraOff, turnCameraOn } from 'src/call/camera';

// Le natif est la seule chose doublée : c'est par lui que passe l'effet, et une
// caméra ouverte sans lui est exactement le défaut que ce module referme.
jest.mock('expo-modules-core', () => {
  const native = { createCameraTrack: jest.fn(), setEffect: jest.fn() };
  return {
    ...jest.requireActual('expo-modules-core'),
    requireOptionalNativeModule: () => native,
  };
});

// Toutes les pistes ouvertes, publiées ou non : une piste que personne ne publie
// est justement celle qu'on oublie de fermer.
const mockOpened: { readonly stopped: boolean }[] = [];
jest.mock('@livekit/react-native-webrtc', () => {
  const double = jest.requireActual('../../__mocks__/@livekit/react-native-webrtc');
  return {
    ...double,
    MediaStreamTrack: class extends double.MediaStreamTrack {
      public constructor() {
        super();
        mockOpened.push(this as unknown as { stopped: boolean });
      }
    },
  };
});

const { createCameraTrack } = (
  jest.requireMock('expo-modules-core') as {
    requireOptionalNativeModule: () => { createCameraTrack: jest.Mock };
  }
).requireOptionalNativeModule();
const request = permissions.request as unknown as jest.Mock;

type Image = { readonly stopped: boolean; readonly stop: () => void };
type Sent = { track: Image; isMuted: boolean };

type Meeting = {
  readonly room: Room;
  readonly sent: () => Sent | undefined;
  readonly ordinary: jest.Mock;
  readonly negotiated: jest.Mock;
  readonly replaceTrack: jest.Mock;
  readonly notified: jest.Mock;
};

// Une séance réduite à ce qu'elle ENVOIE : `sent` est l'image que voient les
// autres, `ordinary` le chemin de LiveKit, sans effet. `negotiated` compte ce qui
// se négocie avec le serveur : une publication, un retrait, jamais un échange.
function openMeeting(): Meeting {
  let current: Sent | undefined;
  const ordinary = jest.fn(async () => undefined);
  const negotiated = jest.fn();
  const notified = jest.fn();
  const replaceTrack = jest.fn(async (image: Image) => {
    if (current !== undefined) current.track = image;
  });
  // La piste de LiveKit : la même tant que dure la publication, d'image en image.
  const published = {
    get isMuted() {
      return current?.isMuted;
    },
    get mediaStreamTrack() {
      return current?.track;
    },
    emit: (event: TrackEvent) => notified(event, current?.track),
    replaceTrack,
  };
  const room = {
    state: ConnectionState.Connected,
    localParticipant: {
      getTrackPublication: (source: Track.Source) =>
        source === Track.Source.Camera && current !== undefined ? { track: published } : undefined,
      publishTrack: async (track: Image) => {
        negotiated('publish');
        current = { track, isMuted: false };
      },
      unpublishTrack: async (_track: unknown, stopOnUnpublish: boolean) => {
        negotiated('unpublish');
        if (stopOnUnpublish) current?.track.stop();
        current = undefined;
      },
      setCameraEnabled: ordinary,
    },
  } as unknown as Room;
  return { negotiated, notified, ordinary, replaceTrack, room, sent: () => current };
}

const lenses = (): unknown[] => createCameraTrack.mock.calls.map((call) => call[3]);

beforeEach(() => {
  mockOpened.length = 0;
  createCameraTrack
    .mockReset()
    .mockImplementation(async () => ({ id: `piste-${Math.random()}`, deviceId: 'cam' }));
  request.mockReset().mockResolvedValue(true);
  applyEffect({ kind: 'none' });
});

describe('allumer la caméra', () => {
  it("envoie la piste qui porte l'effet, sur l'objectif demandé", async () => {
    const { room, sent, ordinary } = openMeeting();

    await turnCameraOn(room, 'environment');

    expect(sent()?.track.stopped).toBe(false);
    expect(lenses()).toEqual(['environment']);
    expect(ordinary).not.toHaveBeenCalled();
  });

  // Le changement d'objectif : deux caméras ouvertes se disputent le capteur, et
  // l'ancienne laisserait son témoin allumé.
  it("ferme l'objectif précédent", async () => {
    const { room, sent } = openMeeting();
    await turnCameraOn(room, 'user');
    const before = sent()?.track;

    await turnCameraOn(room, 'environment');

    expect(before?.stopped).toBe(true);
    expect(sent()?.track).not.toBe(before);
    expect(lenses()).toEqual(['user', 'environment']);
  });

  // Perdre un fond est un désagrément ; perdre la caméra est une panne.
  it("envoie la caméra ordinaire quand l'effet échoue", async () => {
    const { room, ordinary } = openMeeting();
    createCameraTrack.mockRejectedValue(new Error('natif en échec'));

    await turnCameraOn(room, 'environment');

    expect(ordinary).toHaveBeenCalledWith(true, { facingMode: 'environment' });
  });

  // La caméra ordinaire ne porte aucun effet : les autres verraient la pièce de
  // quelqu'un à qui l'app annonce un flou.
  it("échoue plutôt que d'envoyer une image sans le flou choisi", async () => {
    const { room, ordinary } = openMeeting();
    createCameraTrack.mockRejectedValue(new Error('natif en échec'));
    applyEffect({ kind: 'blur' });

    await expect(turnCameraOn(room, 'user')).rejects.toThrow();

    expect(ordinary).not.toHaveBeenCalled();
  });

  // Sans repli : la caméra ordinaire redemanderait aussitôt l'accès refusé.
  it("échoue quand l'accès est refusé, sans rien demander d'autre", async () => {
    const { room, sent, ordinary } = openMeeting();
    request.mockResolvedValue(false);

    await expect(turnCameraOn(room, 'user')).rejects.toThrow();

    expect(sent()).toBe(undefined);
    expect(ordinary).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  // LiveKit attendrait la connexion quinze secondes, caméra allumée.
  it("ferme l'objectif quand on a quitté la réunion pendant qu'il s'ouvrait", async () => {
    const { room, sent, ordinary } = openMeeting();
    createCameraTrack.mockImplementation(async () => {
      (room as { state: ConnectionState }).state = ConnectionState.Disconnected;
      return { id: 'piste', deviceId: 'cam' };
    });

    await turnCameraOn(room, 'user');

    expect(mockOpened).toHaveLength(1);
    expect(mockOpened[0]?.stopped).toBe(true);
    expect(sent()).toBe(undefined);
    expect(ordinary).not.toHaveBeenCalled();
  });

  // Une piste que LiveKit refuse n'appartient plus à personne : sans arrêt, la
  // caméra ordinaire ouvrirait un second objectif à côté du premier.
  it("ferme l'objectif quand la publication échoue", async () => {
    const { room, ordinary } = openMeeting();
    room.localParticipant.publishTrack = jest.fn().mockRejectedValue(new Error('refusée'));

    await turnCameraOn(room, 'user');

    expect(mockOpened[0]?.stopped).toBe(true);
    expect(ordinary).toHaveBeenCalledTimes(1);
  });
});

describe('couper la caméra', () => {
  it("n'envoie plus rien et ferme l'objectif", async () => {
    const { room, sent } = openMeeting();
    await turnCameraOn(room, 'user');
    const track = sent()?.track;

    await turnCameraOff(room);

    expect(sent()).toBe(undefined);
    expect(track?.stopped).toBe(true);
  });

  it('ne fait rien quand rien ne part', async () => {
    const { room, sent } = openMeeting();

    await expect(turnCameraOff(room)).resolves.toBeUndefined();

    expect(sent()).toBe(undefined);
  });

  // Les deux se croisaient sinon : la coupure ne trouvait rien à couper, puis
  // l'allumage aboutissait derrière un bouton « coupée ».
  it("coupe même une caméra en train de s'allumer", async () => {
    const { room, sent } = openMeeting();

    const opening = turnCameraOn(room, 'user');
    await turnCameraOff(room);
    await opening;

    expect(sent()).toBe(undefined);
  });

  it("reste possible après un allumage qui a échoué, et l'allumage suivant aussi", async () => {
    const { room, sent } = openMeeting();
    request.mockResolvedValueOnce(false);
    const refused = turnCameraOn(room, 'user');
    await expect(refused).rejects.toThrow();

    await turnCameraOff(room);
    await turnCameraOn(room, 'user');

    expect(sent()?.track.stopped).toBe(false);
  });
});

describe("reprendre la caméra au retour d'arrière-plan", () => {
  // Mesuré sur Android : `restartTrack` rouvrait la caméra ordinaire, et tout le
  // monde voyait la pièce de quelqu'un qui avait choisi le flou.
  it("la rouvre avec l'effet, sur le même objectif", async () => {
    const { room, sent, ordinary } = openMeeting();
    await turnCameraOn(room, 'environment');
    const before = sent()?.track;

    await restartCamera(room, 'environment');

    expect(before?.stopped).toBe(true);
    expect(sent()?.track.stopped).toBe(false);
    expect(lenses()).toEqual(['environment', 'environment']);
    expect(ordinary).not.toHaveBeenCalled();
  });

  // Mesuré sur Android : la liaison se rétablit au même instant. Une piste
  // republiée la faisait repartir de zéro, et la réunion se terminait parfois.
  it('ne négocie rien avec le serveur', async () => {
    const { room, negotiated } = openMeeting();
    await turnCameraOn(room, 'user');
    negotiated.mockClear();

    await restartCamera(room, 'user');

    expect(negotiated).not.toHaveBeenCalled();
  });

  // LiveKit n'annonce pas un échange d'image, et notre tuile resterait figée.
  it('fait redessiner notre propre image', async () => {
    const { room, notified, sent } = openMeeting();
    await turnCameraOn(room, 'user');

    await restartCamera(room, 'user');

    expect(notified.mock.calls).toEqual([[TrackEvent.Restarted, sent()?.track]]);
  });

  it("ferme l'objectif avant d'en rouvrir un", async () => {
    const { room, sent } = openMeeting();
    await turnCameraOn(room, 'user');
    const before = sent()?.track;
    let wasClosed: boolean | undefined;
    createCameraTrack.mockImplementation(async () => {
      wasClosed = before?.stopped;
      return { id: 'piste', deviceId: 'cam' };
    });

    await restartCamera(room, 'user');

    expect(wasClosed).toBe(true);
  });

  it("publie de nouveau quand l'image ne peut pas être échangée", async () => {
    const { room, replaceTrack, sent } = openMeeting();
    await turnCameraOn(room, 'user');
    replaceTrack.mockRejectedValue(new Error('refusée'));

    await restartCamera(room, 'user');

    expect(mockOpened.map(({ stopped }) => stopped)).toEqual([true, true, false]);
    expect(sent()?.track).toBe(mockOpened[2]);
  });

  it("ne rouvre pas l'objectif quand on a quitté la réunion entre-temps", async () => {
    const { room, replaceTrack } = openMeeting();
    await turnCameraOn(room, 'user');
    replaceTrack.mockImplementation(async () => {
      (room as { state: ConnectionState }).state = ConnectionState.Disconnected;
      throw new Error('plus publiée');
    });

    await restartCamera(room, 'user');

    expect(mockOpened.map(({ stopped }) => stopped)).toEqual([true, true]);
  });

  it('échoue plutôt que de revenir sans le flou choisi', async () => {
    const { room, ordinary } = openMeeting();
    applyEffect({ kind: 'blur' });
    await turnCameraOn(room, 'user');
    createCameraTrack.mockRejectedValue(new Error('natif en échec'));

    await expect(restartCamera(room, 'user')).rejects.toThrow();

    expect(ordinary).not.toHaveBeenCalled();
  });

  it("échoue quand l'accès a été retiré entre-temps", async () => {
    const { room, sent } = openMeeting();
    applyEffect({ kind: 'blur' });
    await turnCameraOn(room, 'user');
    request.mockResolvedValue(false);

    await expect(restartCamera(room, 'user')).rejects.toThrow();

    expect(sent()).toBe(undefined);
  });

  it('laisse coupée une caméra coupée', async () => {
    const { room, sent } = openMeeting();

    await restartCamera(room, 'user');

    expect(sent()).toBe(undefined);
    expect(createCameraTrack).not.toHaveBeenCalled();
  });

  it("laisse coupée une caméra qu'un organisateur a coupée", async () => {
    const { room, sent } = openMeeting();
    await turnCameraOn(room, 'user');
    const publication = sent();
    if (publication !== undefined) publication.isMuted = true;

    await restartCamera(room, 'user');

    expect(createCameraTrack).toHaveBeenCalledTimes(1);
    expect(sent()).toBe(publication);
  });
});
