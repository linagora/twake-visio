import app from '../../app.json';
import { listKnownHosts } from 'src/instance/knownInstances';

// Le système lit cette liste avant de lancer l'app, et l'app lit la sienne
// ensuite. Un site déclaré d'un seul côté ouvrirait l'app sur une réunion
// qu'elle refuse, ou laisserait le lien dans le navigateur.
describe('liens de réunion confiés à l’app par le système', () => {
  it('déclare à Android les sites que l’app connaît', () => {
    const hosts = app.expo.android.intentFilters.flatMap(({ data }) =>
      data.map(({ host }) => host),
    );

    expect(hosts).toEqual(listKnownHosts());
  });

  it('déclare les mêmes à iOS', () => {
    expect(app.expo.ios.associatedDomains).toEqual(
      listKnownHosts().map((host) => `applinks:${host}`),
    );
  });
});
