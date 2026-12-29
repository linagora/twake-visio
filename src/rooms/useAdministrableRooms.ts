import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { fetchRoomRoles } from 'src/api/roomAccesses';
import type { Account } from 'src/auth/accounts';

const NONE: ReadonlySet<string> = new Set();

/**
 * Parmi ces réunions, celles dont la personne connectée peut changer les rôles.
 * Vide tant que le serveur n'a pas répondu, et une réunion illisible n'y est
 * pas : une commande qui échouerait à coup sûr ne se propose pas.
 */
export function useAdministrableRooms(
  account: Account | null,
  slugs: readonly string[],
): ReadonlySet<string> {
  const [administrable, setAdministrable] = useState<ReadonlySet<string>>(NONE);
  // L'accueil passe une liste neuve à chaque seconde : c'est son contenu, et non
  // son identité, qui doit relancer la lecture.
  const key = [...new Set(slugs)].join(' ');

  const watch = useCallback(() => {
    if (account === null || key === '') return undefined;
    let cancelled = false;

    const load = async (): Promise<void> => {
      const found = await Promise.all(
        key.split(' ').map(async (slug) => {
          const roles = await fetchRoomRoles(account, slug);
          return roles.ok && roles.value !== null ? [slug] : [];
        }),
      );
      if (!cancelled) setAdministrable(new Set(found.flat()));
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [account, key]);

  // À chaque retour sur l'accueil, qui reste monté sous une réunion : un rôle a
  // pu y être donné ou retiré.
  useFocusEffect(watch);

  return administrable;
}
