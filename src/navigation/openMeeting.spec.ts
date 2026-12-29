import { renderHook } from '@testing-library/react-native';

import * as accounts from 'src/auth/accounts';
import * as guest from 'src/auth/guest';
import { DEFAULT_SERVER_URL } from 'src/constants';
import { useCurrentMeeting } from 'src/navigation/currentMeeting';
import { openEntry, redirectSystemPath, resolveDeepLink } from 'src/navigation/openMeeting';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const browser = jest.requireMock('expo-web-browser') as { openBrowserAsync: jest.Mock };
const { router } = jest.requireMock('expo-router') as { router: { push: jest.Mock } };

const HOSTS = ['meet.linagora.com', 'visio.twake.app'] as const;
const LINAGORA = 'https://meet.linagora.com';
const ELSEWHERE = 'https://visio.acme.com';

describe('resolveDeepLink', () => {
  it('rend la route de pré-join pour un lien reconnu', () => {
    expect(resolveDeepLink('https://meet.linagora.com/abc-defg-hij', HOSTS, LINAGORA)).toEqual({
      route: '/room/abc-defg-hij/prejoin',
      guestServerUrl: null,
    });
  });

  // Les hôtes reconnus mènent à la même instance : le compte vaut pour les deux.
  it('garde le compte quand le lien porte un autre nom de la même instance', () => {
    expect(resolveDeepLink('https://visio.twake.app/abc-defg-hij', HOSTS, LINAGORA)).toEqual({
      route: '/room/abc-defg-hij/prejoin',
      guestServerUrl: null,
    });
  });

  // Sur le serveur de ce compte, la réunion n'existe pas.
  it('laisse au navigateur le lien d’une instance où ce compte n’est pas', () => {
    expect(resolveDeepLink('https://meet.linagora.com/abc-defg-hij', HOSTS, ELSEWHERE)).toEqual({
      browserUrl: 'https://meet.linagora.com/abc-defg-hij',
    });
  });

  // Ce schéma ne porte aucun hôte : le serveur du compte est le seul candidat.
  it('ouvre un lien en schéma applicatif sur le serveur du compte, quel qu’il soit', () => {
    expect(resolveDeepLink('twakevisio://room/abc-defg-hij', HOSTS, ELSEWHERE)).toEqual({
      route: '/room/abc-defg-hij/prejoin',
      guestServerUrl: null,
    });
  });

  // Le trou bouché : sans compte, prejoin.tsx sortait de son effet et rendait
  // un sablier ÉTERNEL — sans message, sans sortie.
  it('ouvre une session invité quand aucun compte n’est connecté', () => {
    expect(resolveDeepLink('https://meet.linagora.com/abc-defg-hij', HOSTS, null)).toEqual({
      route: '/room/abc-defg-hij/prejoin',
      guestServerUrl: 'https://meet.linagora.com',
    });
  });

  it('refuse un hôte hors allowlist sans compte', () => {
    expect(resolveDeepLink('https://evil.example/abc-defg-hij', HOSTS, null)).toBe(null);
  });

  // L'allowlist des liens profonds reste STRICTE même pour un compte déjà
  // connecté : un lien profond arrive sans qu'on l'ait demandé, à la
  // différence d'un collage délibéré — c'est tout l'écart entre
  // `parseMeetingLink` et `parsePastedMeeting`, et l'élargir ici pour un
  // compte connecté annulerait cette protection.
  it('refuse un hôte hors allowlist même avec un compte connecté', () => {
    expect(resolveDeepLink('https://evil.example/abc-defg-hij', HOSTS, LINAGORA)).toBe(null);
  });

  // LE test qui expose le défaut du plan d'origine. Son `try`/`catch` autour
  // d'un second `new URL(url)` ne pouvait JAMAIS jeter à cet endroit —
  // `parseMeetingLink` a déjà validé la même chaîne plus haut, donc un second
  // appel ne jette pas davantage — et pour ce schéma, `host` vaut le littéral
  // « room », pas une instance. Sans ce test, un lien `twakevisio://` ouvert
  // sans compte aurait démarré une session invité sur `https://room`. Vérifié
  // par mutation le 2026-08-05 : voir le rapport de tâche.
  it('ouvre une session invité sur le serveur PAR DÉFAUT pour un lien en schéma applicatif', () => {
    expect(resolveDeepLink('twakevisio://room/abc-defg-hij', HOSTS, null)).toEqual({
      route: '/room/abc-defg-hij/prejoin',
      guestServerUrl: DEFAULT_SERVER_URL,
    });
  });
});

