import { ConnectionState, DisconnectReason, Room, RoomEvent, setLogLevel } from 'livekit-client';

import { ignoreOwnLeave } from 'src/call/ownLeave';

// Le VRAI moteur de LiveKit, réseau excepté : le défaut est chez lui, un double
// ne le montrerait pas. Rougit aussi le jour où une montée de version déplace ce
// que `ignoreOwnLeave` touche.
type Engine = {
  readonly client: {
    onLeave?: (leave: { action: number; reason: DisconnectReason }) => void;
    sendLeave: () => Promise<void>;
  };
  join: () => Promise<never>;
  restartConnection: () => Promise<void>;
  setupSignalClientCallbacks: () => void;
};

const ACTION_DISCONNECT = 0;

// Une réunion en cours. `ended` reçoit ce que l'application reçoit : le motif de
// la fin de réunion.
function joinedRoom(): { room: Room; engine: Engine; ended: jest.Mock } {
  const room = new Room();
  const engine = room.engine as unknown as Engine;
  room.state = ConnectionState.Connected;
  Object.assign(engine, {
    _isClosed: false,
    signalOpts: {},
    token: 'jeton',
    url: 'wss://livekit.example.org',
  });
  engine.setupSignalClientCallbacks();
  Object.defineProperty(engine.client, 'isDisconnected', { value: false });
  // Le serveur accuse réception de notre départ avant que l'ancienne liaison ne
  // soit refermée.
  engine.client.sendLeave = async () => {
    engine.client.onLeave?.({
      action: ACTION_DISCONNECT,
      reason: DisconnectReason.CLIENT_INITIATED,
    });
  };
  engine.join = () => Promise.reject(new Error('pas de réseau ici'));
  const ended = jest.fn();
  room.on(RoomEvent.Disconnected, ended);
  return { ended, engine, room };
}

const restart = (engine: Engine): Promise<void> =>
  engine.restartConnection().catch(() => undefined);

beforeAll(() => setLogLevel('silent'));

describe('ignoreOwnLeave', () => {
  // Le défaut de la bibliothèque, pour témoin. Le jour où ce test échoue, elle
  // l'a corrigé et ce module n'a plus de raison d'être.
  it('sans lui, repartir de zéro met fin à la réunion', async () => {
    const { ended, engine } = joinedRoom();

    await restart(engine);

    expect(ended).toHaveBeenCalledWith(DisconnectReason.CLIENT_INITIATED);
  });

  it('laisse repartir la liaison malgré la réponse du serveur', async () => {
    const { ended, engine, room } = joinedRoom();
    ignoreOwnLeave(room);

    await restart(engine);

    expect(room.state).toBe(ConnectionState.Reconnecting);
    expect(ended).not.toHaveBeenCalled();
  });

  // Une expulsion, ou une réunion fermée par l'organisateur.
  it("n'empêche pas le serveur de nous faire sortir en temps normal", () => {
    const { ended, engine, room } = joinedRoom();
    ignoreOwnLeave(room);

    engine.client.onLeave?.({
      action: ACTION_DISCONNECT,
      reason: DisconnectReason.PARTICIPANT_REMOVED,
    });

    expect(ended).toHaveBeenCalledWith(DisconnectReason.PARTICIPANT_REMOVED);
  });
});
