import { Linking } from 'react-native';

import { openReportMail } from 'src/rooms/reportMail';

beforeEach(() => {
  jest.restoreAllMocks();
});

describe('openReportMail', () => {
  it('ouvre un e-mail au support, objet et texte déjà remplis', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

    const isOpened = await openReportMail({
      subject: 'Twake Visio : signaler un participant',
      body: 'Participant : Ada & Bob\nRéunion : https://meet.linagora.com/abc-defg-hij',
    });

    expect(isOpened).toBe(true);
    expect(openURL).toHaveBeenCalledWith(
      'mailto:support@twake.app' +
        '?subject=Twake%20Visio%20%3A%20signaler%20un%20participant' +
        '&body=Participant%20%3A%20Ada%20%26%20Bob%0AR%C3%A9union%20%3A%20https%3A%2F%2Fmeet.linagora.com%2Fabc-defg-hij',
    );
  });

  it('dit qu’aucune application ne sait l’ouvrir, au lieu de jeter', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('No Activity found'));

    await expect(openReportMail({ subject: 's', body: 'b' })).resolves.toBe(false);
  });
});
