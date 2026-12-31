import { useCallback, useEffect, useState } from 'react';

import {
  answerEntry,
  listWaitingParticipants,
  type WaitingParticipant,
} from 'src/api/participants';
import type { ApiError, ApiResult } from 'src/api/types';
import type { Account } from 'src/auth/accounts';
import { mergeWaiting, withoutParticipant } from 'src/rooms/waitingQueue';

// Cinq secondes. L'endpoint est limité à 150 requêtes par minute et par
// utilisateur : douze laissent un ordre de grandeur de marge. Plus court
// martèlerait le serveur pour un événement rare ; plus long laisse quelqu'un
// devant une porte sans savoir si on l'a entendu.
const WAITING_POLL_MS = 5000;

// Meet refuse aussi quand il n'a pas pu vérifier que l'on est dans la réunion :
// un refus seul ne dit donc pas que l'on n'a pas le droit d'admettre.
const MAX_REFUSALS = 3;

const NOBODY: readonly WaitingParticipant[] = [];

export type WaitingParticipants = {
  readonly waiting: readonly WaitingParticipant[];
  // Rend le résultat du réseau plutôt que de l'avaler : `ApiResult<void>`
  // rend son échec ordinaire comme une valeur (`{ ok: false }`), jamais
  // comme un rejet, et le hook n'a pas d'écran à lui pour l'afficher. C'est
  // à l'appelant (`call.tsx`) de lire `result.ok` et de brancher l'échec sur
  // le mécanisme d'affichage qu'il a déjà pour ses propres actions de
  // modération.
  readonly answer: (id: string, allow: boolean) => Promise<ApiResult<void>>;
};

// Prévient quand quelqu'un frappe, et rend de quoi ne plus l'être.
export type KnockSource = (listener: () => void) => () => void;

function isRefusal(error: ApiError): boolean {
  return error.kind === 'forbidden' || error.kind === 'unauthorized';
}

/**
 * Sans `onKnock`, le serveur est interrogé à chaque tour : c'est la voie de qui
 * modère. Avec, il l'est à l'entrée, puis seulement quand quelqu'un frappe et
 * tant qu'il attend : tout un salon peut écouter sans le marteler.
 */
export function useWaitingParticipants(
  account: Account,
  roomId: string,
  enabled: boolean,
  onKnock?: KnockSource,
): WaitingParticipants {
  const [waiting, setWaiting] = useState<readonly WaitingParticipant[]>([]);

  useEffect(() => {
    if (!enabled) return;

    // Un coup frappé attend le tour suivant au lieu de partir aussitôt : une
    // rafale d'annonces ne fait jamais plus d'une requête par tour.
    let due = true;
    let refusals = 0;
    const stopListening = onKnock?.(() => {
      due = true;
    });

    let stopped = false;
    // `setInterval` relance un appel sans attendre la résolution du
    // précédent : sur un réseau lent, un tour peut répondre après un tour
    // plus récent que lui. Appliquer cette réponse périmée par-dessus un état
    // plus frais ferait réapparaître, comme nouvelle arrivante, une personne
    // qu'un tour plus récent a déjà retirée — par exemple quelqu'un que
    // l'autre modérateur vient d'admettre. Seule la réponse du tour le plus
    // récemment émis compte : `latestSeq` la désigne.
    let latestSeq = 0;
    const timer = setInterval(() => {
      if (onKnock !== undefined && !due) return;
      // Avant le départ de la requête : un coup frappé pendant qu'elle est en
      // route compte pour le tour suivant, sa réponse ne pouvant rien en dire.
      due = false;
      const seq = ++latestSeq;
      void listWaitingParticipants(account, roomId)
        .then((result) => {
          if (stopped || seq !== latestSeq) return;
          if (result.ok) {
            refusals = 0;
            setWaiting((current) => mergeWaiting(current, result.value));
            if (result.value.length > 0) due = true;
          } else if (isRefusal(result.error)) {
            setWaiting([]);
            refusals += 1;
            if (refusals < MAX_REFUSALS) due = true;
          } else {
            due = true;
          }
        })
        .catch(() => undefined);
    }, WAITING_POLL_MS);

    return () => {
      stopped = true;
      clearInterval(timer);
      stopListening?.();
    };
  }, [account, roomId, enabled, onKnock]);

  const answer = useCallback(
    (id: string, allow: boolean): Promise<ApiResult<void>> => {
      // Retiré tout de suite : la personne a répondu, et attendre le prochain
      // tour laisserait le bandeau proposer une décision déjà prise. Le
      // résultat du réseau est rendu tel quel, pas avalé par un `.catch` qui
      // ne verrait de toute façon jamais passer l'échec ordinaire
      // d'`answerEntry` — voir `WaitingParticipants.answer` ci-dessus.
      setWaiting((current) => withoutParticipant(current, id));
      return answerEntry(account, roomId, id, allow);
    },
    [account, roomId],
  );

  // Le droit d'admettre peut se perdre pendant la réunion : la file déjà reçue
  // n'est alors plus la sienne.
  return { waiting: enabled ? waiting : NOBODY, answer };
}
