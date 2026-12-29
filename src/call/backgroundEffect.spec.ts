import { act, renderHook, waitFor } from '@testing-library/react-native';
import { permissions } from '@livekit/react-native-webrtc';
import { Track, type Room } from 'livekit-client';

import {
  applyEffect,
  createEffectCameraTrack,
  publishEffectCamera,
  readEffect,
  useEffectCameraPreview,
} from 'src/call/backgroundEffect';

import { FakeMediaStreamTrack } from '../../__mocks__/@livekit/react-native-webrtc';

// Le module natif est lu au CHARGEMENT de `backgroundEffect.ts` : son double doit
// donc naître dans la fabrique, avant les imports.
jest.mock('expo-modules-core', () => {
  const native = { createCameraTrack: jest.fn(), setEffect: jest.fn() };
  return {
    ...jest.requireActual('expo-modules-core'),
    requireOptionalNativeModule: () => native,
  };
});

const { createCameraTrack, setEffect } = (
  jest.requireMock('expo-modules-core') as {
    requireOptionalNativeModule: () => { createCameraTrack: jest.Mock; setEffect: jest.Mock };
  }
).requireOptionalNativeModule();
const request = permissions.request as unknown as jest.Mock;

beforeEach(() => {
  createCameraTrack.mockReset().mockResolvedValue({ id: 'piste', deviceId: 'cam-front' });
  request.mockReset().mockResolvedValue(true);
});

describe('la caméra à effet', () => {
  // Le natif ouvre la caméra sans rien demander. À la première utilisation sur
  // Android, l'aperçu restait donc noir : `SecurityException` dans le journal, et
  // aucune erreur en JavaScript.
  it("demande l'accès, puis ouvre la caméra", async () => {
    await expect(createEffectCameraTrack('user')).resolves.toBeInstanceOf(FakeMediaStreamTrack);

    expect(request).toHaveBeenCalledWith({ name: 'camera' });
    expect(createCameraTrack).toHaveBeenCalledTimes(1);
  });

  it("n'ouvre rien quand l'accès est refusé", async () => {
    request.mockResolvedValue(false);

    await expect(createEffectCameraTrack('user')).resolves.toBe(null);

    expect(createCameraTrack).not.toHaveBeenCalled();
  });

  describe('publiée en séance', () => {
    const publishTrack = jest.fn();
    const room = { localParticipant: { publishTrack } } as unknown as Room;

    beforeEach(() => publishTrack.mockReset());

    it('annonce sa source, sans quoi le serveur la refuse', async () => {
      await expect(publishEffectCamera(room, 'user')).resolves.toBe(true);

      expect(publishTrack).toHaveBeenCalledWith(expect.any(FakeMediaStreamTrack), {
        simulcast: false,
        source: Track.Source.Camera,
      });
    });

    it("ne publie rien quand l'accès est refusé", async () => {
      request.mockResolvedValue(false);

      await expect(publishEffectCamera(room, 'user')).resolves.toBe(false);

      expect(publishTrack).not.toHaveBeenCalled();
    });
  });
});

// Le pré-join et la séance partent de là : l'un choisit, l'autre doit montrer le
// même choix.
it("retient l'effet en service", () => {
  expect(readEffect()).toEqual({ kind: 'none' });

  applyEffect({ kind: 'image', index: 3 });

  expect(setEffect).toHaveBeenCalledWith('image', 3);
  expect(readEffect()).toEqual({ kind: 'image', index: 3 });
});

describe('useEffectCameraPreview', () => {
  it("rend l'image, sans rien signaler", async () => {
    const onUnavailable = jest.fn();

    const view = await renderHook(() => useEffectCameraPreview(true, onUnavailable));

    await waitFor(() => expect(view.result.current).toMatch(/^fake-stream-/));
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it.each([
    ["l'accès est refusé", () => request.mockResolvedValue(false)],
    ['la caméra ne s’ouvre pas', () => createCameraTrack.mockRejectedValue(new Error('prise'))],
  ])('le signale quand %s', async (_label, fail) => {
    fail();
    const onUnavailable = jest.fn();

    const view = await renderHook(() => useEffectCameraPreview(true, onUnavailable));

    await waitFor(() => expect(onUnavailable).toHaveBeenCalledTimes(1));
    expect(view.result.current).toBe(null);
  });

  it.each([
    ['refusé', (answer: (value: boolean) => void) => answer(false)],
    ['en échec', (_answer: unknown, fail: (error: Error) => void) => fail(new Error('prise'))],
  ])("ne signale rien d'un accès %s une fois l'écran quitté", async (_label, settle) => {
    let answer: (value: boolean) => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    request.mockReturnValue(
      new Promise<boolean>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      }),
    );
    const onUnavailable = jest.fn();
    const view = await renderHook(() => useEffectCameraPreview(true, onUnavailable));
    await view.unmount();

    await act(async () => settle(answer, fail));

    expect(onUnavailable).not.toHaveBeenCalled();
  });
});
