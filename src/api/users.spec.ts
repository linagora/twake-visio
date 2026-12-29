import { toMe } from 'src/api/users';

describe('toMe', () => {
  it('préfère le nom complet, puis le nom court, puis l’adresse', () => {
    const raw = { id: 'u-1', email: 'ada@example.org' };

    expect(toMe({ ...raw, full_name: 'Ada Lovelace', short_name: 'Ada' }).displayName).toBe(
      'Ada Lovelace',
    );
    expect(toMe({ ...raw, full_name: null, short_name: 'Ada' }).displayName).toBe('Ada');
    expect(toMe(raw).displayName).toBe('ada@example.org');
  });

  it("rend une chaîne vide pour un compte sans adresse : le serveur l'autorise", () => {
    expect(toMe({ id: 'u-1', email: null })).toEqual({ id: 'u-1', email: '', displayName: '' });
  });
});
