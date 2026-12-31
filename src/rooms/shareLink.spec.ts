import { Platform, Share } from 'react-native';
import { shareMeetingLink } from './shareLink';

const LINK = 'https://meet.linagora.com/abc-defg-hij';

beforeEach(() => {
  jest.restoreAllMocks();
});

describe('shareMeetingLink', () => {
  it('envoie le lien une seule fois sur iPhone et iPad', async () => {
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });

    await shareMeetingLink(LINK);

    expect(share).toHaveBeenCalledWith({ url: LINK });
  });

  it('envoie le lien comme texte sur Android, qui ignore `url`', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });

    await shareMeetingLink(LINK);

    expect(share).toHaveBeenCalledWith({ message: LINK });
  });

  it('ne traite pas un partage annulé comme une erreur', async () => {
    jest.spyOn(Share, 'share').mockRejectedValue(new Error('annulé'));

    await expect(shareMeetingLink(LINK)).resolves.toBeUndefined();
  });
});
