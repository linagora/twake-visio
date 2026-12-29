import { act, render, screen } from '@testing-library/react-native';
import { ExpoRoot, router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { Text } from 'react-native';

import RootLayout from '../../app/_layout';
import * as nativeIntent from '../../app/+native-intent';

// La VRAIE coque et le VRAI expo-router, démarrés comme sur l'appareil. La coque
// ne rend rien tant que les traductions et les polices ne sont pas chargées, et
// c'est pendant ce temps-là que tout se jouait.
jest.mock('expo-linking', () => ({
  ...jest.requireActual<object>('expo-linking'),
  // Le schéma se lit d'ordinaire dans le manifeste, absent sous Jest.
  createURL: (path: string) => `twakevisio://${path}`,
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  getLinkingURL: jest.fn(),
}));
jest.mock('expo-notifications', () => ({
  DEFAULT_ACTION_IDENTIFIER: 'appui',
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  clearLastNotificationResponse: jest.fn(),
  getLastNotificationResponseAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
}));
jest.mock('src/notifications/schedule', () => ({
  registerCategory: jest.fn(async () => undefined),
}));
jest.mock('src/notifications/job', () => ({ runReminderSync: jest.fn(async () => undefined) }));
jest.mock('src/auth/sessionGuard', () => ({ useSessionGuard: jest.fn() }));
// Les deux chargements que la coque attend. Chaque test les termine lui-même,
// dans l'ordre qu'il veut.
const mockLoads = { fonts: (): void => undefined, texts: (): void => undefined };
jest.mock('src/i18n', () => ({
  initI18n: (): Promise<void> =>
    new Promise((resolve) => {
      mockLoads.texts = resolve;
    }),
}));
jest.mock('@expo-google-fonts/manrope', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return {
    useFonts: (): readonly [boolean] => {
      const [loaded, setLoaded] = react.useState(false);
      mockLoads.fonts = () => setLoaded(true);
      return [loaded];
    },
  };
});

const linking = jest.requireMock('expo-linking') as {
  addEventListener: jest.Mock;
  getLinkingURL: jest.Mock;
};
const notifications = jest.requireMock('expo-notifications') as {
  getLastNotificationResponseAsync: jest.Mock;
};

function Home(): React.ReactElement {
  return <Text>accueil</Text>;
}

function Entry(): React.ReactElement {
  return <Text>{`entrée de ${String(useLocalSearchParams().slug)}`}</Text>;
}

// Ce que Metro donne à expo-router : les fichiers de `app/`, par leur chemin.
const FILES: Readonly<Record<string, unknown>> = {
  './_layout.tsx': { default: RootLayout },
  './+native-intent.tsx': nativeIntent,
  './index.tsx': { default: Home },
  './room/[slug]/prejoin.tsx': { default: Entry },
  './room/[slug]/call.tsx': { default: Home },
};
const context = Object.assign((file: string) => FILES[file], {
  id: 'app',
  keys: () => Object.keys(FILES),
  resolve: (file: string) => file,
});

async function launch(): Promise<void> {
  await render(<ExpoRoot context={context as never} />);
  await act(async () => mockLoads.texts());
  await act(async () => mockLoads.fonts());
}

beforeEach(() => {
  jest.clearAllMocks();
  linking.getLinkingURL.mockReturnValue(null);
  notifications.getLastNotificationResponseAsync.mockReset().mockResolvedValue(null);
});

describe("l'application fermée", () => {
  it('démarre sur son accueil quand on touche son icône', async () => {
    await launch();

    expect(screen.getByText('accueil')).toBeOnTheScreen();
  });

  it("s'ouvre sur l'entrée de la réunion dont on touche le lien", async () => {
    linking.getLinkingURL.mockReturnValue('https://meet.linagora.com/abc-defg-hij');

    await launch();

    expect(screen.getByText('entrée de abc-defg-hij')).toBeOnTheScreen();
  });

  it.each([
    ['texts', 'fonts'],
    ['fonts', 'texts'],
  ] as const)(
    "s'ouvre sur l'entrée de la réunion dont on touche le rappel (%s, puis %s)",
    async (first, last) => {
      const response = {
        actionIdentifier: 'appui',
        notification: { request: { content: { data: { slug: 'abc-defg-hij' } } } },
      };
      // Cinq lectures au plus, pour que la boucle décrite plus bas échoue au lieu
      // de bloquer la suite.
      for (let i = 0; i < 5; i += 1) {
        notifications.getLastNotificationResponseAsync.mockResolvedValueOnce(response);
      }
      await render(<ExpoRoot context={context as never} />);
      await act(async () => mockLoads[first]());

      // Une navigation partie avant que la pile soit montée recrée la coque, qui
      // relit la réponse et navigue encore, sans fin : c'était l'écran blanc.
      expect(notifications.getLastNotificationResponseAsync).not.toHaveBeenCalled();
      expect(screen.queryByText('accueil')).toBe(null);

      await act(async () => mockLoads[last]());

      expect(screen.getByText('entrée de abc-defg-hij')).toBeOnTheScreen();
      expect(notifications.getLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
    },
  );
});

describe("l'application ouverte", () => {
  it("ouvre l'entrée de la réunion par-dessus l'écran en cours, et rien d'autre", async () => {
    await launch();

    for (const [, receive] of linking.addEventListener.mock.calls) {
      await act(async () => receive({ url: 'https://meet.linagora.com/abc-defg-hij' }));
    }
    expect(screen.getByText('entrée de abc-defg-hij')).toBeOnTheScreen();

    await act(async () => router.back());

    expect(screen.getByText('accueil')).toBeOnTheScreen();
  });
});
