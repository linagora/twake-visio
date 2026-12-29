import { MediaStream, MediaStreamTrack, permissions } from '@livekit/react-native-webrtc';
import { ConnectionState, Track, type Room } from 'livekit-client';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { useEffect, useState } from 'react';

import { orGiveUp } from 'src/call/access';
import type { FacingMode } from 'src/call/media';

const WIDTH = 640;
const HEIGHT = 480;
const FPS = 30;

// Les effets d'arrière-plan : flou et fonds virtuels.
//
// Ce module est la SEULE porte entre l'application et le natif. Les écrans
// n'appellent jamais le module natif directement — ils ne savent pas qu'il peut
// être absent, et c'est ce fichier qui répond `null` à leur place.

export type BackgroundEffect =
  | { readonly kind: 'none' }
  | { readonly kind: 'blur' }
  // 1 à 8, l'index du fond DINUM embarqué dans le module natif.
  | { readonly kind: 'image'; readonly index: number };

type NativeModule = {
  createCameraTrack: (
    width: number,
    height: number,
    fps: number,
    facingMode: string,
  ) => Promise<{
    id: string;
    kind: string;
    enabled: boolean;
    readyState: 'live' | 'ended';
    remote: boolean;
    peerConnectionId: number;
    deviceId: string;
  }>;
  setEffect: (kind: string, backgroundIndex: number) => void;
  backgroundCount: () => number;
};

const nativeModule = requireOptionalNativeModule<NativeModule>('TwakeSegmentation');

// Le module existe sur Android et sur iOS. Là où il manque, les écrans
// n'affichent AUCUN panneau d'effets — une commande qu'on ne peut pas honorer
// coûte plus cher que son absence.
export function areEffectsSupported(): boolean {
  return nativeModule !== null;
}

export function backgroundCount(): number {
  return nativeModule?.backgroundCount() ?? 0;
}

// L'effet en service. Le processeur natif est unique et survit aux écrans : le
// pré-join et la séance partent donc d'ici, sans quoi ils annonceraient « Aucun »
// sous une image floue.
let applied: BackgroundEffect = { kind: 'none' };

export function readEffect(): BackgroundEffect {
  return applied;
}

/**
 * Applique l'effet SANS toucher à la piste.
 *
 * C'est le point qui rend le réglage possible en pleine séance : le décorateur
 * natif reste branché en permanence et se contente de changer de mode. Aucune
 * piste reconstruite, donc aucune renégociation avec le serveur, aucune
 * coupure de vidéo chez les autres participants.
 */
export function applyEffect(effect: BackgroundEffect): void {
  if (nativeModule === null) return;
  applied = effect;
  nativeModule.setEffect(effect.kind, effect.kind === 'image' ? effect.index : 0);
}

/**
 * Crée la piste caméra qui porte l'effet, et la publie. Rend `false` quand elle
 * n'existe pas : natif absent, ou accès refusé. `src/call/camera.ts` est le seul
 * à l'appeler.
 *
 * L'effet n'a pas à être redemandé : le processeur natif est unique et garde le
 * dernier `setEffect`.
 *
 * `source: Track.Source.Camera` n'est PAS optionnel en pratique : sans lui le
 * serveur refuse la publication — `insufficient permissions` —, parce qu'une
 * piste brute n'annonce aucune source et que le jeton n'autorise que des
 * sources nommées. Mesuré à l'étape 3, pas déduit des types, où le champ est
 * marqué facultatif.
 */
export async function publishEffectCamera(room: Room, facing: FacingMode): Promise<boolean> {
  const track = await createEffectCameraTrack(facing);
  if (track === null) return false;
  try {
    // Quitter pendant que l'objectif s'ouvre : LiveKit attendrait la connexion
    // quinze secondes avant de rendre la piste, caméra allumée.
    if (room.state === ConnectionState.Disconnected) throw new Error('meeting left');
    await orGiveUp(
      room.localParticipant.publishTrack(track as never, {
        simulcast: false,
        source: Track.Source.Camera,
      }),
    );
  } catch (error) {
    // Personne d'autre ne connaît cette piste.
    track.stop();
    throw error;
  }
  return true;
}

/**
 * L'aperçu du pré-join, alimenté par la piste À EFFET.
 *
 * Sans ceci, l'aperçu passait par `getUserMedia` et ne montrait donc AUCUN
 * effet : on choisissait un fond sans le voir. Le panneau existait, le natif
 * recevait bien `setEffect`, et pas une image ne traversait le décorateur —
 * un défaut invisible à la lecture, trouvé en pilotant l'application.
 *
 * Rend l'URL du flux à passer à `RTCView`, ou `null` — natif absent, caméra
 * coupée, ou acquisition en cours.
 */
export function createEffectPreviewStream(track: MediaStreamTrack): {
  readonly url: string;
  readonly stop: () => void;
} {
  const stream = new MediaStream([track]);
  return {
    url: stream.toURL(),
    // La piste est arrêtée explicitement : une caméra acquise et jamais
    // relâchée reste ALLUMÉE, témoin compris, après qu'on a quitté l'écran.
    // C'est le risque que `cameraPreview.ts` documente déjà.
    stop: () => {
      track.stop();
    },
  };
}

/**
 * L'aperçu du pré-join, à effet, avec son CYCLE DE VIE.
 *
 * Même exigence que `useCameraPreview`, et pour la même raison : une caméra
 * acquise et jamais relâchée reste allumée, témoin compris, après qu'on a
 * quitté l'écran — et cela ne se voit sur aucune capture.
 *
 * Le cas qui fuit est l'asynchrone : quitter l'écran pendant que
 * `createCameraTrack` résout laisserait une piste vivante que plus personne ne
 * référence. Le nettoyage ne peut pas l'arrêter, il ne la connaît pas encore ;
 * c'est donc la résolution elle-même qui doit le faire.
 *
 * `onUnavailable` dit que la caméra ne s'est pas ouverte, le plus souvent faute
 * d'autorisation. À passer STABLE : une nouvelle fonction rouvrirait la caméra.
 */
export function useEffectCameraPreview(enabled: boolean, onUnavailable: () => void): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || nativeModule === null) return;
    let cancelled = false;
    let acquired: { stop: () => void } | null = null;

    createEffectCameraTrack('user')
      .then((track) => {
        if (track === null) {
          if (!cancelled) onUnavailable();
          return;
        }
        const preview = createEffectPreviewStream(track);
        if (cancelled) {
          preview.stop();
          return;
        }
        acquired = preview;
        setUrl(preview.url);
      })
      .catch(() => {
        if (!cancelled) onUnavailable();
      });

    return () => {
      cancelled = true;
      acquired?.stop();
      setUrl(null);
    };
  }, [enabled, onUnavailable]);

  return url;
}

/**
 * La piste caméra à effet, SANS publication. `null` quand l'accès est refusé.
 *
 * L'accès se demande ici : le natif ouvre la caméra sans rien demander, et rend
 * sans autorisation une piste qui ne filme jamais, donc un rectangle noir.
 */
export async function createEffectCameraTrack(
  facing: FacingMode,
): Promise<MediaStreamTrack | null> {
  if (nativeModule === null) return null;
  if (!(await permissions.request({ name: 'camera' }))) return null;
  const descriptor = await nativeModule.createCameraTrack(WIDTH, HEIGHT, FPS, facing);
  return new MediaStreamTrack({
    ...descriptor,
    constraints: {},
    settings: { deviceId: descriptor.deviceId, frameRate: FPS, height: HEIGHT, width: WIDTH },
  });
}
