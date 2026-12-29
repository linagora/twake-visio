import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { PaperProvider } from 'react-native-paper';

import * as guest from 'src/auth/guest';
import * as login from 'src/auth/login';
import { tokens } from 'src/ui/tokens';
import { WelcomeScreen } from './welcome';

// `mockPush` est désormais au niveau du MODULE, pas fabriqué
// à chaque rendu : l'entrée invité s'asserte depuis l'EXTÉRIEUR du rendu
// (`expect(mockPush).toHaveBeenCalledWith(…)`), ce qu'un `jest.fn()` créé
// dans la fabrique ne permettrait pas de retrouver. Même forme que
// `home.spec.tsx`.
const mockPush = jest.fn();
const mockDismissTo = jest.fn();
let mockCurrentRoute = 'welcome';
jest.mock('expo-router', () => ({
  useNavigationContainerRef: () => ({ getCurrentRoute: () => ({ name: mockCurrentRoute }) }),
  useRouter: () => ({ dismissTo: mockDismissTo, push: mockPush }),
}));
// Ce qu'il fait de la pile d'écrans se vérifie dans `enterHome.spec.tsx`.
const mockEnterHome = jest.fn();
jest.mock('src/navigation/enterHome', () => ({ enterHome: () => mockEnterHome() }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// La feuille « Rejoindre » importe `expo-clipboard` pour son bouton Coller,
// jamais pressé ici : le module natif n'existe pas sous Jest et romprait le
// CHARGEMENT dès l'import sans ce double. Même préambule que
// `joinSheet.spec.tsx` et `home.spec.tsx`.
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }));
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: jest.fn(),
  openBrowserAsync: jest.fn(async () => ({ type: 'opened' })),
}));

const clipboard = jest.requireMock('expo-clipboard') as { getStringAsync: jest.Mock };
const browser = jest.requireMock('expo-web-browser') as { openBrowserAsync: jest.Mock };

// L'écran monte désormais `JoinSheet`, qui vit dans un `Portal` : sans
// `PaperProvider` ancêtre le rendu jette un `AggregateError` peu bavard, que
// la feuille soit ouverte ou non — `Portal` lui-même a besoin du manager,
// avant même que `Modal` ne décide d'afficher son contenu.
function renderWelcome(): Promise<unknown> {
  return render(
    <PaperProvider theme={{ animation: { scale: 0 } }}>
      <WelcomeScreen />
    </PaperProvider>,
  );
}

beforeEach(() => {
  // Le test de session invité espionne `src/auth/guest`, un module PARTAGÉ :
  // sans restauration, l'espion posé par un test fuirait vers le suivant, qui
  // lirait alors un compteur d'appels qui ne lui appartient pas (AGENTS.md).
  jest.restoreAllMocks();
  mockPush.mockClear();
  mockEnterHome.mockClear();
  mockDismissTo.mockClear();
  mockCurrentRoute = 'welcome';
  // Le double vit à côté de `node_modules` et échappe à `restoreAllMocks` :
  // sans cette remise à zéro, l'hôte collé par un test fuirait vers le suivant.
  clipboard.getStringAsync.mockReset().mockResolvedValue('');
});

describe('WelcomeScreen', () => {
  // Pas d'inscription : aucun serveur de Visio n'en offre, et un bouton qui ne
  // fait pas ce qu'il annonce est un motif de refus sur l'App Store.
  it('propose les deux façons de se connecter, sans promettre d’inscription', async () => {
    await renderWelcome();

    expect(screen.queryByTestId('sign-in-btn')).not.toBeNull();
    expect(screen.queryByTestId('org-server-btn')).not.toBeNull();
    expect(screen.queryByTestId('sign-up-btn')).toBeNull();
  });

  it('rend la tuile de marque', async () => {
    await renderWelcome();

    expect(screen.getByTestId('welcome-tile')).toBeTruthy();
  });

  // Ici aussi, et pas seulement dans les Réglages : un invité n'y entre jamais.
  it('ouvre les règles de confidentialité dans le navigateur', async () => {
    await renderWelcome();

    expect(screen.getByTestId('privacy-btn-text')).toHaveTextContent('settings.privacyPolicy');
    expect(screen.getByTestId('privacy-btn-text')).toHaveStyle({
      color: tokens.color.textSecondary,
    });
    await fireEvent.press(screen.getByTestId('privacy-btn'));

    expect(browser.openBrowserAsync).toHaveBeenCalledWith(
      'https://github.com/linagora/twake-visio/blob/main/PRIVACY.md',
    );
  });

  describe('le titre bicolore', () => {
    // Deux `Text`, pas un : « Twake » en texte principal et « Visio » en vert
    // de marque. Un seul nœud ne pourrait pas porter deux couleurs.
    it('pose la couleur explicite de la première moitié', async () => {
      await renderWelcome();
      expect(screen.getByTestId('welcome-title')).toHaveStyle({
        color: tokens.color.textPrimary,
      });
    });

    it('pose la couleur explicite de la seconde moitié', async () => {
      await renderWelcome();
      expect(screen.getByTestId('welcome-title-accent')).toHaveStyle({
        color: tokens.color.brandStrong,
      });
    });
  });

  it('pose la couleur explicite de la baseline', async () => {
    await renderWelcome();

    expect(screen.getByTestId('welcome-tagline')).toHaveStyle({
      color: tokens.color.textSecondary,
    });
  });

  // `Button` de Paper pose ``${testID}-text`` sur son `Text` interne
  // (`Button.tsx:405`), donc la couleur du libellé est joignable — c'est ce
  // qui distingue le bouton plein de façon observable, `mode` étant une prop
  // que le composant consomme.
  it('met Se connecter en avant, avec du blanc sur le vert', async () => {
    await renderWelcome();

    expect(screen.getByTestId('sign-in-btn-text')).toHaveStyle({ color: tokens.color.onBrand });
  });
});

