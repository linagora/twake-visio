import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import * as rooms from 'src/api/rooms';
import type { ApiResult } from 'src/api/types';
import type { Account } from 'src/auth/accounts';
import type { AccessLevel, Room } from 'src/call/types';
import { tokens } from 'src/ui/tokens';
import { MissingRoom } from './missingRoom';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('src/settings/preferences', () => ({ readPreferences: jest.fn() }));
// La couleur de la barre d'état n'atteint aucun élément hôte : on relève ce que
// l'écran demande, comme dans `prejoin.spec.tsx`.
jest.mock('expo-status-bar', () => ({ StatusBar: jest.fn(() => null) }));

const preferences = jest.requireMock('src/settings/preferences') as { readPreferences: jest.Mock };
const statusBar = jest.requireMock('expo-status-bar') as { StatusBar: jest.Mock };

const ACCOUNT: Account = {
  id: 'https://sso.linagora.com|u-1',
  instance: {
    serverUrl: 'https://meet.linagora.com',
    issuer: 'https://sso.linagora.com',
    clientId: 'twake-visio',
    livekitUrl: 'https://livekit.linagora.com',
    features: { recording: true, subtitle: true, telephony: false, calendar: false },
  },
  email: 'ada@example.org',
  displayName: 'Ada',
};
const CODE = 'abc-defg-hij';
const ROOM: Room = { id: 'r-1', slug: CODE, name: CODE, accessLevel: 'public' };

const onExit = jest.fn();
const onRoomReady = jest.fn();

async function show(accessLevel: AccessLevel = 'public'): Promise<void> {
  preferences.readPreferences.mockReturnValue({ defaultAccessLevel: accessLevel });
  await render(
    <MissingRoom account={ACCOUNT} code={CODE} onExit={onExit} onRoomReady={onRoomReady} />,
  );
}

beforeEach(() => {
  jest.restoreAllMocks();
  onExit.mockReset();
  onRoomReady.mockReset();
  statusBar.StatusBar.mockClear();
});

describe('MissingRoom', () => {
  it("dit que la réunion n'existe pas, et laisse la créer ou partir", async () => {
    await show();

    expect(screen.getByTestId('missing-room-text')).toHaveTextContent('prejoin.missing');
    expect(screen.getByTestId('missing-room-create-btn')).toBeOnTheScreen();
    expect(screen.queryByTestId('missing-room-error')).toBe(null);
    await fireEvent.press(screen.getByTestId('missing-room-leave-btn'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  // La conséquence, jamais le seul nom du niveau : la règle d'AGENTS.md vaut
  // pour toute création, celle-ci comprise.
  it.each([
    ['public', 'room.accessPublic'],
    ['trusted', 'room.accessTrusted'],
    ['restricted', 'room.accessRestricted'],
  ] as const)('dit qui entrera dans une réunion %s, avant de la créer', async (level, text) => {
    await show(level);

    expect(screen.getByTestId('missing-room-access')).toHaveTextContent(text);
  });

  // Seule à l'avoir créée, cette personne est aussi la seule à pouvoir ouvrir :
  // l'écran de création le dit, celui-ci aussi.
  it.each(['trusted', 'restricted'] as const)(
    'dit que les autres attendront devant une réunion %s',
    async (level) => {
      await show(level);

      expect(screen.getByTestId('missing-room-wait')).toHaveTextContent('room.accessOthersWait');
    },
  );

  it("ne parle pas d'attente pour une réunion publique", async () => {
    await show('public');

    expect(screen.queryByTestId('missing-room-wait')).toBe(null);
  });

  it("crée la réunion sous le code du lien, avec l'accès des Réglages, puis la rend", async () => {
    const create = jest
      .spyOn(rooms, 'createRoomWithCode')
      .mockResolvedValue({ ok: true, value: ROOM });
    await show('trusted');

    await fireEvent.press(screen.getByTestId('missing-room-create-btn'));

    await waitFor(() => expect(onRoomReady).toHaveBeenCalledWith(ROOM));
    expect(create).toHaveBeenCalledWith(ACCOUNT, { code: CODE, accessLevel: 'trusted' });
  });

  it("ne crée qu'une réunion sur un double appui", async () => {
    let settle: (result: ApiResult<Room>) => void = () => undefined;
    const create = jest.spyOn(rooms, 'createRoomWithCode').mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    await show();

    await fireEvent.press(screen.getByTestId('missing-room-create-btn'));
    await fireEvent.press(screen.getByTestId('missing-room-create-btn'));

    expect(create).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('progressbar')).toBeOnTheScreen();
    await act(async () => settle({ ok: true, value: ROOM }));
    expect(screen.queryByRole('progressbar')).toBe(null);
  });

  it.each([
    ['le réseau', { kind: 'network' } as const, 'error.network'],
    ['une session expirée', { kind: 'unauthorized' } as const, 'error.unauthorized'],
    ['un refus', { kind: 'forbidden' } as const, 'error.forbidden'],
    ['une panne du serveur', { kind: 'server', status: 503 } as const, 'room.createFailed'],
  ])("dit l'échec (%s), et laisse réessayer", async (_label, error, expected) => {
    const create = jest
      .spyOn(rooms, 'createRoomWithCode')
      .mockResolvedValueOnce({ ok: false, error })
      .mockResolvedValueOnce({ ok: true, value: ROOM });
    await show();

    await fireEvent.press(screen.getByTestId('missing-room-create-btn'));

    await waitFor(() =>
      expect(screen.getByTestId('missing-room-error')).toHaveTextContent(expected),
    );
    expect(onRoomReady).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('missing-room-create-btn'));

    await waitFor(() => expect(onRoomReady).toHaveBeenCalledWith(ROOM));
    expect(create).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('missing-room-error')).toBe(null);
  });

  it('dit que le réseau a lâché quand la création rejette', async () => {
    jest.spyOn(rooms, 'createRoomWithCode').mockRejectedValue(new Error('hors ligne'));
    await show();

    await fireEvent.press(screen.getByTestId('missing-room-create-btn'));

    await waitFor(() =>
      expect(screen.getByTestId('missing-room-error')).toHaveTextContent('error.network'),
    );
  });

  it('se lit sur le fond sombre', async () => {
    jest.spyOn(rooms, 'createRoomWithCode').mockResolvedValue({
      ok: false,
      error: { kind: 'network' },
    });
    await show('trusted');
    await fireEvent.press(screen.getByTestId('missing-room-create-btn'));
    await waitFor(() => expect(screen.getByTestId('missing-room-error')).toBeOnTheScreen());

    expect(screen.getByTestId('missing-room')).toHaveStyle({
      backgroundColor: tokens.color.backgroundDark,
    });
    for (const id of ['text', 'access', 'wait', 'error', 'leave-btn-text']) {
      expect(screen.getByTestId(`missing-room-${id}`)).toHaveStyle({
        color: tokens.color.textDark,
      });
    }
    expect(screen.getByTestId('missing-room-create-btn-text')).toHaveStyle({
      color: tokens.color.onBrand,
    });
    expect(screen.getByTestId('missing-room-create-btn-container')).toHaveStyle({
      backgroundColor: tokens.color.brandStrong,
    });
    expect(
      statusBar.StatusBar.mock.calls.map((call) => (call[0] as { style?: unknown }).style),
    ).toContain('light');
  });
});
