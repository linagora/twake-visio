import { act, render } from '@testing-library/react-native';
import { ExpoRoot, router, Stack } from 'expo-router';
import { getMockContext } from 'expo-router/testing-library';
import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';

import Index from '../../app/index';

const Welcome = (): React.ReactElement => <Text>bienvenue</Text>;
const Settings = (): React.ReactElement => <Text>réglages</Text>;

// Comme la vraie coque, qui attend ses textes et ses polices : la pile n'arrive
// qu'APRÈS le premier rendu. Sans cette attente, le défaut ne se voit pas.
function Layout(): React.ReactElement | null {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void Promise.resolve().then(() => setReady(true));
  }, []);
  return ready ? <Stack /> : null;
}

const ROUTES = {
  _layout: Layout,
  index: Index,
  welcome: Welcome,
  '(tabs)/home': Welcome,
  settings: Settings,
};

describe("quand Android recrée l'activité sans relancer l'app", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  // La nouvelle racine se monte AVANT que l'ancienne disparaisse, dans le même
  // JavaScript. Jusqu'au SDK 57, l'ancienne consommait la redirection de la
  // nouvelle, qui restait vide.
  it('affiche le premier écran dans la nouvelle racine, qui garde la navigation', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const context = getMockContext(ROUTES);
    const before = await render(<ExpoRoot context={context} location="/" />);
    expect(before.queryByText('bienvenue')).not.toBe(null);
    expect(warn).not.toHaveBeenCalled();

    const after = await render(<ExpoRoot context={context} location="/" />);

    // Le SDK 58 l'annonce en développement : c'est la preuve que les deux
    // racines ont bien vécu ensemble.
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('mounted a second time'));
    expect(after.queryByText('bienvenue')).not.toBe(null);

    // Android retire l'ancienne racine en DERNIER : elle ne doit pas emporter
    // `router`, que la nouvelle utilise.
    await before.unmount();
    await act(async () => router.push('/settings'));

    expect(after.queryByText('réglages')).not.toBe(null);
  });
});
