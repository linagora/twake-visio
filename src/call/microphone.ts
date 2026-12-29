import type { Room } from 'livekit-client';

import { orGiveUp, requestAccess } from 'src/call/access';

// Rejette quand l'accès est refusé, ou quand la piste ne part pas : mieux vaut un
// bouton « coupé » que quelqu'un qui parle dans le vide.
export async function turnMicrophoneOn(room: Room): Promise<void> {
  if (!(await requestAccess(room, 'microphone'))) throw new Error('microphone access denied');
  const publication = await orGiveUp(room.localParticipant.setMicrophoneEnabled(true));
  // LiveKit ne jette pas quand une publication précédente s'est perdue : il
  // attend, puis ne rend rien.
  if (publication === undefined) throw new Error('microphone not published');
}

export async function turnMicrophoneOff(room: Room): Promise<void> {
  await room.localParticipant.setMicrophoneEnabled(false);
}
