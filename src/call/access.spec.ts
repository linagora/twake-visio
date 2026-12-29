import { permissions } from '@livekit/react-native-webrtc';
import { ConnectionState, RoomEvent, type Room } from 'livekit-client';

import { orGiveUp, requestAccess } from 'src/call/access';

const request = permissions.request as unknown as jest.Mock;

let listeners: readonly (() => void)[] = [];
const ROOM = {
  state: ConnectionState.Connected,
  on(event: string, listener: () => void): void {
    if (event === RoomEvent.ConnectionStateChanged) listeners = [...listeners, listener];
  },
  off(_event: string, listener: () => void): void {
    listeners = listeners.filter((other) => other !== listener);
  },
} as unknown as Room & { state: ConnectionState };

function become(state: ConnectionState): void {
  ROOM.state = state;
  listeners.forEach((listener) => listener());
}

// L'issue d'une demande, observée sans l'attendre.
function watch(work: Promise<unknown>): { outcome: string } {
  const seen = { outcome: 'en attente' };
  work.then(
    (value) => (seen.outcome = String(value)),
    (error: Error) => (seen.outcome = error.message),
  );
  return seen;
}

beforeEach(() => {
  jest.useFakeTimers();
  listeners = [];
  ROOM.state = ConnectionState.Connected;
  request.mockReset();
});

afterEach(() => {
  jest.useRealTimers();
});

function answerAfter(ms: number, isGranted: boolean): void {
  request.mockImplementation(
    () => new Promise((resolve) => setTimeout(() => resolve(isGranted), ms)),
  );
}

describe("l'accès demandé en séance", () => {
  it.each(['camera', 'microphone'] as const)('demande %s', async (name) => {
    answerAfter(0, true);

    const seen = watch(requestAccess(ROOM, name));
    await jest.advanceTimersByTimeAsync(0);

    expect(request.mock.calls).toEqual([[{ name }]]);
    // Aucune invite n'est apparue : rien à attendre.
    expect(seen.outcome).toBe('true');
  });

  // L'invite a suspendu l'application : au retour, LiveKit constate son silence
  // et se reconnecte. Publier avant la fin perd la piste.
  it("attend la fin d'une reconnexion que l'invite a provoquée", async () => {
    answerAfter(12_000, true);

    const seen = watch(requestAccess(ROOM, 'microphone'));
    await jest.advanceTimersByTimeAsync(12_100);
    become(ConnectionState.SignalReconnecting);
    await jest.advanceTimersByTimeAsync(5000);
    become(ConnectionState.Reconnecting);
    await jest.advanceTimersByTimeAsync(0);
    expect(seen.outcome).toBe('en attente');

    become(ConnectionState.Connected);
    await jest.advanceTimersByTimeAsync(0);

    expect(seen.outcome).toBe('true');
    expect(listeners).toEqual([]);
  });

  it("rend la main après l'invite quand la liaison a tenu", async () => {
    answerAfter(3000, true);

    const seen = watch(requestAccess(ROOM, 'camera'));
    await jest.advanceTimersByTimeAsync(3500);
    expect(seen.outcome).toBe('en attente');
    await jest.advanceTimersByTimeAsync(600);

    expect(seen.outcome).toBe('true');
  });

  // On a quitté pendant la reconnexion : attendre une liaison qui ne viendra
  // plus bloquerait la file des commandes.
  it('rend la main quand la séance se ferme', async () => {
    answerAfter(12_000, true);

    const seen = watch(requestAccess(ROOM, 'microphone'));
    await jest.advanceTimersByTimeAsync(12_100);
    become(ConnectionState.Reconnecting);
    await jest.advanceTimersByTimeAsync(2000);
    become(ConnectionState.Disconnected);
    await jest.advanceTimersByTimeAsync(0);

    expect(seen.outcome).toBe('true');
  });

  it("dit le refus aussitôt, sans rien attendre d'autre", async () => {
    answerAfter(3000, false);

    const seen = watch(requestAccess(ROOM, 'microphone'));
    await jest.advanceTimersByTimeAsync(3000);

    expect(seen.outcome).toBe('false');
  });
});

describe('une publication', () => {
  it('rend ce que LiveKit rend, et laisse filer la limite', async () => {
    const seen = watch(orGiveUp(Promise.resolve('publiée')));
    await jest.advanceTimersByTimeAsync(0);

    expect(seen.outcome).toBe('publiée');
    expect(jest.getTimerCount()).toBe(0);
  });

  it("rend l'échec de LiveKit tel quel", async () => {
    const seen = watch(orGiveUp(Promise.reject(new Error('refusée'))));
    await jest.advanceTimersByTimeAsync(0);

    expect(seen.outcome).toBe('refusée');
  });

  // Quinze secondes sans liaison sont le délai de LiveKit : les couper avant
  // ferait échouer une publication qui allait partir.
  it('abandonne celle que LiveKit ne termine jamais', async () => {
    const seen = watch(orGiveUp(new Promise(() => undefined)));

    await jest.advanceTimersByTimeAsync(16_000);
    expect(seen.outcome).toBe('en attente');
    await jest.advanceTimersByTimeAsync(5000);

    expect(seen.outcome).toBe('publication lost');
  });
});
