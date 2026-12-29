import {
  ConnectionState,
  RoomEvent,
  Track,
  type Participant,
  type Room,
  type TrackPublication,
} from 'livekit-client';
import { useCallback, useEffect, useState } from 'react';

import { startCallService } from 'src/call/callService';
import { turnCameraOff, turnCameraOn } from 'src/call/camera';
import { useInterruptionRecovery } from 'src/call/interruption';
import type { FacingMode } from 'src/call/media';
import { turnMicrophoneOff, turnMicrophoneOn } from 'src/call/microphone';

// Le micro et la caméra de la séance : ce que les boutons annoncent, et ce qui
// part vraiment. Un seul endroit, pour que les deux ne divergent pas.
//
// Un appareil qui ne s'ouvre pas, le plus souvent faute d'autorisation, coupe son
// bouton et le dit. Il n'empêche jamais d'être en réunion.

export type DeviceNotice = 'call.cameraUnavailable' | 'call.microphoneUnavailable';

export type CallDevices = {
  readonly micOn: boolean;
  readonly cameraOn: boolean;
  // La face en service, ou celle du prochain allumage. Le SDK ne l'expose pas :
  // elle est retenue ici, et `useCallLayout` en tire le miroir de la vignette
  // locale.
  readonly facing: FacingMode;
  // `isMicAllowed` : la réponse déjà donnée par la personne. Ouvrir quand même le
  // micro lui reposerait la question.
  readonly openAtEntry: (isMicAllowed: boolean) => Promise<void>;
  readonly toggleMic: () => void;
  readonly toggleCamera: () => void;
  // `false` quand l'objectif ne s'est pas ouvert. La caméra est alors coupée.
  readonly changeFacing: (next: FacingMode) => Promise<boolean>;
};

// `entry` et `onNotice` doivent être STABLES : `openAtEntry` est lue par l'effet
// de connexion, dont le nettoyage ferme la séance.
export function useCallDevices(
  room: Room,
  entry: { readonly micOn: boolean; readonly cameraOn: boolean },
  onNotice: (key: DeviceNotice | null) => void,
): CallDevices {
  const [micOn, setMicOn] = useState(entry.micOn);
  const [cameraOn, setCameraOn] = useState(entry.cameraOn);
  const [facing, setFacing] = useState<FacingMode>('user');

  const handleCameraLost = useCallback((): void => {
    setCameraOn(false);
    onNotice('call.cameraUnavailable');
  }, [onNotice]);

  // Ici et non dans la barre : elle disparaît en plein écran, alors que la
  // reprise doit valoir pour toute la séance.
  useInterruptionRecovery(room, facing, handleCameraLost);

  // Un organisateur peut couper notre micro : sans ceci le bouton restait
  // « allumé », et l'on parlait sans être entendu.
  useEffect(() => {
    const followMic = (publication: TrackPublication, participant: Participant): void => {
      if (participant !== room.localParticipant) return;
      if (publication.source === Track.Source.Microphone) setMicOn(!publication.isMuted);
    };
    room.on(RoomEvent.TrackMuted, followMic).on(RoomEvent.TrackUnmuted, followMic);
    return () => {
      room.off(RoomEvent.TrackMuted, followMic).off(RoomEvent.TrackUnmuted, followMic);
    };
  }, [room]);

  const handleMicLost = useCallback((): void => {
    setMicOn(false);
    onNotice('call.microphoneUnavailable');
  }, [onNotice]);

  // Le service de premier plan n'annonce que les accès accordés : celui qu'on
  // vient de donner doit s'y ajouter, sans quoi Android le retire en
  // arrière-plan. Jamais après avoir quitté, il annoncerait une réunion finie.
  const refreshCallService = useCallback(async (): Promise<void> => {
    if (room.state !== ConnectionState.Disconnected) await startCallService();
  }, [room]);

  const openCamera = useCallback(
    async (next: FacingMode): Promise<boolean> => {
      try {
        await turnCameraOn(room, next);
      } catch {
        handleCameraLost();
        return false;
      }
      await refreshCallService();
      return true;
    },
    [room, handleCameraLost, refreshCallService],
  );

  const openMic = useCallback(async (): Promise<void> => {
    try {
      await turnMicrophoneOn(room);
    } catch {
      handleMicLost();
      return;
    }
    await refreshCallService();
  }, [room, handleMicLost, refreshCallService]);

  // Les deux ensemble, dès la connexion et avant que la barre ne soit dessinée :
  // un appui sur « couper » pendant l'ouverture passe donc après, et gagne.
  const openAtEntry = useCallback(
    async (isMicAllowed: boolean): Promise<void> => {
      if (entry.micOn && !isMicAllowed) handleMicLost();
      await Promise.all([
        entry.micOn && isMicAllowed ? openMic() : undefined,
        entry.cameraOn ? openCamera('user') : undefined,
      ]);
    },
    [entry, handleMicLost, openMic, openCamera],
  );

  // Un nouvel essai efface le message du précédent.
  const toggleMic = (): void => {
    const next = !micOn;
    onNotice(null);
    setMicOn(next);
    if (next) {
      void openMic();
      return;
    }
    // Le bouton revient où il était si la commande échoue : il ne doit jamais
    // annoncer un micro coupé qui ne l'est pas.
    turnMicrophoneOff(room).catch(() => setMicOn(true));
  };

  const toggleCamera = (): void => {
    const next = !cameraOn;
    onNotice(null);
    setCameraOn(next);
    if (next) {
      void openCamera(facing);
      return;
    }
    turnCameraOff(room).catch(() => setCameraOn(true));
  };

  // Caméra coupée, choisir un objectif le retient sans rien envoyer.
  const changeFacing = async (next: FacingMode): Promise<boolean> => {
    onNotice(null);
    if (cameraOn && !(await openCamera(next))) return false;
    setFacing(next);
    return true;
  };

  return { micOn, cameraOn, facing, openAtEntry, toggleMic, toggleCamera, changeFacing };
}