describe('redirectSystemPath', () => {
  const MEETING = 'https://meet.linagora.com/abc-defg-hij';
  let startGuest: jest.SpyInstance;

  function signInOn(serverUrl: string | null): void {
    jest
      .spyOn(accounts, 'getActiveAccount')
      .mockReturnValue(serverUrl === null ? null : ({ instance: { serverUrl } } as never));
  }

  beforeEach(() => {
    jest.restoreAllMocks();
    browser.openBrowserAsync.mockClear();
    router.push.mockClear();
    startGuest = jest.spyOn(guest, 'startGuestSession').mockImplementation(() => undefined);
  });

  it('mène à l’entrée de la réunion, avec le compte connecté', () => {
    signInOn(LINAGORA);

    expect(redirectSystemPath({ path: MEETING, initial: true })).toBe('/room/abc-defg-hij/prejoin');
    expect(startGuest).not.toHaveBeenCalled();
    expect(browser.openBrowserAsync).not.toHaveBeenCalled();
  });

  it('ouvre d’abord la session invité quand personne n’est connecté', () => {
    signInOn(null);

    expect(redirectSystemPath({ path: MEETING, initial: true })).toBe('/room/abc-defg-hij/prejoin');
    expect(startGuest).toHaveBeenCalledWith('https://meet.linagora.com');
  });

  // Application fermée, il faut bien un écran derrière le navigateur.
  it.each([
    { initial: true, stays: '/' },
    { initial: false, stays: null },
  ])('confie au navigateur la réunion d’une autre instance ($initial)', ({ initial, stays }) => {
    signInOn(ELSEWHERE);

    expect(redirectSystemPath({ path: MEETING, initial })).toBe(stays);
    expect(browser.openBrowserAsync).toHaveBeenCalledWith(MEETING);
    expect(startGuest).not.toHaveBeenCalled();
  });

  // Le retour de la connexion arrive par ce même chemin, avec son code.
  it.each(['twakevisio://callback?code=1&state=2', 'https://meet.linagora.com/', '/'])(
    'ne touche pas à ce qui n’est pas une réunion : %s',
    (path) => {
      signInOn(null);

      expect(redirectSystemPath({ path, initial: true })).toBe(path);
      expect(startGuest).not.toHaveBeenCalled();
      expect(browser.openBrowserAsync).not.toHaveBeenCalled();
    },
  );

  // Un lien touché en pleine réunion. La session d'invité ne change de serveur
  // qu'une fois la réunion en cours quittée : elle est encore la sienne.
  it('laisse la réunion en cours décider d’abord, puis ouvre l’autre', async () => {
    signInOn(null);
    const onMeetingAsked = jest.fn();
    await renderHook(() => useCurrentMeeting('en-cours', onMeetingAsked));

    expect(redirectSystemPath({ path: MEETING, initial: false })).toBe(null);
    expect(startGuest).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();

    const [open] = onMeetingAsked.mock.calls[0] as [() => void];
    open();

    expect(startGuest).toHaveBeenCalledWith('https://meet.linagora.com');
    expect(router.push).toHaveBeenCalledWith('/room/abc-defg-hij/prejoin');
  });
});

describe('openEntry', () => {
  const ENTRY = '/room/abc-defg-hij/prejoin';

  beforeEach(() => {
    router.push.mockClear();
  });

  it('ouvre l’entrée de la réunion', () => {
    openEntry(ENTRY);

    expect(router.push.mock.calls).toEqual([[ENTRY]]);
  });

  it('laisse la réunion en cours décider d’abord, puis ouvre l’autre', async () => {
    const onMeetingAsked = jest.fn();
    await renderHook(() => useCurrentMeeting('en-cours', onMeetingAsked));

    openEntry(ENTRY);
    expect(router.push).not.toHaveBeenCalled();

    const [open] = onMeetingAsked.mock.calls[0] as [() => void];
    open();
    expect(router.push.mock.calls).toEqual([[ENTRY]]);
  });
});
