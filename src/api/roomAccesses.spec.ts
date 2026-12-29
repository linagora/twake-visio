import * as client from 'src/api/client';
import {
  addCoOrganizer,
  fetchRoomRoles,
  removeCoOrganizer,
  type RoomRoles,
} from 'src/api/roomAccesses';
import type { Account } from 'src/auth/accounts';

const ACCOUNT = { id: 'a', displayName: 'Ada' } as Account;

const NADIA = { id: 'u-2', email: 'nadia@example.org', displayName: 'Nadia Benali' };

// La forme rendue par `NestedResourceAccessSerializer` (Meet v1.48).
const RAW_ROOM = {
  id: 'r-1',
  slug: 'abc-defg-hij',
  name: 'abc-defg-hij',
  access_level: 'public',
  accesses: [
    {
      id: 'acc-1',
      resource: 'r-1',
      role: 'owner',
      user: { id: 'u-1', email: 'ada@example.org', full_name: 'Ada', short_name: 'Ada' },
    },
    {
      id: 'acc-2',
      resource: 'r-1',
      role: 'administrator',
      user: { id: 'u-2', email: 'nadia@example.org', full_name: 'Nadia Benali' },
    },
  ],
};

function rolesWith(members: RoomRoles['members']): RoomRoles {
  return { roomId: 'r-1', members };
}

beforeEach(() => {
  jest.restoreAllMocks();
});

describe('fetchRoomRoles', () => {
  it('rend qui a un rôle, et par quel accès', async () => {
    const send = jest.spyOn(client, 'authedFetch').mockResolvedValue({ ok: true, value: RAW_ROOM });

    const result = await fetchRoomRoles(ACCOUNT, 'abc-defg-hij');

    expect(send).toHaveBeenCalledWith(ACCOUNT, '/api/v1.0/rooms/abc-defg-hij/');
    expect(result).toEqual({
      ok: true,
      value: {
        roomId: 'r-1',
        members: [
          {
            accessId: 'acc-1',
            role: 'owner',
            user: { id: 'u-1', email: 'ada@example.org', displayName: 'Ada' },
          },
          { accessId: 'acc-2', role: 'administrator', user: NADIA },
        ],
      },
    });
  });

  it('rend null à qui ne peut pas changer les rôles', async () => {
    // Le serveur ne pose `accesses` que pour un administrateur ou un propriétaire.
    const { accesses: _accesses, ...seenByAGuest } = RAW_ROOM;
    jest.spyOn(client, 'authedFetch').mockResolvedValue({ ok: true, value: seenByAGuest });

    expect(await fetchRoomRoles(ACCOUNT, 'abc-defg-hij')).toEqual({ ok: true, value: null });
  });

  it('échappe le code de réunion dans le chemin', async () => {
    const send = jest
      .spyOn(client, 'authedFetch')
      .mockResolvedValue({ ok: false, error: { kind: 'not-found' } });

    const result = await fetchRoomRoles(ACCOUNT, 'a/b');

    expect(send).toHaveBeenCalledWith(ACCOUNT, '/api/v1.0/rooms/a%2Fb/');
    expect(result).toEqual({ ok: false, error: { kind: 'not-found' } });
  });
});

describe('addCoOrganizer', () => {
  it("crée l'accès d'une personne qui n'en a pas", async () => {
    const send = jest.spyOn(client, 'authedFetch').mockResolvedValue({ ok: true, value: {} });

    const result = await addCoOrganizer(ACCOUNT, rolesWith([]), NADIA);

    expect(result).toEqual({ ok: true, value: undefined });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(ACCOUNT, '/api/v1.0/resource-accesses/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resource: 'r-1', user: 'u-2', role: 'administrator' }),
    });
  });

  it("change l'accès d'une personne qui en a déjà un", async () => {
    // Le serveur n'accepte qu'un accès par personne et par salon : un second
    // `POST` serait refusé.
    const send = jest.spyOn(client, 'authedFetch').mockResolvedValue({ ok: true, value: {} });
    const roles = rolesWith([{ accessId: 'acc-2', role: 'member', user: NADIA }]);

    const result = await addCoOrganizer(ACCOUNT, roles, NADIA);

    expect(result).toEqual({ ok: true, value: undefined });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(ACCOUNT, '/api/v1.0/resource-accesses/acc-2/', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'administrator' }),
    });
  });

  it.each([
    ['de la création', []],
    ['du changement', [{ accessId: 'acc-2', role: 'member' as const, user: NADIA }]],
  ])("rend l'échec %s", async (_label, members) => {
    jest
      .spyOn(client, 'authedFetch')
      .mockResolvedValue({ ok: false, error: { kind: 'forbidden' } });

    expect(await addCoOrganizer(ACCOUNT, rolesWith(members), NADIA)).toEqual({
      ok: false,
      error: { kind: 'forbidden' },
    });
  });
});

describe('removeCoOrganizer', () => {
  it("retire l'accès", async () => {
    const send = jest
      .spyOn(client, 'authedFetch')
      .mockResolvedValue({ ok: true, value: undefined });

    expect(await removeCoOrganizer(ACCOUNT, 'acc-2')).toEqual({ ok: true, value: undefined });
    expect(send).toHaveBeenCalledWith(ACCOUNT, '/api/v1.0/resource-accesses/acc-2/', {
      method: 'DELETE',
    });
  });
});
