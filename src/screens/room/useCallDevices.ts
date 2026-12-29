import type { Room } from 'livekit-client';
import { useCallback, useState } from 'react';

import { turnCameraOff, turnCameraOn } from 'src/call/camera';
import { useInterruptionRecovery } from 'src/call/interruption';
import { setMicrophoneEnabled, type FacingMode } from 'src/call/media';

// Le micro et la caméra de la séance : ce que les boutons annoncent, et ce qui
// part vraiment. Un seul endroit, pour que les deux ne divergent pas.

export type CallDevices = {
  readonly micOn: boolean;
  readonly cameraOn: boolean;
  // La face en service, ou celle du prochain allumage. Le SDK ne l'expose pas :
  // elle est retenue ici, et `useCallLayout` en tire le miroir de la vignette
  // locale.
  readonly facing: FacingMode;
  readonly openAtEntry: () => Promise<void>;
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
  onNotice: (key: 'call.cameraUnavailable' | null) => void,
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

  const openCamera = useCallback(
    async (next: FacingMode): Promise<boolean> => {
      try {
        await turnCameraOn(room, next);
      } catch {
        handleCameraLost();
        return false;
      }
      onNotice(null);
      return true;
    },
    [room, onNotice, handleCameraLost],
  );

  // Les deux ensemble, dès la connexion et avant que la barre ne soit dessinée :
  // un appui sur « couper » pendant l'ouverture passe donc après, et gagne.
  const openAtEntry = useCallback(async (): Promise<void> => {
    await Promise.all([
      setMicrophoneEnabled(room, entry.micOn),
      entry.cameraOn ? openCamera('user') : undefined,
    ]);
  }, [room, entry, openCamera]);

  const toggleMic = (): void => {
    const next = !micOn;
    setMicOn(next);
    // Le bouton revient où il était si la commande échoue : il ne doit jamais
    // annoncer un micro coupé qui ne l'est pas.
    setMicrophoneEnabled(room, next).catch(() => setMicOn(!next));
  };

  const toggleCamera = (): void => {
    const next = !cameraOn;
    setCameraOn(next);
    if (next) {
      void openCamera(facing);
      return;
    }
    turnCameraOff(room).catch(() => setCameraOn(true));
  };

  // Caméra coupée, choisir un objectif le retient sans rien envoyer.
  const changeFacing = async (next: FacingMode): Promise<boolean> => {
    if (cameraOn && !(await openCamera(next))) return false;
    setFacing(next);
    return true;
  };

  return { micOn, cameraOn, facing, openAtEntry, toggleMic, toggleCamera, changeFacing };
}