// L'échec était ignoré : la personne appuyait sur « Se connecter » et rien ne
// lui disait que la connexion n'avait pas abouti.
describe('la connexion avec un compte', () => {
  const ACCOUNT: login.LoginResult = {
    ok: true,
    value: {
      id: 'https://sso.linagora.com|u-1',
      instance: {
        serverUrl: 'https://meet.linagora.com',
        issuer: 'https://sso.linagora.com',
        clientId: 'twake-visio',
        livekitUrl: 'wss://livekit.linagora.com',
        features: { recording: true, subtitle: true, telephony: false, calendar: false },
      },
      email: 'ada@example.org',
      displayName: 'Ada',
    },
  };
  let connect: jest.SpyInstance<Promise<login.LoginResult>, [string, (string | undefined)?]>;

  beforeEach(() => {
    connect = jest.spyOn(login, 'signIn');
  });

  it("affiche l'échec, et rien avant lui", async () => {
    connect.mockResolvedValue({ ok: false, error: 'profile-unavailable' });
    await renderWelcome();
    expect(screen.queryByTestId('sign-in-error')).toBe(null);

    await fireEvent.press(screen.getByTestId('sign-in-btn'));

    await waitFor(() =>
      expect(screen.getByTestId('sign-in-error')).toHaveTextContent('server.signInFailed'),
    );
  });

  // « La connexion n'a pas abouti » ferait chercher du côté du compte, alors
  // que c'est le réseau ou le serveur.
  it('nomme un serveur injoignable', async () => {
    connect.mockResolvedValue({ ok: false, error: 'unreachable' });
    await renderWelcome();

    await fireEvent.press(screen.getByTestId('sign-in-btn'));

    await waitFor(() =>
      expect(screen.getByTestId('sign-in-error')).toHaveTextContent('server.unreachable'),
    );
  });

  // Le second essai reste EN COURS : l'erreur doit avoir disparu avant que son
  // résultat ne soit connu.
  it("efface l'échec précédent dès le nouvel essai", async () => {
    connect.mockResolvedValueOnce({ ok: false, error: 'token-exchange-failed' });
    await renderWelcome();
    await fireEvent.press(screen.getByTestId('sign-in-btn'));
    await waitFor(() => expect(screen.getByTestId('sign-in-error')).toBeOnTheScreen());

    let finish: (result: login.LoginResult) => void = () => undefined;
    connect.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    // Pas d'`await` ici : `fireEvent` attend la fin du gestionnaire, donc celle
    // de l'essai.
    const pressed = fireEvent.press(screen.getByTestId('sign-in-btn'));

    await waitFor(() => expect(screen.queryByTestId('sign-in-error')).toBe(null));
    finish({ ok: false, error: 'cancelled' });
    await pressed;
  });

  // `/callback` recouvre l'accueil sur Android : sans ce retour, l'erreur
  // s'affiche sur un écran que personne ne voit.
  it("revient à l'accueil quand « Connexion en cours… » le recouvre", async () => {
    mockCurrentRoute = 'callback';
    connect.mockResolvedValue({ ok: false, error: 'profile-unavailable' });
    await renderWelcome();

    await fireEvent.press(screen.getByTestId('sign-in-btn'));

    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith('/welcome'));
  });

  // La personne quitte le navigateur en ouvrant un lien de réunion : `signIn`
  // rend `cancelled`, et revenir à l'accueil fermerait la réunion.
  it("ne ferme pas l'écran ouvert entre-temps", async () => {
    mockCurrentRoute = 'room/[slug]/prejoin';
    connect.mockResolvedValue({ ok: false, error: 'cancelled' });
    await renderWelcome();

    await fireEvent.press(screen.getByTestId('sign-in-btn'));

    await waitFor(() => expect(screen.getByTestId('sign-in-error')).toBeOnTheScreen());
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it("mène à l'accueil connecté quand elle aboutit", async () => {
    mockCurrentRoute = 'callback';
    connect.mockResolvedValue(ACCOUNT);
    await renderWelcome();

    await fireEvent.press(screen.getByTestId('sign-in-btn'));

    await waitFor(() => expect(mockEnterHome).toHaveBeenCalledTimes(1));
    expect(mockDismissTo).not.toHaveBeenCalled();
    expect(screen.queryByTestId('sign-in-error')).toBe(null);
  });
});

// Task 6 : l'entrée invité, DÉTACHÉE sous les actions de compte. Le
// bouton ouvre la feuille déjà construite pour « Rejoindre » (`JoinSheet`),
// dont la validation déclenche TROIS instructions dans `onJoinRoom` : fermer
// la feuille, démarrer une session invité sur le serveur choisi, pousser le
// pré-join. Trois instructions, donc au moins trois assertions qui les nomment.
describe("l'entrée invité", () => {
  it('ouvre la feuille de saisie', async () => {
    await renderWelcome();
    expect(screen.queryByTestId('welcome-join-sheet')).toBe(null);

    await fireEvent.press(screen.getByTestId('join-as-guest-btn'));

    expect(screen.getByTestId('welcome-join-sheet')).toBeOnTheScreen();
  });

  // DEUX instructions dans ce gestionnaire, donc deux assertions : ouvrir la
  // session, et naviguer. Le compte d'instructions est le compte d'assertions.
  it('ouvre une session invité sur le serveur choisi', async () => {
    const start = jest.spyOn(guest, 'startGuestSession');
    await renderWelcome();
    await fireEvent.press(screen.getByTestId('join-as-guest-btn'));

    await fireEvent.changeText(screen.getByTestId('welcome-join-sheet-input'), 'abcdefghij');
    await fireEvent.press(screen.getByTestId('welcome-join-sheet-submit'));

    // `host` PARLE en nom d'hôte, `startGuestSession` ATTEND une URL complète :
    // c'est la conversion à la frontière que ce test garde, pas seulement le
    // fait de l'appel.
    expect(start).toHaveBeenCalledWith('https://meet.linagora.com');
  });

  it('pousse le pré-join du salon saisi', async () => {
    await renderWelcome();
    await fireEvent.press(screen.getByTestId('join-as-guest-btn'));
    await fireEvent.changeText(screen.getByTestId('welcome-join-sheet-input'), 'abcdefghij');
    await fireEvent.press(screen.getByTestId('welcome-join-sheet-submit'));

    expect(mockPush).toHaveBeenCalledWith('/room/abc-defg-hij/prejoin');
  });

  // La QUATRIÈME chose que fait cet écran, et la seule qu'aucun test ne
  // tenait : le câblage `onHostChange={setHost}`.
  //
  // Le supprimer était une mutation VERTE — les trois tests ci-dessus passent
  // tous par l'hôte par défaut, que le collage ne fait pas bouger. Sur
  // appareil, la conséquence est entière : quelqu'un colle un lien
  // `meet.acme.com`, la feuille continue d'afficher `meet.linagora.com`, la
  // session invité s'ouvre sur l'instance par défaut, et le salon y est
  // « introuvable ». La Décision 4 du partenaire humain — « un lien collé
  // garde toujours SON hôte » — est exactement ce que ce test garde.
  //
  // L'assertion porte sur la SESSION ouverte, pas sur ce que la feuille
  // affiche : c'est elle qui décide quel serveur sera interrogé ensuite.
  it("ouvre la session sur l'hôte du lien COLLÉ, pas sur celui par défaut", async () => {
    const start = jest.spyOn(guest, 'startGuestSession');
    clipboard.getStringAsync.mockResolvedValue('https://meet.acme.com/abc-defg-hij');
    await renderWelcome();
    await fireEvent.press(screen.getByTestId('join-as-guest-btn'));

    await fireEvent.press(screen.getByTestId('welcome-join-sheet-paste'));
    // Le collage remplit les dix cases ET remonte l'hôte : attendre le premier
    // prouve que le second est arrivé, les deux venant du même gestionnaire.
    await waitFor(() =>
      expect(screen.getByTestId('welcome-join-sheet-cell-0')).toHaveTextContent('a'),
    );
    await fireEvent.press(screen.getByTestId('welcome-join-sheet-submit'));

    expect(start).toHaveBeenCalledWith('https://meet.acme.com');
  });

  // L'écran reste ouvert sous la réunion : garder l'hôte collé enverrait là-bas
  // un code tapé ensuite pour le serveur habituel.
  it('revient au serveur par défaut pour la réunion suivante', async () => {
    const start = jest.spyOn(guest, 'startGuestSession');
    clipboard.getStringAsync.mockResolvedValue('https://meet.acme.com/abc-defg-hij');
    await renderWelcome();
    await fireEvent.press(screen.getByTestId('join-as-guest-btn'));
    await fireEvent.press(screen.getByTestId('welcome-join-sheet-paste'));
    await waitFor(() =>
      expect(screen.getByTestId('welcome-join-sheet-cell-0')).toHaveTextContent('a'),
    );
    await fireEvent.press(screen.getByTestId('welcome-join-sheet-submit'));

    await fireEvent.press(screen.getByTestId('join-as-guest-btn'));
    await fireEvent.changeText(screen.getByTestId('welcome-join-sheet-input'), 'klmnopqrst');
    await fireEvent.press(screen.getByTestId('welcome-join-sheet-submit'));

    expect(start).toHaveBeenLastCalledWith('https://meet.linagora.com');
  });

  // La conséquence VISIBLE du même câblage : la rangée de serveur montre
  // l'hôte adopté. Sans elle, on aurait la session juste et l'affichage
  // menteur — deux instructions, deux assertions.
  it("montre l'hôte adopté dans la rangée de serveur", async () => {
    clipboard.getStringAsync.mockResolvedValue('https://meet.acme.com/abc-defg-hij');
    await renderWelcome();
    await fireEvent.press(screen.getByTestId('join-as-guest-btn'));

    await fireEvent.press(screen.getByTestId('welcome-join-sheet-paste'));

    await waitFor(() =>
      expect(screen.getByTestId('welcome-join-sheet-host')).toHaveTextContent('meet.acme.com'),
    );
  });

  // La TROISIÈME instruction du même gestionnaire — fermer la feuille — est
  // absente du brief. Sans cette assertion, retirer `setJoinOpen(false)` ne
  // rougirait rien : c'est précisément le trou qu'AGENTS.md documente
  // (« recenser aussi les EFFETS »), cherché ici avant l'implémentation.
  //
  // `waitFor`, pas une assertion synchrone : la FERMETURE de `Modal` ne
  // remonte `visibleInternal` à `false` que dans le callback de
  // `Animated.timing(...).start(…)` (`Modal.tsx:132-141`), qui reste
  // asynchrone même à `animation.scale: 0` — à la différence de l'OUVERTURE,
  // posée en synchrone dans le même effet (`Modal.tsx:150`). Mesuré : une
  // assertion synchrone ici échoue en montrant la feuille encore montée.
  it('referme la feuille une fois la session ouverte', async () => {
    await renderWelcome();
    await fireEvent.press(screen.getByTestId('join-as-guest-btn'));
    await fireEvent.changeText(screen.getByTestId('welcome-join-sheet-input'), 'abcdefghij');
    await fireEvent.press(screen.getByTestId('welcome-join-sheet-submit'));

    await waitFor(() => expect(screen.queryByTestId('welcome-join-sheet')).toBe(null));
  });
});

describe("l'ordre des actions", () => {
  /**
   * Décision de Michel-Marie le 2026-08-05, prise APRÈS avoir vu l'écran sur
   * un Pixel : l'entrée invité passe EN TÊTE, au-dessus des actions de
   * compte. La veille elle était détachée en dessous, et l'appareil réel a
   * montré qu'elle s'y lisait comme une note de bas de page.
   *
   * Ce test existe parce qu'une décision de placement ne se garde pas toute
   * seule : rien dans le rendu n'échouerait si un remaniement la replaçait en
   * bas, et la capture d'écran qui a motivé le changement ne sera plus là pour
   * le rappeler.
   *
   * On compare des POSITIONS dans l'arbre rendu, pas des coordonnées : RNTL ne
   * met rien en page, donc aucune géométrie n'est disponible — c'est l'ordre
   * de rendu qui est observable, et c'est lui qui produit l'ordre visuel dans
   * une colonne flex.
   */
  it("rend l'entrée invité AVANT les actions de compte", async () => {
    await renderWelcome();

    const ordre: string[] = [];
    const parcourir = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      const n = node as { props?: { testID?: string }; children?: unknown[] };
      const id = n.props?.testID;
      if (typeof id === 'string') ordre.push(id);
      for (const enfant of n.children ?? []) parcourir(enfant);
    };
    parcourir(screen.toJSON());

    const invite = ordre.indexOf('join-as-guest-btn');
    const connecter = ordre.indexOf('sign-in-btn');
    expect(invite).toBeGreaterThanOrEqual(0);
    expect(connecter).toBeGreaterThanOrEqual(0);
    expect(invite).toBeLessThan(connecter);
  });
});
