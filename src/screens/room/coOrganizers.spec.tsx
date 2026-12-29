import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import * as roomAccesses from 'src/api/roomAccesses';
import type { RoomMember, RoomRoles } from 'src/api/roomAccesses';
import type { ApiError, ApiResult } from 'src/api/types';
import * as users from 'src/api/users';
import type { Me } from 'src/api/users';
import * as accounts from 'src/auth/accounts';
import type { Account } from 'src/auth/accounts';
import { CoOrganizersScreen } from './coOrganizers';

const mockDismissTo = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ dismissTo: mockDismissTo }),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// L'adresse du compte n'a pas la casse que rend le serveur : c'est la même.
const ACCOUNT = { id: 'a', displayName: 'Ada', email: 'Ada@example.org' } as Account;

const ADA: Me = { id: 'u-1', email: 'ada@example.org', displayName: 'Ada' };
const NADIA: Me = { id: 'u-2', email: 'nadia@example.org', displayName: 'Nadia Benali' };
const KARIM: Me = { id: 'u-3', email: 'karim@example.org', displayName: 'Karim Haddad' };
const INES: Me = { id: 'u-4', email: 'ines@example.org', displayName: 'ines@example.org' };

const OWNER: RoomMember = { accessId: 'acc-1', role: 'owner', user: ADA };

function administrator(user: Me): RoomMember {
  return { accessId: `acc-${user.id}`, role: 'administrator', user };
}

function rolesOf(...members: RoomMember[]): ApiResult<RoomRoles> {
  return { ok: true, value: { roomId: 'r-1', members } };
}

// Le serveur, réduit à la liste qu'il rendra à la prochaine lecture.
let served: ApiResult<RoomRoles | null>;

beforeEach(() => {
  jest.restoreAllMocks();
  mockDismissTo.mockClear();
  mockParams = { slug: 'abc-defg-hij', title: 'Point du lundi' };
  served = rolesOf(OWNER);
  jest.spyOn(accounts, 'getActiveAccount').mockReturnValue(ACCOUNT);
  jest.spyOn(roomAccesses, 'fetchRoomRoles').mockImplementation(async () => served);
});

async function search(text: string): Promise<void> {
  await fireEvent.changeText(screen.getByTestId('co-organizers-search'), text);
  await fireEvent(screen.getByTestId('co-organizers-search'), 'submitEditing');
}

