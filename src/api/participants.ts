import { authedFetch } from 'src/api/client';
import type { ApiResult } from 'src/api/types';
import type { Account } from 'src/auth/accounts';

// Une personne en attente est une UUID côté lobby ; une personne connectée est
// une identité LiveKit. Les deux ne s'échangent pas — les confondre produit des
// 404 silencieux. Les signatures les gardent distinctes.
export type WaitingParticipant = {
  readonly id: string;
  readonly username: string;
};

export type ParticipantRole = 'owner' | 'administrator' | 'member';

function post(
  account: Account,
  roomId: string,
  path: string,
  body: unknown,
): Promise<ApiResult<unknown>> {
  return authedFetch<unknown>(account, `/api/v1.0/rooms/${encodeURIComponent(roomId)}/${path}/`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function toVoid(result: ApiResult<unknown>): ApiResult<void> {
  if (!result.ok) return result;
  return { ok: true, value: undefined };
}

export async function listWaitingParticipants(
  account: Account,
  roomId: string,
): Promise<ApiResult<readonly WaitingParticipant[]>> {
  const result = await authedFetch<{ participants?: WaitingParticipant[] }>(
    account,
    `/api/v1.0/rooms/${encodeURIComponent(roomId)}/waiting-participants/`,
  );
  if (!result.ok) return result;
  return { ok: true, value: result.value.participants ?? [] };
}

// Admettre et refuser sont le même endpoint : `allow_entry` les sépare. Prend
// l'UUID du lobby (`participant_id`), jamais une identité LiveKit.
export async function answerEntry(
  account: Account,
  roomId: string,
  participantId: string,
  allow: boolean,
): Promise<ApiResult<void>> {
  return toVoid(
    await post(account, roomId, 'enter', {
      participant_id: participantId,
      allow_entry: allow,
    }),
  );
}

// La session du compte, comme les trois autres, et jamais le jeton de salle que
// cette route accepte aussi. `CanMuteParticipant` (`core/api/permissions.py` du
// fork LinTO de Meet) laisse toujours passer la session d'un administrateur ou
// d'un propriétaire. Derrière un jeton de salle, elle ne regarde pas le rôle :
// seul compte le réglage `everyone_can_mute` du salon, et un administrateur y
// est refusé dès qu'il vaut `false`.
//
// Une instance v1.24 refusait la session ici, d'où un premier choix inverse.
// Elle n'a pas `join/`, donc l'application ne l'accepte plus.
//
// `track_sid` vient de `ParticipantView.micTrackSid`. Sans lui,
// `MuteParticipantSerializer` refuse la requête par un 400.
export async function muteParticipant(
  account: Account,
  roomId: string,
  identity: string,
  trackSid: string,
): Promise<ApiResult<void>> {
  return toVoid(
    await post(account, roomId, 'mute-participant', {
      participant_identity: identity,
      track_sid: trackSid,
    }),
  );
}

export async function removeParticipant(
  account: Account,
  roomId: string,
  identity: string,
): Promise<ApiResult<void>> {
  return toVoid(
    await post(account, roomId, 'remove-participant', { participant_identity: identity }),
  );
}

/**
 * Change le rôle d'un participant.
 *
 * **`update-participant-role/`, jamais `update-participant/`.** Les deux
 * existent, et la seconde ne sait changer que des métadonnées, des attributs,
 * des permissions ou un nom : elle refuse un `role` par un 400.
 *
 * La première n'existait pas sur l'instance mesurée le 2026-08-04 (v1.24), d'où
 * un détour par l'autre. Mesuré le 2026-12-28 sur `meet.linagora.com` (v1.48),
 * elle répond 401 en JSON sans jeton, quand une route inventée rend la page HTML
 * de Django.
 *
 * Le serveur refuse le propriétaire (403), soi-même (403) et une personne sans
 * compte (404) : `participantsPanel.tsx` ne propose l'action à aucun des trois.
 */
export async function updateParticipantRole(
  account: Account,
  roomId: string,
  identity: string,
  role: ParticipantRole,
): Promise<ApiResult<void>> {
  return toVoid(
    await post(account, roomId, 'update-participant-role', {
      participant_identity: identity,
      role,
    }),
  );
}
