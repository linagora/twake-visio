import { keepLatestLink } from './withLatestLink';

const TEMPLATE = `package com.linagora.twakevisio

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
  }
}
`;

describe('keepLatestLink', () => {
  it("retient l'intent reçu avant de le passer à React Native", () => {
    const activity = keepLatestLink(TEMPLATE);

    expect(activity).toMatch(
      /class MainActivity : ReactActivity\(\) \{\n[^}]*override fun onNewIntent\(intent: android\.content\.Intent\) \{\s+setIntent\(intent\)\s+super\.onNewIntent\(intent\)\s+\}/,
    );
    expect(activity).toContain('super.onCreate(null)');
  });

  it("n'ajoute rien la seconde fois : `prebuild` repasse sur le même fichier", () => {
    const once = keepLatestLink(TEMPLATE);

    expect(keepLatestLink(once)).toBe(once);
  });

  it("échoue si le gabarit d'Expo a changé, au lieu de perdre les liens en silence", () => {
    expect(() => keepLatestLink('class MainActivity : AppCompatActivity() {')).toThrow(
      /withLatestLink/,
    );
  });
});
