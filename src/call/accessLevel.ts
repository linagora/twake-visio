import { RoomEvent } from 'livekit-client';
import type { Room } from 'livekit-client';

import { readMetadata } from 'src/call/roomMetadata';
import type { AccessLevel } from 'src/call/types';

const ACCESS_LEVELS: readonly AccessLevel[] = ['public', 'trusted', 'restricted'];

// `Reconnected` pour la même raison que `RECORDING_EVENTS` : ce qui change
// pendant une reconnexion peut n'être jamais annoncé.
const ACCESS_LEVEL_EVENTS = [RoomEvent.RoomMetadataChanged, RoomEvent.Reconnected] as const;

/**
 * Le niveau d'accès que Meet écrit dans le salon quand un organisateur le change
 * pendant la réunion. `null` tant qu'il n'a pas changé : c'est celui de l'entrée.
 */
export function readAccessLevel(metadata: string | undefined): AccessLevel | null {
  const level = readMetadata(metadata)?.['access_level'];
  return ACCESS_LEVELS.find((known) => known === level) ?? null;
}

/** Prévient quand il a pu changer, et rend de quoi ne plus l'être. */
export function onAccessLevelChange(room: Room, listener: () => void): () => void {
  for (const event of ACCESS_LEVEL_EVENTS) room.on(event, listener);
  return () => {
    for (const event of ACCESS_LEVEL_EVENTS) room.off(event, listener);
  };
}
