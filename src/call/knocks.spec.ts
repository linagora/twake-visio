import { RoomEvent } from 'livekit-client';
import type { Room } from 'livekit-client';

import { onKnock } from 'src/call/knocks';

type Handler = (payload: Uint8Array) => void;

function fakeRoom(): { room: Room; handlers: Set<Handler>; receive: (text: string) => void } {
  const handlers = new Set<Handler>();
  const room = {
    on: (event: string, handler: Handler) => {
      if (event === RoomEvent.DataReceived) handlers.add(handler);
    },
    off: (event: string, handler: Handler) => {
      if (event === RoomEvent.DataReceived) handlers.delete(handler);
    },
  };
  return {
    room: room as unknown as Room,
    handlers,
    receive: (text) => handlers.forEach((handler) => handler(new TextEncoder().encode(text))),
  };
}

describe('onKnock', () => {
  it('prévient quand le serveur annonce que quelqu’un frappe', () => {
    const { room, receive } = fakeRoom();
    const listener = jest.fn();
    onKnock(room, listener);

    receive(JSON.stringify({ type: 'participantWaiting' }));

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['une autre annonce de Meet', JSON.stringify({ type: 'participantMuted' })],
    ['un texte qui n’est pas du JSON', 'participantWaiting'],
    ['un JSON qui n’est pas un objet', JSON.stringify('participantWaiting')],
    ['un JSON nul', 'null'],
  ])('ignore %s', (_label, text) => {
    const { room, receive } = fakeRoom();
    const listener = jest.fn();
    onKnock(room, listener);

    receive(text);

    expect(listener).not.toHaveBeenCalled();
  });

  it('se détache de la salle quand on n’écoute plus', () => {
    const { room, handlers } = fakeRoom();

    onKnock(room, jest.fn())();

    expect(handlers.size).toBe(0);
  });
});
