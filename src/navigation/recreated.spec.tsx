import { render } from '@testing-library/react-native';
import { ExpoRoot, Stack } from 'expo-router';
import { getMockContext } from 'expo-router/testing-library';
import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';

import Index from '../../app/index';

const Welcome = (): React.ReactElement => <Text>bienvenue</Text>;

// Comme la vraie coque, qui attend ses textes et ses polices : la pile n'arrive
// qu'APRÈS le premier rendu. Sans cette attente, le défaut ne se voit pas.
function Layout(): React.ReactElement | null {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void Promise.resolve().then(() => setReady(true));
  }, []);
  return ready ? <Stack /> : null;
}

const ROUTES = { _layout: Layout, index: Index, welcome: Welcome, '(tabs)/home': Welcome };

describe("quand Android recrée l'activité sans relancer l'app", () => {
  // La nouvelle racine se monte AVANT que l'ancienne disparaisse, dans le même
  // JavaScript. Jusqu'au SDK 57, l'ancienne consommait la redirection de la
  // nouvelle, qui restait vide.
  it('affiche aussi le premier écran dans la nouvelle racine', async () => {
    // Le SDK 58 annonce en développement qu'une seconde racine se monte.
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const context = getMockContext(ROUTES);
    const before = await render(<ExpoRoot context={context} location="/" />);
    expect(before.queryByText('bienvenue')).not.toBe(null);

    const after = await render(<ExpoRoot context={context} location="/" />);

    expect(after.queryByText('bienvenue')).not.toBe(null);
  });
});
