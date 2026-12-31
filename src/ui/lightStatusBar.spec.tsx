import { act, fireEvent, screen } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import React, { useState } from 'react';
import { Text } from 'react-native';

import { BASE_STATUS_BAR_STYLE, LightStatusBar } from 'src/ui/lightStatusBar';

function CallScreen(): React.ReactElement {
  const [isDark, setIsDark] = useState(true);
  return (
    <>
      {isDark ? <LightStatusBar /> : null}
      <Text onPress={() => setIsDark(false)}>terminer</Text>
    </>
  );
}

const ROUTES = {
  _layout: () => <Stack screenOptions={{ statusBarStyle: BASE_STATUS_BAR_STYLE }} />,
  home: () => <Text>accueil</Text>,
  call: CallScreen,
};

// Ce que l'écran NATIF reçoit : c'est lui qu'iOS interroge, pas `StatusBar`.
const nativeStyles = (): unknown[] =>
  screen.container
    .queryAll((node) => node.type === 'RNSScreen')
    .map((node) => node.props.statusBarStyle);

describe('LightStatusBar', () => {
  it("éclaircit les icônes de son écran, et d'aucun autre", async () => {
    await renderRouter(ROUTES, { initialUrl: '/home' });
    expect(nativeStyles()).toEqual(['dark']);

    await act(async () => router.push('/call'));

    expect(nativeStyles()).toEqual(['dark', 'light']);
  });

  it('rend les icônes sombres quand la surface sombre disparaît', async () => {
    await renderRouter(ROUTES, { initialUrl: '/call' });
    expect(nativeStyles()).toEqual(['light']);

    await fireEvent.press(screen.getByText('terminer'));

    expect(nativeStyles()).toEqual(['dark']);
  });
});