describe('CoOrganizersScreen', () => {
  it('dit de quelle réunion il s’agit, et revient à l’accueil', async () => {
    await render(<CoOrganizersScreen />);

    expect(roomAccesses.fetchRoomRoles).toHaveBeenCalledWith(ACCOUNT, 'abc-defg-hij');
    expect(screen.getByTestId('co-organizers-meeting')).toHaveTextContent('Point du lundi');
    expect(screen.getByTestId('co-organizers-help')).toHaveTextContent('coOrganizers.help');

    await fireEvent.press(screen.getByTestId('co-organizers-header-back'));

    expect(mockDismissTo).toHaveBeenCalledWith('/home');
  });

  it("n'invente pas de titre quand la route n'en porte pas", async () => {
    mockParams = { slug: 'abc-defg-hij' };

    await render(<CoOrganizersScreen />);

    expect(screen.queryByTestId('co-organizers-meeting')).toBe(null);
  });

  it('attend la réponse du serveur avant de proposer la recherche', async () => {
    let release: (value: ApiResult<RoomRoles | null>) => void = () => undefined;
    jest.spyOn(roomAccesses, 'fetchRoomRoles').mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );

    await render(<CoOrganizersScreen />);
    expect(screen.getByTestId('co-organizers-loading')).toBeOnTheScreen();
    expect(screen.queryByTestId('co-organizers-search')).toBe(null);

    await act(async () => release(rolesOf(OWNER)));
    expect(screen.queryByTestId('co-organizers-loading')).toBe(null);
    expect(screen.getByTestId('co-organizers-search')).toBeOnTheScreen();
  });

  describe('quand les rôles ne peuvent pas être lus', () => {
    const FAILURES: readonly (readonly [ApiError, string])[] = [
      [{ kind: 'network' }, 'error.network'],
      [{ kind: 'unauthorized' }, 'error.unauthorized'],
      [{ kind: 'forbidden' }, 'error.forbidden'],
      [{ kind: 'not-found' }, 'error.notFound'],
      [{ kind: 'gone' }, 'error.roomDeleted'],
      [{ kind: 'missing-route' }, 'error.serverTooOld'],
      [{ kind: 'validation', fields: {} }, 'error.badRequest'],
      [{ kind: 'server', status: 500 }, 'error.serverError'],
    ];

    it.each(FAILURES)('dit pourquoi : %j', async (error, message) => {
      served = { ok: false, error };

      await render(<CoOrganizersScreen />);

      expect(screen.getByTestId('co-organizers-error')).toHaveTextContent(message);
      expect(screen.queryByTestId('co-organizers-loading')).toBe(null);
      expect(screen.queryByTestId('co-organizers-search')).toBe(null);
    });

    it('refuse qui ne peut pas les changer', async () => {
      served = { ok: true, value: null };

      await render(<CoOrganizersScreen />);

      expect(screen.getByTestId('co-organizers-error')).toHaveTextContent('error.forbidden');
      expect(screen.queryByTestId('co-organizers-search')).toBe(null);
    });

    it('demande de se reconnecter sans compte', async () => {
      jest.spyOn(accounts, 'getActiveAccount').mockReturnValue(null);

      await render(<CoOrganizersScreen />);

      expect(screen.getByTestId('co-organizers-error')).toHaveTextContent('error.unauthorized');
      expect(roomAccesses.fetchRoomRoles).not.toHaveBeenCalled();
    });
  });

  describe('la liste', () => {
    it('montre qui a le rôle, sans moi ni les simples membres', async () => {
      served = rolesOf(OWNER, administrator(NADIA), {
        accessId: 'acc-3',
        role: 'member',
        user: KARIM,
      });

      await render(<CoOrganizersScreen />);

      expect(screen.getByTestId('co-organizers-row-u-2-name')).toHaveTextContent('Nadia Benali');
      expect(screen.getByTestId('co-organizers-row-u-2-email')).toHaveTextContent(
        'nadia@example.org',
      );
      expect(screen.queryByTestId('co-organizers-row-u-1')).toBe(null);
      expect(screen.queryByTestId('co-organizers-row-u-3')).toBe(null);
    });

    it('ne se rend pas tant que personne n’a le rôle', async () => {
      await render(<CoOrganizersScreen />);

      expect(screen.queryByTestId('co-organizers-list')).toBe(null);
    });

    it('ne répète pas l’adresse d’une personne sans nom', async () => {
      served = rolesOf(OWNER, administrator(INES));

      await render(<CoOrganizersScreen />);

      expect(screen.getByTestId('co-organizers-row-u-4-name')).toHaveTextContent(
        'ines@example.org',
      );
      expect(screen.queryByTestId('co-organizers-row-u-4-email')).toBe(null);
    });

    it('ne propose pas de retirer un propriétaire : le serveur le refuse', async () => {
      served = rolesOf(OWNER, { accessId: 'acc-2', role: 'owner', user: NADIA });

      await render(<CoOrganizersScreen />);

      expect(screen.getByTestId('co-organizers-row-u-2')).toBeOnTheScreen();
      expect(screen.queryByTestId('co-organizers-remove-u-2')).toBe(null);
    });

    it('retire le rôle, puis relit la liste', async () => {
      served = rolesOf(OWNER, administrator(NADIA), administrator(KARIM));
      const remove = jest.spyOn(roomAccesses, 'removeCoOrganizer').mockImplementation(async () => {
        served = rolesOf(OWNER, administrator(NADIA));
        return { ok: true, value: undefined };
      });

      await render(<CoOrganizersScreen />);
      // Deux boutons « Retirer » : le lecteur d'écran dit lequel est à qui.
      expect(screen.getByLabelText('coOrganizers.remove, Nadia Benali')).toBeOnTheScreen();
      await fireEvent.press(screen.getByLabelText('coOrganizers.remove, Karim Haddad'));

      expect(remove).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledWith(ACCOUNT, 'acc-u-3');
      expect(screen.queryByTestId('co-organizers-row-u-3')).toBe(null);
      expect(screen.getByTestId('co-organizers-row-u-2')).toBeOnTheScreen();
    });

    it('ne retire pas deux fois : le bouton attend la réponse', async () => {
      served = rolesOf(OWNER, administrator(NADIA));
      let release: (value: ApiResult<void>) => void = () => undefined;
      jest.spyOn(roomAccesses, 'removeCoOrganizer').mockReturnValue(
        new Promise((resolve) => {
          release = resolve;
        }),
      );

      await render(<CoOrganizersScreen />);
      expect(screen.queryByTestId('co-organizers-busy')).toBe(null);
      await fireEvent.press(screen.getByTestId('co-organizers-remove-u-2'));

      expect(screen.getByTestId('co-organizers-remove-u-2')).toBeDisabled();
      expect(screen.getByTestId('co-organizers-busy')).toBeOnTheScreen();

      await act(async () => release({ ok: false, error: { kind: 'network' } }));

      // L'échec se dit au-dessus de la liste, et la personne peut réessayer.
      expect(screen.getByTestId('co-organizers-error')).toHaveTextContent('error.network');
      expect(
        screen.getAllByTestId(/^co-organizers-(error|list)$/).map((node) => node.props.testID),
      ).toEqual(['co-organizers-error', 'co-organizers-list']);
      expect(screen.getByTestId('co-organizers-remove-u-2')).toBeEnabled();
      expect(screen.queryByTestId('co-organizers-busy')).toBe(null);
    });
  });

  describe('la recherche', () => {
    it('donne le rôle à la personne choisie', async () => {
      jest.spyOn(users, 'searchUsers').mockResolvedValue({ ok: true, value: [NADIA, KARIM] });
      const add = jest.spyOn(roomAccesses, 'addCoOrganizer').mockImplementation(async () => {
        served = rolesOf(OWNER, administrator(KARIM));
        return { ok: true, value: undefined };
      });

      await render(<CoOrganizersScreen />);
      await search(' karim ');
      expect(users.searchUsers).toHaveBeenCalledWith(ACCOUNT, 'karim');
      await fireEvent.press(screen.getByTestId('co-organizers-add-u-3'));

      expect(add).toHaveBeenCalledTimes(1);
      expect(add).toHaveBeenCalledWith(ACCOUNT, { roomId: 'r-1', members: [OWNER] }, KARIM);
      await waitFor(() => expect(screen.getByTestId('co-organizers-row-u-3')).toBeOnTheScreen());
      // La recherche est finie : ni l'autre candidate, ni le texte tapé ne restent.
      expect(screen.queryByTestId('co-organizers-add-u-2')).toBe(null);
      expect(screen.getByTestId('co-organizers-search')).toHaveDisplayValue('');
    });

    it('ne propose ni moi, ni qui a déjà le rôle', async () => {
      served = rolesOf(OWNER, administrator(NADIA));
      jest.spyOn(users, 'searchUsers').mockResolvedValue({ ok: true, value: [ADA, NADIA, KARIM] });

      await render(<CoOrganizersScreen />);
      await search('example.org');

      expect(screen.getByTestId('co-organizers-add-u-3')).toBeOnTheScreen();
      expect(screen.queryByTestId('co-organizers-add-u-1')).toBe(null);
      expect(screen.queryByTestId('co-organizers-add-u-2')).toBe(null);
    });

    it('propose un simple membre, qui peut recevoir le rôle', async () => {
      served = rolesOf(OWNER, { accessId: 'acc-3', role: 'member', user: KARIM });
      jest.spyOn(users, 'searchUsers').mockResolvedValue({ ok: true, value: [KARIM] });

      await render(<CoOrganizersScreen />);
      await search('karim');

      expect(screen.getByTestId('co-organizers-add-u-3')).toBeOnTheScreen();
    });

    it('explique qu’il faut un compte quand le serveur ne connaît personne', async () => {
      jest.spyOn(users, 'searchUsers').mockResolvedValue({ ok: true, value: [] });

      await render(<CoOrganizersScreen />);
      expect(screen.queryByTestId('co-organizers-no-account')).toBe(null);
      await search('zoe');

      expect(screen.getByTestId('co-organizers-no-account')).toHaveTextContent(
        'coOrganizers.noAccount',
      );
      expect(screen.queryByTestId('co-organizers-candidates')).toBe(null);
      expect(screen.queryByTestId('co-organizers-busy')).toBe(null);
    });

    it('ne dit pas « personne » quand la personne trouvée a déjà le rôle', async () => {
      served = rolesOf(OWNER, administrator(NADIA));
      jest.spyOn(users, 'searchUsers').mockResolvedValue({ ok: true, value: [NADIA] });

      await render(<CoOrganizersScreen />);
      await search('nadia');

      expect(screen.queryByTestId('co-organizers-no-account')).toBe(null);
    });

    it('ne cherche rien sur un champ vide', async () => {
      const searchUsers = jest.spyOn(users, 'searchUsers');

      await render(<CoOrganizersScreen />);
      await search('   ');

      expect(searchUsers).not.toHaveBeenCalled();
    });

    it('dit l’échec d’une recherche, puis l’oublie à la suivante', async () => {
      jest
        .spyOn(users, 'searchUsers')
        .mockResolvedValueOnce({ ok: true, value: [KARIM] })
        .mockResolvedValueOnce({ ok: false, error: { kind: 'network' } })
        .mockResolvedValueOnce({ ok: true, value: [NADIA] });

      await render(<CoOrganizersScreen />);
      await search('karim');
      await search('nadia');

      // Les personnes de la recherche précédente ne répondent plus au texte tapé.
      expect(screen.getByTestId('co-organizers-error')).toHaveTextContent('error.network');
      expect(screen.queryByTestId('co-organizers-add-u-3')).toBe(null);

      await search('nadia');

      expect(screen.queryByTestId('co-organizers-error')).toBe(null);
      expect(screen.getByTestId('co-organizers-add-u-2')).toBeOnTheScreen();
    });

    it('dit le refus du serveur, et garde la liste', async () => {
      served = rolesOf(OWNER, administrator(NADIA));
      jest.spyOn(users, 'searchUsers').mockResolvedValue({ ok: true, value: [KARIM] });
      jest
        .spyOn(roomAccesses, 'addCoOrganizer')
        .mockResolvedValue({ ok: false, error: { kind: 'forbidden' } });

      await render(<CoOrganizersScreen />);
      await search('karim');
      await fireEvent.press(screen.getByTestId('co-organizers-add-u-3'));

      expect(screen.getByTestId('co-organizers-error')).toHaveTextContent('error.forbidden');
      expect(screen.getByTestId('co-organizers-row-u-2')).toBeOnTheScreen();
    });
  });
});
