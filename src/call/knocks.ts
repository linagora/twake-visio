import { RoomEvent } from 'livekit-client';
import type { Room } from 'livekit-client';

// L'annonce que Meet envoie à TOUT le salon quand quelqu'un arrive en salle
// d'attente. Elle ne dit pas qui : la liste se demande ensuite au serveur, qui
// vérifie le droit de l'appelant.
const KNOCK_TYPE = 'participantWaiting';

function isKnock(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text);
    return (
      typeof value === 'object' && value !== null && 'type' in value && value.type === KNOCK_TYPE
    );
  } catch {
    return false;
  }
}

/** Prévient à chaque annonce, et rend de quoi ne plus l'être. */
export function onKnock(room: Room, listener: () => void): () => void {
  const handleData = (payload: Uint8Array): void => {
    if (isKnock(new TextDecoder().decode(payload))) listener();
  };
  room.on(RoomEvent.DataReceived, handleData);
  return () => {
    room.off(RoomEvent.DataReceived, handleData);
  };
}
