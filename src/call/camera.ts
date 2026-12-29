import { ConnectionState, Track, TrackEvent, type LocalTrack, type Room } from 'livekit-client';

import { orGiveUp, requestAccess } from 'src/call/access';
import {
  createEffectCameraTrack,
  publishEffectCamera,
  readEffect,
} from 'src/call/backgroundEffect';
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

// Met une image neuve dans la piste publiée. Rend `false` quand la caméra à effet
// n'existe pas.
//
// Rien ne se négocie avec le serveur, et c'est le but. Android suspend les
// minuteries en arrière-plan : au retour, LiveKit croit la liaison coupée et la
// rétablit. Une piste republiée à cet instant l'en empêchait. Mesuré, tout
// repartait de zéro, et la réunion s'affichait parfois « terminée ».
async function renewImage(track: LocalTrack, facing: FacingMode): Promise<boolean> {
  // Avant d'ouvrir : deux objectifs ouverts se disputent le capteur.
  track.mediaStreamTrack.stop();
  const image = await createEffectCameraTrack(facing);
  if (image === null) return false;
  try {
    await orGiveUp(track.replaceTrack(image as never, true));
  } catch (error) {
    // Personne d'autre ne connaît cette image.
    image.stop();
    throw error;
  }
  // `replaceTrack` ne le dit à personne, et notre propre tuile resterait figée.
  track.emit(TrackEvent.Restarted, track);
  return true;
}

// Reprend la caméra que le système a retirée. Rien si elle est coupée, par la
// personne ou par un organisateur : la reprise rejoue l'état voulu.
export function restartCamera(room: Room, facing: FacingMode): Promise<void> {
  return enqueue(room, async () => {
    const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
    if (track === undefined || track.isMuted) return;
    const isRenewed = await renewImage(track, facing).catch(() => false);
    if (isRenewed || room.state === ConnectionState.Disconnected) return;
    await publishCamera(room, facing);
  });
}
