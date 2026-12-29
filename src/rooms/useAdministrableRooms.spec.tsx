import { act, renderHook } from '@testing-library/react-native';

import * as roomAccesses from 'src/api/roomAccesses';
import type { RoomRoles } from 'src/api/roomAccesses';
import type { ApiResult } from 'src/api/types';
import type { Account } from 'src/auth/accounts';
import { useAdministrableRooms } from 'src/rooms/useAdministrableRooms';

// L'accueil est-il au premier plan ? Un nouveau rendu rejoue le passage.
let mockIsFocused = true;
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => (() => void) | undefined) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    const isFocused = mockIsFocused;
    useEffect(() => (isFocused ? effect() : undefined), [effect, isFocused]);
  },
}));

const ACCOUNT = { id: 'a', displayName: 'Ada' } as Account;

const MINE: ApiResult<RoomRoles | null> = { ok: true, value: { roomId: 'r-1', members: [] } };
const NOT_MINE: ApiResult<RoomRoles | null> = { ok: true, value: null };
const UNREACHABLE: ApiResult<RoomRoles | null> = { ok: false, error: { kind: 'network' } };

function answer(bySlug: Record<string, ApiResult<RoomRoles | null>>): jest.SpyInstance {
  return jest
    .spyOn(roomAccesses, 'fetchRoomRoles')
    .mockImplementation(async (_account, slug) => bySlug[slug] ?? UNREACHABLE);
}

beforeEach(() => {
  jest.restoreAllMocks();
  mockIsFocused = true;
});

describe('useAdministrableRooms', () => {
  it('ne retient que les réunions dont on peut changer les rôles', async () => {
    answer({ mienne: MINE, autre: NOT_MINE });

    const { result } = await renderHook(() =>
      useAdministrableRooms(ACCOUNT, ['mienne', 'autre', 'muette']),
    );

    expect([...result.current]).toEqual(['mienne']);
  });

  it('ne demande rien sans compte', async () => {
    const fetchRoles = answer({ mienne: MINE });

    const { result } = await renderHook(() => useAdministrableRooms(null, ['mienne']));

    expect(fetchRoles).not.toHaveBeenCalled();
    expect(result.current.size).toBe(0);
  });

  it('ne demande rien sans réunion', async () => {
    const fetchRoles = answer({});

    await renderHook(() => useAdministrableRooms(ACCOUNT, []));

    expect(fetchRoles).not.toHaveBeenCalled();
  });

  it('demande une seule fois une réunion qui se répète', async () => {
    // Toutes les dates d'une série partagent le même salon.
    const fetchRoles = answer({ serie: MINE });

    await renderHook(() => useAdministrableRooms(ACCOUNT, ['serie', 'serie']));

    expect(fetchRoles).toHaveBeenCalledTimes(1);
    expect(fetchRoles).toHaveBeenCalledWith(ACCOUNT, 'serie');
  });

  it("ne redemande qu'au changement des réunions, pas à chaque seconde", async () => {
    // L'accueil se rend de nouveau chaque seconde, avec une liste neuve au même
    // contenu : la lecture doit suivre le contenu.
    const fetchRoles = answer({ mienne: MINE, suivante: MINE });
    const { rerender, result } = await renderHook(
      ({ slugs }: { slugs: readonly string[] }) => useAdministrableRooms(ACCOUNT, slugs),
      { initialProps: { slugs: ['mienne'] } },
    );

    await rerender({ slugs: ['mienne'] });
    expect(fetchRoles).toHaveBeenCalledTimes(1);

    await rerender({ slugs: ['mienne', 'suivante'] });
    expect(fetchRoles).toHaveBeenCalledTimes(3);
    expect([...result.current].sort()).toEqual(['mienne', 'suivante']);
  });

  it('se relit au retour de la réunion, où un rôle a pu être donné', async () => {
    answer({ equipe: NOT_MINE });
    const { rerender, result } = await renderHook(() => useAdministrableRooms(ACCOUNT, ['equipe']));
    expect(result.current.size).toBe(0);

    mockIsFocused = false;
    await rerender(undefined);
    answer({ equipe: MINE });
    mockIsFocused = true;
    await rerender(undefined);

    expect([...result.current]).toEqual(['equipe']);
  });

  it("ignore la réponse d'une liste qui a changé entre-temps", async () => {
    // La première réponse arrive après la seconde : la publier rendrait le
    // bouton à une réunion qui n'est plus affichée, et le retirerait à l'autre.
    let release: (value: ApiResult<RoomRoles | null>) => void = () => undefined;
    jest.spyOn(roomAccesses, 'fetchRoomRoles').mockImplementation((_account, slug) =>
      slug === 'ancienne'
        ? new Promise((resolve) => {
            release = resolve;
          })
        : Promise.resolve(MINE),
    );
    const { rerender, result } = await renderHook(
      ({ slugs }: { slugs: readonly string[] }) => useAdministrableRooms(ACCOUNT, slugs),
      { initialProps: { slugs: ['ancienne'] } },
    );

    await rerender({ slugs: ['nouvelle'] });
    await act(async () => release(MINE));

    expect([...result.current]).toEqual(['nouvelle']);
  });
});
