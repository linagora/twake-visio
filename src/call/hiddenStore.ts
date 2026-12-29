import { RoomEvent, type Room } from 'livekit-client';

import type { RoomView } from 'src/call/layout';

// Tout ce qu'une personne masquée publie APRÈS le masquage passe par cet
// événement : une piste nouvelle, une personne qui revient, et les pistes
// recréées par une reconnexion complète — LiveKit les y rejoue une fois
// reconnecté (`Room.emitWhenConnected`, `emitBufferedEvents`).
export const HIDDEN_ROOM_EVENTS = [RoomEvent.TrackPublished] as const;

export type HiddenStore = {
  readonly subscribe: (onChange: () => void) => () => void;
  // Les identités LiveKit masquées. La même référence tant que rien ne bouge.
  readonly getSnapshot: () => ReadonlySet<string>;
  readonly toggle: (identity: string) => void;
  readonly dispose: () => void;
};

// Ce que la scène et la file des mains levées ont le droit de montrer. La liste
// des participants, elle, garde tout le monde : c'est là qu'on affiche de
// nouveau quelqu'un.
export function withoutHidden(view: RoomView, hidden: ReadonlySet<string>): RoomView {
  return { ...view, remotes: view.remotes.filter(({ identity }) => !hidden.has(identity)) };
}

// « Masquer pour moi » : chez soi seulement, le temps de la séance. Personne
// n'en est averti et le serveur n'en garde rien.
//
// Se DÉSABONNER des pistes plutôt que mettre le volume à zéro : l'image et le
// son cessent d'arriver, au lieu d'être reçus puis cachés.
export function createHiddenStore(room: Room): HiddenStore {
  const listeners = new Set<() => void>();
  let hidden: ReadonlySet<string> = new Set();

  function setSubscribed(identity: string, isWanted: boolean): void {
    const participant = room.remoteParticipants.get(identity);
    if (participant === undefined) return;
    for (const publication of participant.trackPublications.values()) {
      if (publication.isDesired !== isWanted) publication.setSubscribed(isWanted);
    }
  }

  function cutHidden(): void {
    for (const identity of hidden) setSubscribed(identity, false);
  }

  for (const event of HIDDEN_ROOM_EVENTS) room.on(event, cutHidden);

  return {
    subscribe(onChange) {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },

    getSnapshot: () => hidden,

    toggle(identity) {
      const next = new Set(hidden);
      const wasHidden = next.delete(identity);
      if (!wasHidden) next.add(identity);
      hidden = next;
      setSubscribed(identity, wasHidden);
      for (const listener of Array.from(listeners)) listener();
    },

    dispose() {
      for (const event of HIDDEN_ROOM_EVENTS) room.off(event, cutHidden);
    },
  };
}
