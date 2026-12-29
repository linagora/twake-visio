import { act, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { CallNotice } from 'src/screens/room/callNotice';
import { CHAT_FOOTER_HEIGHT } from 'src/screens/room/chatPanel';

const HOME_INDICATOR = 34;

function notice(overrides: Partial<React.ComponentProps<typeof CallNotice>>): React.ReactElement {
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { height: 874, width: 402, x: 0, y: 0 },
        insets: { bottom: HOME_INDICATOR, left: 0, right: 0, top: 59 },
      }}
    >
      <PaperProvider theme={{ animation: { scale: 0 } }}>
        <CallNotice
          isBarHidden={false}
          isChatOpen={false}
          message="Lien copié"
          onNoticeDismiss={jest.fn()}
          {...overrides}
        />
      </PaperProvider>
    </SafeAreaProvider>
  );
}

describe('CallNotice', () => {
  it('dit le message, et rien quand il n’y en a pas', async () => {
    const view = await render(notice({}));
    expect(screen.getByTestId('call-notice')).toHaveTextContent('Lien copié');

    await view.rerender(notice({ message: null }));

    await waitFor(() => expect(screen.queryByTestId('call-notice')).toBe(null));
  });

  it('se retire de lui-même', async () => {
    jest.useFakeTimers();
    const onNoticeDismiss = jest.fn();
    await render(notice({ onNoticeDismiss }));

    await act(async () => {
      jest.runAllTimers();
    });

    expect(onNoticeDismiss).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  // L'ancre n'a pas de hauteur et précède la barre : ce rembourrage est donc tout
  // l'écart entre le message et ce qu'il a dessous.
  it.each([
    ['touche la barre, qui porte déjà l’encoche', {}, 0],
    ['laisse libre la zone de saisie du chat', { isChatOpen: true }, CHAT_FOOTER_HEIGHT],
    ['dégage l’indicateur d’accueil quand la barre est masquée', { isBarHidden: true }, 34],
  ])('%s', async (_label, props, gap) => {
    await render(notice(props));

    // La vue que Paper positionne en absolu. Il n'y donne aucun `testID`.
    const [wrapper] = screen.getByTestId('call-notice-anchor').children;
    expect(wrapper).toHaveStyle({ bottom: 0, paddingBottom: gap, position: 'absolute' });
  });
});
