import { authedFetch } from 'src/api/client';
import type { ParticipantRole } from 'src/api/participants';
import { grantRoomAccess } from 'src/api/rooms';
import type { ApiResult } from 'src/api/types';
import { toMe, type Me, type RawMe } from 'src/api/users';
import type { Account } from 'src/auth/accounts';

export type RoomMember = {
  readonly accessId: string;
  readonly role: ParticipantRole;
  readonly user: Me;
};

export type RoomRoles = {
  readonly roomId: string;
  readonly members: readonly RoomMember[];
};

type RawRoom = {
  id: string;
  accesses?: readonly { id: string; role: ParticipantRole; user: RawMe }[];
};

// Administrateur et non propriétaire : ce rôle suffit pour expulser et changer
// les réglages, et le serveur refuse de retirer un propriétaire à quiconque
// d'autre que lui-même.
const CO_ORGANIZER_ROLE: ParticipantRole = 'administrator';

/**
 * Qui a un rôle sur ce salon, ou `null` pour qui ne peut pas le changer : le
 * serveur ne liste les accès qu'à un administrateur ou un propriétaire.
 */
export async function fetchRoomRoles(
  account: Account,
  slug: string,
): Promise<ApiResult<RoomRoles | null>> {
  const result = await authedFetch<RawRoom>(
    account,
    `/api/v1.0/rooms/${encodeURIComponent(slug)}/`,
  );
  if (!result.ok) return result;

  const { id, accesses } = result.value;
  if (accesses === undefined) return { ok: true, value: null };
  return {
    ok: true,
    value: {
      roomId: id,
      members: accesses.map((access) => ({
        accessId: access.id,
        role: access.role,
        user: toMe(access.user),
      })),
    },
  };
}

// Le serveur n'accepte qu'un accès par personne et par salon : une personne qui
// en a déjà un, comme membre, change de rôle au lieu d'en recevoir un second.
export async function addCoOrganizer(
  account: Account,
  roles: RoomRoles,
  user: Me,
): Promise<ApiResult<void>> {
  const known = roles.members.find((member) => member.user.id === user.id);
  if (known === undefined) {
    return await grantRoomAccess(account, roles.roomId, user.id, CO_ORGANIZER_ROLE);
  }

  const result = await authedFetch<unknown>(
    account,
    `/api/v1.0/resource-accesses/${known.accessId}/`,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: CO_ORGANIZER_ROLE }),
    },
  );
  if (!result.ok) return result;
  return { ok: true, value: undefined };
}

// L'accès entier, et non le seul rôle : l'écran ne montre pas les membres, et
// une personne choisie par erreur garderait sans qu'on le voie le droit d'entrer
// dans une réunion restreinte.
export async function removeCoOrganizer(
  account: Account,
  accessId: string,
): Promise<ApiResult<void>> {
  return await authedFetch<void>(account, `/api/v1.0/resource-accesses/${accessId}/`, {
    method: 'DELETE',
  });
}
