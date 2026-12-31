import { EngineEvent, type Room } from 'livekit-client';

/**
 * Empêche LiveKit de mettre fin à la réunion en se reconnectant.
 *
 * Quand la liaison ne peut pas être rétablie, il repart de zéro, et commence par
 * dire au serveur qu'il s'en va (`RTCEngine.restartConnection`). Le serveur en
 * prend acte, et LiveKit, qui écoute encore, lit cette réponse comme une fin de
 * réunion si elle arrive avant qu'il ait refermé l'ancienne liaison. Vu sur
 * appareil : « La réunion est terminée », alors qu'elle continuait sans nous.
 *
 * On retire donc l'écoute au moment où il repart. Il la repose lui-même avec la
 * liaison suivante, et le serveur peut de nouveau nous faire sortir. Défaut
 * toujours présent dans livekit-client 2.26.3.
 *
 * À appeler une fois la connexion établie : `Room` change de moteur à chaque
 * nouvelle connexion.
 */
export function ignoreOwnLeave(room: Room): void {
  const { engine } = room;
  engine.on(EngineEvent.Restarting, () => {
    engine.client.onLeave = undefined;
  });
}
