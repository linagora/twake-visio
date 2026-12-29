import type { Room } from 'livekit-client';

import { createHiddenStore, HIDDEN_ROOM_EVENTS } from 'src/call/hiddenStore';

type Publication = { isDesired: boolean; readonly setSubscribed: jest.Mock };

// Le contrat de `RemoteTrackPublication` : `isDesired` suit ce que
// `setSubscribed` a demandé, et vaut vrai tant que rien ne l'a été.
function publication(): Publication {
  const track: Publication = {
    isDesired: true,
    setSubscribed: jest.fn((wanted: boolean) => {
      track.isDesired = wanted;
    }),
  };
  return track;
}

type RoomProbe = {
  readonly room: Room;
  readonly join: (identity: string, ...tracks: Publication[]) => void;
  readonly leave: (identity: string) => void;
  readonly emit: (event: string) => void;
  readonly subscribedEvents: () => string[];
};

function fakeRoom(): RoomProbe {
  const handlers = new Map<string, (() => void)[]>();
  const remoteParticipants = new Map<string, unknown>();
  const room = {
    remoteParticipants,
    on(event: string, handler: () => void): unknown {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
      return room;
    },
    off(event: string, handler: () => void): unknown {
      const left = (handlers.get(event) ?? []).filter((attached) => attached !== handler);
      if (left.length === 0) handlers.delete(event);
      else handlers.set(event, left);
      return room;
    },
  };
  return {
    room: room as unknown as Room,
    join: (identity, ...tracks) => {
      remoteParticipants.set(identity, {
        identity,
        trackPublications: new Map(tracks.map((track, index) => [`TR_${index}`, track])),
      });
    },
    leave: (identity) => {
      remoteParticipants.delete(identity);
    },
    emit: (event) => {
      for (const handler of Array.from(handlers.get(event) ?? [])) handler();
    },
    subscribedEvents: () => Array.from(handlers.keys()),
  };
}

describe('createHiddenStore', () => {
  it('ne masque personne au départ', () => {
    const { room } = fakeRoom();

    expect(createHiddenStore(room).getSnapshot().size).toBe(0);
  });

  it('coupe l’image et le son de la personne masquée, et de personne d’autre', () => {
    const { room, join } = fakeRoom();
    const camera = publication();
    const microphone = publication();
    const other = publication();
    join('PA_1', camera, microphone);
    join('PA_2', other);
    const store = createHiddenStore(room);

    store.toggle('PA_1');

    expect(Array.from(store.getSnapshot())).toEqual(['PA_1']);
    expect(camera.setSubscribed).toHaveBeenCalledWith(false);
    expect(microphone.setSubscribed).toHaveBeenCalledWith(false);
    expect(other.setSubscribed).not.toHaveBeenCalled();
  });

  it('les rend quand on l’affiche à nouveau', () => {
    const { room, join } = fakeRoom();
    const camera = publication();
    join('PA_1', camera);
    const store = createHiddenStore(room);
    store.toggle('PA_1');

    store.toggle('PA_1');

    expect(store.getSnapshot().size).toBe(0);
    expect(camera.setSubscribed).toHaveBeenLastCalledWith(true);
  });

  it.each(HIDDEN_ROOM_EVENTS)('coupe aussi ce qu’elle publie ensuite (%s)', (event) => {
    const { room, join, emit } = fakeRoom();
    join('PA_1', publication());
    const store = createHiddenStore(room);
    store.toggle('PA_1');
    const screenShare = publication();
    join('PA_1', screenShare);

    emit(event);

    expect(screenShare.setSubscribed).toHaveBeenCalledWith(false);
  });

  // Chaque appel part au serveur : sans la garde, chaque piste publiée par
  // n'importe qui redemanderait la même chose pour chaque personne masquée.
  it('ne redemande pas ce qui est déjà coupé', () => {
    const { room, join, emit } = fakeRoom();
    const camera = publication();
    join('PA_1', camera);
    const store = createHiddenStore(room);
    store.toggle('PA_1');

    for (const event of HIDDEN_ROOM_EVENTS) emit(event);

    expect(camera.setSubscribed).toHaveBeenCalledTimes(1);
  });

  it('garde masquée une personne sortie, qui peut revenir', () => {
    const { room, join, leave, emit } = fakeRoom();
    join('PA_1', publication());
    const store = createHiddenStore(room);
    leave('PA_1');

    store.toggle('PA_1');
    const back = publication();
    join('PA_1', back);
    for (const event of HIDDEN_ROOM_EVENTS) emit(event);

    expect(back.setSubscribed).toHaveBeenCalledWith(false);
  });

  it('avertit ses abonnés, jusqu’à leur désabonnement', () => {
    const { room } = fakeRoom();
    const store = createHiddenStore(room);
    const onChange = jest.fn();
    const unsubscribe = store.subscribe(onChange);

    store.toggle('PA_1');
    expect(onChange).toHaveBeenCalledTimes(1);

    unsubscribe();
    store.toggle('PA_2');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('rend la même valeur tant que rien ne bouge, et une autre ensuite', () => {
    const { room } = fakeRoom();
    const store = createHiddenStore(room);
    const before = store.getSnapshot();
    expect(store.getSnapshot()).toBe(before);

    store.toggle('PA_1');

    expect(store.getSnapshot()).not.toBe(before);
  });

  it('détache tout ce qu’il a attaché', () => {
    const { room, subscribedEvents } = fakeRoom();
    const store = createHiddenStore(room);
    expect(subscribedEvents()).toEqual([...HIDDEN_ROOM_EVENTS]);

    store.dispose();

    expect(subscribedEvents()).toEqual([]);
  });
});
