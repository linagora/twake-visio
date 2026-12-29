import { ConnectionState, Track, type Room } from 'livekit-client';

import { orGiveUp, requestAccess } from 'src/call/access';
import { publishEffectCamera, readEffect } from 'src/call/backgroundEffect';
import type { FacingMode } from 'src/call/media';

// La caméra de la séance, et le SEUL chemin pour l'allumer : la piste à effet.
//
// LiveKit fabrique sinon la sienne, où le décorateur d'effets n'est pas. Mesuré
// sur Android, l'image redevenait nette chez les autres sans que rien ne le
// dise : après un passage en arrière-plan (`restartTrack`), et dès qu'on
// allumait la caméra en séance (`setCameraEnabled`).
//
// Coupée veut dire NON PUBLIÉE, objectif fermé. Changer d'objectif ou revenir
// d'arrière-plan ne peut donc pas la rallumer derrière un bouton « coupée ».

// Une commande à la fois : couper pendant l'allumage doit couper, et non se
// croiser avec lui.
const queues = new WeakMap<Room, Promise<void>>();

function enqueue(room: Room, command: () => Promise<void>): Promise<void> {
  const run = (queues.get(room) ?? Promise.resolve()).then(command);
  queues.set(
    room,
    run.catch(() => undefined),
  );
  return run;
}

async function unpublishCamera(room: Room): Promise<void> {
  const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
  if (track === undefined) return;
  // `true` ferme l'objectif. Sans lui il reste ouvert, témoin allumé, et deux
  // objectifs ouverts se disputent le capteur sur certains appareils.
  await room.localParticipant.unpublishTrack(track, true);
}

async function publishCamera(room: Room, facing: FacingMode): Promise<void> {
  await unpublishCamera(room);
  // Perdre un fond est un désagrément ; perdre la caméra est une panne.
  const isPublished = await publishEffectCamera(room, facing).catch(() => false);
  if (isPublished || room.state === ConnectionState.Disconnected) return;
  // La caméra ordinaire ne porte aucun effet : elle montrerait la pièce aux
  // autres alors que l'app annonce un flou ou un fond.
  if (readEffect().kind !== 'none') throw new Error('effect camera unavailable');
  await orGiveUp(room.localParticipant.setCameraEnabled(true, { facingMode: facing }));
}

// Allume la caméra, ou change d'objectif quand elle l'est déjà. Rejette quand
// l'accès est refusé.
export function turnCameraOn(room: Room, facing: FacingMode): Promise<void> {
  return enqueue(room, async () => {
    // Demandé ici et non au repli : LiveKit redemanderait aussitôt un accès
    // qu'on vient de refuser.
    if (!(await requestAccess(room, 'camera'))) throw new Error('camera access denied');
    await publishCamera(room, facing);
  });
}

export function turnCameraOff(room: Room): Promise<void> {
  return enqueue(room, () => unpublishCamera(room));
}

// Reprend la caméra que le système a retirée. Rien si elle est coupée, par la
// personne ou par un organisateur : la reprise rejoue l'état voulu.
export function restartCamera(room: Room, facing: FacingMode): Promise<void> {
  return enqueue(room, async () => {
    const publication = room.localParticipant.getTrackPublication(Track.Source.Camera);
    if (publication === undefined || publication.isMuted) return;
    await publishCamera(room, facing);
  });
}
