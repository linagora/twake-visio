import type { ApiError, ApiResult } from 'src/api/types';
import type { Account } from 'src/auth/accounts';
import { forceRefresh, getAccessToken, type RefreshOutcome } from 'src/auth/session';
import { LIVEKIT_AUTH_SCHEME, REQUEST_TIMEOUT_MS } from 'src/constants';

type RefreshRefusal = Extract<RefreshOutcome, { ok: false }>['reason'];

// Une indisponibilité du SSO doit se lire comme une panne, pas comme une
// session expirée : sinon l'utilisateur va se reconnecter contre un serveur
// incapable de l'authentifier, et recommence en boucle.
function mapRefusal(reason: RefreshRefusal): ApiError {
  return reason === 'unavailable' ? { kind: 'network' } : { kind: 'unauthorized' };
}

// Un 5xx ou tout autre statut non mappé reste distinct de `unauthorized` /
// `forbidden` : contrairement à src/auth/oidc.ts, qui réduit tout non-2xx à
// `invalid_grant`, ici une panne serveur ne doit jamais se lire comme un refus.
// Un 400 de Django REST Framework porte un objet dont chaque clé est un champ
// refusé et chaque valeur la liste des raisons. Le corps est lu ici parce que
// c'est la seule information exploitable de cette réponse : le statut seul dit
// « requête invalide » sans dire en quoi, et l'écran ne peut alors que proposer
// de réessayer à l'identique.
//
// La forme est vérifiée avant d'être annoncée : un 400 qui ne suit pas cette
// convention — une page HTML d'un proxy, par exemple — retombe sur `server`
// plutôt que de se faire passer pour une erreur de champ.
async function readValidation(response: Response): Promise<ApiResult<never>> {
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    return { ok: false, error: { kind: 'server', status: 400 } };
  }

  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: { kind: 'server', status: 400 } };
  }

  const fields: Record<string, readonly string[]> = {};
  for (const [field, reasons] of Object.entries(raw)) {
    if (Array.isArray(reasons) && reasons.every((reason) => typeof reason === 'string')) {
      fields[field] = reasons;
    }
  }

  if (Object.keys(fields).length === 0) {
    return { ok: false, error: { kind: 'server', status: 400 } };
  }
  return { ok: false, error: { kind: 'validation', fields } };
}

// Un 404 se lit à son corps, parce que le statut seul confond deux pannes sans
// rapport. Quand la route existe et que l'objet manque, Django REST Framework
// répond en JSON. Quand la route n'existe pas, la réponse est la page HTML de
// Django : mesuré sur une route inventée (voir `src/api/participants.ts`), et
// sur `join/` d'une instance Meet v1.24.0, qui ne l'a pas. Les confondre ferait
// chercher une réunion qui existe peut-être très bien.
async function readNotFound(response: Response): Promise<ApiResult<never>> {
  try {
    await response.json();
  } catch {
    return { ok: false, error: { kind: 'missing-route' } };
  }
  return { ok: false, error: { kind: 'not-found' } };
}

function mapStatus(status: number): ApiResult<never> {
  if (status === 403) return { ok: false, error: { kind: 'forbidden' } };
  if (status === 410) return { ok: false, error: { kind: 'gone' } };
  return { ok: false, error: { kind: 'server', status } };
}

// La lecture de la réponse, partagée par les TROIS appelants : même mappage de
// statut, même lecture du corps d'un 400 et d'un 404.
//
// Exportée pour `src/api/anon.ts`, qui n'a ni porteur ni rafraîchissement mais
// lit exactement les mêmes réponses. Deux lectures divergentes feraient dire à
// l'écran d'un invité autre chose qu'à celui d'une personne connectée, sur le
// même corps de réponse.
export async function readResponse<T>(response: Response): Promise<ApiResult<T>> {
  if (response.status === 400) return await readValidation(response);
  if (response.status === 404) return await readNotFound(response);
  if (!response.ok) return mapStatus(response.status);
  // Un succès SANS corps : le lire en JSON le ferait passer pour une panne.
  if (response.status === 204) return { ok: true, value: undefined as T };

  try {
    return { ok: true, value: (await response.json()) as T };
  } catch {
    return { ok: false, error: { kind: 'server', status: response.status } };
  }
}

// Le jeton de salle (celui de LiveKit), jamais celui du compte, et aucun
// rafraîchissement : ce jeton est émis pour UNE séance et vit exactement le temps
// de celle-ci. S'il expire, la séance est déjà finie et l'écran n'est plus monté.
//
// Il se présente en `Authorization: X-LiveKit-Token <jeton>`, jamais en `Bearer`.
// Lu dans le fork LinTO de Meet : `LiveKitTokenAuthentication`
// (`core/authentication/livekit.py`) ne reconnaît que ce schéma et passe la
// main sur tout autre. `toggle-hand` n'a qu'elle comme authentification, et
// `mute-participant` l'essaie en premier. `src/api/hand.ts` pose le même
// en-tête. Aucun repli vers `Bearer`, même contre un serveur plus ancien.
//
// Un seul appelant aujourd'hui, `muteParticipant`, dont le commentaire porte
// la mesure qui a mené à ce chemin. `toggleHand` envoie sa propre requête.
//
// Pas de 401 rejoué ici pour la même raison : il n'y a rien à rafraîchir, et un
// rejeu à l'identique ne ferait que doubler la requête.
export async function livekitFetch<T>(
  serverUrl: string,
  livekitToken: string,
  roomId: string,
  action: string,
  body: unknown,
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(`${serverUrl}/api/v1.0/rooms/${encodeURIComponent(roomId)}/${action}/`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        authorization: `${LIVEKIT_AUTH_SCHEME} ${livekitToken}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, error: { kind: 'network' } };
  }

  return await readResponse<T>(response);
}

export async function authedFetch<T>(
  account: Account,
  path: string,
  init?: RequestInit,
): Promise<ApiResult<T>> {
  const url = `${account.instance.serverUrl}${path}`;

  const send = async (token: string): Promise<Response> =>
    fetch(url, {
      ...init,
      headers: {
        ...(init?.headers as Record<string, string> | undefined),
        accept: 'application/json',
        authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

  const initial = await getAccessToken(account.id, account.instance);
  if (!initial.ok) return { ok: false, error: mapRefusal(initial.reason) };
  let token = initial.token;

  let response: Response;
  try {
    response = await send(token);

    // Un seul rejeu : au-delà, le refus est structurel et non transitoire.
    // Reboucler ne ferait que marteler le SSO sans jamais réussir.
    if (response.status === 401) {
      const refreshed = await forceRefresh(account.id, account.instance);
      if (!refreshed.ok) return { ok: false, error: mapRefusal(refreshed.reason) };
      token = refreshed.token;
      response = await send(token);
      if (response.status === 401) {
        return { ok: false, error: { kind: 'unauthorized' } };
      }
    }
  } catch {
    // Un fetch qui rejette est une panne réseau, jamais un statut serveur :
    // ce chemin ne recouvre pas celui des réponses HTTP non-2xx ci-dessous.
    return { ok: false, error: { kind: 'network' } };
  }

  return await readResponse<T>(response);
}
