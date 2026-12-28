import * as accounts from 'src/auth/accounts';
import * as guest from 'src/auth/guest';
import { DEFAULT_SERVER_URL } from 'src/constants';
import { openDeepLink, resolveDeepLink } from 'src/navigation/openMeeting';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const browser = jest.requireMock('expo-web-browser') as { openBrowserAsync: jest.Mock };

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

describe('openDeepLink', () => {
  const push = jest.fn();
  let startGuest: jest.SpyInstance;

  function signInOn(serverUrl: string | null): void {
    jest
      .spyOn(accounts, 'getActiveAccount')
      .mockReturnValue(serverUrl === null ? null : ({ instance: { serverUrl } } as never));
  }

  beforeEach(() => {
    jest.restoreAllMocks();
    push.mockClear();
    browser.openBrowserAsync.mockClear();
    startGuest = jest.spyOn(guest, 'startGuestSession').mockImplementation(() => undefined);
  });

  it('entre avec le compte connecté', () => {
    signInOn(LINAGORA);

    openDeepLink('https://visio.twake.app/abc-defg-hij', push);

    expect(push).toHaveBeenCalledWith('/room/abc-defg-hij/prejoin');
    expect(startGuest).not.toHaveBeenCalled();
    expect(browser.openBrowserAsync).not.toHaveBeenCalled();
  });

  // Dans cet ordre : l'écran suivant interroge le serveur dès son montage.
  it('ouvre la session invité AVANT de naviguer', () => {
    signInOn(null);

    openDeepLink('https://meet.linagora.com/abc-defg-hij', push);

    expect(startGuest).toHaveBeenCalledWith('https://meet.linagora.com');
    expect(push).toHaveBeenCalledWith('/room/abc-defg-hij/prejoin');
    expect(startGuest.mock.invocationCallOrder[0]).toBeLessThan(
      push.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('ouvre le navigateur, et lui seul, pour une réunion d’une autre instance', () => {
    signInOn(ELSEWHERE);

    openDeepLink('https://meet.linagora.com/abc-defg-hij', push);

    expect(browser.openBrowserAsync).toHaveBeenCalledWith('https://meet.linagora.com/abc-defg-hij');
    expect(push).not.toHaveBeenCalled();
    expect(startGuest).not.toHaveBeenCalled();
  });

  it('ignore un lien qui n’est pas une réunion', () => {
    signInOn(null);

    openDeepLink('https://meet.linagora.com/', push);

    expect(push).not.toHaveBeenCalled();
    expect(startGuest).not.toHaveBeenCalled();
    expect(browser.openBrowserAsync).not.toHaveBeenCalled();
  });
});
