import { screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import React from 'react';
import { Text } from 'react-native';

import TabsLayout from '../../app/(tabs)/_layout';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const Screen = (): React.ReactElement => <Text>écran</Text>;

describe('les onglets', () => {
  // Sans libellé à nous, expo-router compose le sien sur iPhone, en anglais dans
  // toutes les langues : « Accueil, tab, 1 of 3 ».
  it.each([
    ['tab-home', 'tabs.home'],
    ['tab-historique', 'tabs.history'],
    ['tab-reglages', 'tabs.settings'],
  ])('annonce %s par son nom, et rien en anglais', async (testID, label) => {
    await renderRouter(
      {
        '(tabs)/_layout': TabsLayout,
        '(tabs)/home': Screen,
        '(tabs)/historique': Screen,
        '(tabs)/reglages': Screen,
      },
      { initialUrl: '/home' },
    );

    expect(screen.getByTestId(testID)).toHaveProp('accessibilityLabel', label);
  });
});
