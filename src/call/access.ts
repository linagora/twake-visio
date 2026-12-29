import { permissions } from '@livekit/react-native-webrtc';
import { ConnectionState, RoomEvent, type Room } from 'livekit-client';

// En dessous, aucune invite n'est apparue : l'accès était déjà décidé.
const PROMPT_MS = 1000;
// Ce qu'il faut à LiveKit, l'invite refermée, pour constater son silence.
const RECOVERY_MS = 1000;
// LiveKit renonce plus tôt (quinze secondes sans liaison, dix sans réponse du
// serveur), mais une reconnexion complète l'empêche de le dire.
const PUBLISH_LIMIT_MS = 20_000;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function isReconnecting(room: Room): boolean {
  return room.state !== ConnectionState.Connected && room.state !== ConnectionState.Disconnected;
}

function untilReconnected(room: Room): Promise<void> {
  if (!isReconnecting(room)) return Promise.resolve();
  return new Promise((resolve) => {
    const check = (): void => {
      if (isReconnecting(room)) return;
      room.off(RoomEvent.ConnectionStateChanged, check);
      resolve();
    };
    room.on(RoomEvent.ConnectionStateChanged, check);
  });
}

// Demande l'accès, et ne rend la main que lorsqu'on peut publier.
//
// Android suspend les minuteries de l'application tant que l'invite est à
// l'écran. Passé dix secondes, LiveKit croit la liaison coupée au retour et se
// reconnecte : une piste publiée à cet instant est perdue SANS erreur. Mesuré, le
// micro s'affichait « allumé » et personne n'entendait.
export async function requestAccess(room: Room, name: 'camera' | 'microphone'): Promise<boolean> {
  const askedAt = Date.now();
  const isGranted = await permissions.request({ name });
  if (isGranted && Date.now() - askedAt > PROMPT_MS) {
    await wait(RECOVERY_MS);
    await untilReconnected(room);
  }
  return isGranted;
}

// Une publication emportée par une reconnexion ne se termine jamais. Sans cette
// limite, le bouton resterait « allumé » et les commandes suivantes attendraient.
export async function orGiveUp<T>(publication: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('publication lost')), PUBLISH_LIMIT_MS);
  });
  try {
    return await Promise.race([publication, limit]);
  } finally {
    clearTimeout(timer);
  }
}
