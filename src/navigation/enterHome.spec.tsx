import { act, screen } from '@testing-library/react-native';
import { router, Stack, type Href } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { renderRouter } from 'expo-router/testing-library';
import React, { useEffect } from 'react';
import { Text } from 'react-native';

import { enterHome } from 'src/navigation/enterHome';

// La VRAIE pile d'écrans d'expo-router, et non un double : ce qui compte est ce
// qu'il en reste après la connexion, et aucun `toHaveBeenCalledWith` ne le dit.
let mounted: string[] = [];
let homeMounts = 0;

function makeScreen(name: string): () => React.ReactElement {
  return function Screen() {
    useEffect(() => {
      mounted = [...mounted, name];
      if (name === 'home') homeMounts += 1;
      return () => {
        mounted = mounted.filter((other) => other !== name);
      };
    }, []);
    return <Text testID={name}>{name}</Text>;
  };
}

// L'accueil vit dans la coque des onglets, comme dans `app/` : c'est elle que
// `replace` garde quand elle est déjà là.
const ROUTES = {
  _layout: () => <Stack />,
  '(tabs)/_layout': () => (
    <Tabs>
      <Tabs.Screen name="home" />
    </Tabs>
  ),
  '(tabs)/home': makeScreen('home'),
  callback: makeScreen('callback'),
  server: makeScreen('server'),
  welcome: makeScreen('welcome'),
};

describe('enterHome', () => {
  beforeEach(() => {
    mounted = [];
    homeMounts = 0;
  });

  it.each<[string, string, readonly Href[], number]>([
    ["depuis l'écran de bienvenue", '/welcome', [], 1],
    ['au retour du navigateur, sur Android', '/welcome', ['/callback'], 1],
    ["depuis l'adresse d'une organisation", '/welcome', ['/server', '/callback'], 1],
    // L'accueil d'une session perdue est resté dessous. Il a lu le compte à son
    // montage : c'est un NOUVEL accueil qu'il faut.
    ["depuis un accueil dont la session s'est perdue", '/home', ['/welcome', '/callback'], 2],
  ])('ne laisse que l’accueil, et un neuf, %s', async (_label, start, pushed, mounts) => {
    await renderRouter(ROUTES, { initialUrl: start });
    for (const route of pushed) await act(async () => router.push(route));

    await act(async () => enterHome());

    expect(screen.getByTestId('home')).toBeOnTheScreen();
    expect(mounted).toEqual(['home']);
    expect(homeMounts).toBe(mounts);
  });
});
