import { RoomEvent, type Room } from 'livekit-client';

import { onAccessLevelChange, readAccessLevel } from 'src/call/accessLevel';

function makeRoom(): { room: Room; emit: (event: string) => void; listeners: () => number } {
  const handlers: [string, () => void][] = [];
  return {
    room: {
      on: (event: string, handler: () => void) => handlers.push([event, handler]),
      off: (event: string, handler: () => void) => {
        const index = handlers.findIndex(([name, each]) => name === event && each === handler);
        if (index !== -1) handlers.splice(index, 1);
      },
    } as unknown as Room,
    emit: (event) => handlers.filter(([name]) => name === event).forEach(([, run]) => run()),
    listeners: () => handlers.length,
  };
}

describe('readAccessLevel', () => {
  it.each(['public', 'trusted', 'restricted'] as const)('lit le niveau %s', (level) => {
    expect(readAccessLevel(JSON.stringify({ access_level: level, configuration: {} }))).toBe(level);
  });

  // Meet n'écrit le niveau que lorsqu'il change : le plus souvent, il n'y est pas.
  it.each([
    ['sans métadonnées', undefined],
    ['sans le niveau', JSON.stringify({ recording_status: 'started' })],
    ['avec un niveau inconnu', JSON.stringify({ access_level: 'secret' })],
    ["sur ce qui n'est pas du JSON", 'pas du json'],
  ])('ne dit rien %s', (_label, metadata) => {
    expect(readAccessLevel(metadata)).toBe(null);
  });
});

describe('onAccessLevelChange', () => {
  // Pendant une reconnexion, LiveKit jette les annonces : la relecture au retour
  // est la seule façon d'apprendre ce qui a changé entre-temps.
  it.each([RoomEvent.RoomMetadataChanged, RoomEvent.Reconnected])('prévient sur %s', (event) => {
    const { room, emit } = makeRoom();
    const listener = jest.fn();
    onAccessLevelChange(room, listener);

    emit(event);

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("n'écoute plus rien une fois arrêté", () => {
    const { room, emit, listeners } = makeRoom();
    const listener = jest.fn();

    onAccessLevelChange(room, listener)();
    emit(RoomEvent.RoomMetadataChanged);

    expect(listener).not.toHaveBeenCalled();
    expect(listeners()).toBe(0);
  });
});
