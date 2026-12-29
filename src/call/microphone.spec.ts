import { permissions } from '@livekit/react-native-webrtc';
import type { Room } from 'livekit-client';

import { turnMicrophoneOff, turnMicrophoneOn } from 'src/call/microphone';

const request = permissions.request as unknown as jest.Mock;
const setMicrophoneEnabled = jest.fn();
const ROOM = { localParticipant: { setMicrophoneEnabled } } as unknown as Room;

beforeEach(() => {
  request.mockReset().mockResolvedValue(true);
  setMicrophoneEnabled.mockReset().mockResolvedValue({ trackSid: 'TR_micro' });
});

describe('le micro', () => {
  it("s'allume une fois l'accès accordé", async () => {
    await turnMicrophoneOn(ROOM);

    expect(request.mock.calls).toEqual([[{ name: 'microphone' }]]);
    expect(setMicrophoneEnabled.mock.calls).toEqual([[true]]);
  });

  // LiveKit reposerait aussitôt la question.
  it("rejette sans rien publier quand l'accès est refusé", async () => {
    request.mockResolvedValue(false);

    await expect(turnMicrophoneOn(ROOM)).rejects.toThrow('microphone access denied');

    expect(setMicrophoneEnabled).not.toHaveBeenCalled();
  });

  // Une publication perdue laisse LiveKit rendre `undefined` à tous les essais
  // suivants : sans ce rejet, le bouton dirait « allumé » dans le vide.
  it("rejette quand rien n'est publié", async () => {
    setMicrophoneEnabled.mockResolvedValue(undefined);

    await expect(turnMicrophoneOn(ROOM)).rejects.toThrow('microphone not published');
  });

  it('se coupe sans rien demander', async () => {
    await turnMicrophoneOff(ROOM);

    expect(setMicrophoneEnabled.mock.calls).toEqual([[false]]);
    expect(request).not.toHaveBeenCalled();
  });
});
