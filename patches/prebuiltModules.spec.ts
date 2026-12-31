import packageJson from '../package.json';

// Node n'est pas dans les types du projet, parce que l'application n'y a pas
// accès : ce test est le seul à en avoir besoin.
const { existsSync, readdirSync, readFileSync } = jest.requireActual<{
  existsSync(path: string): boolean;
  readdirSync(path: string): readonly string[];
  readFileSync(path: string, encoding: 'utf8'): string;
}>('fs');

const ROOT = `${__dirname}/..`;

type Settings = {
  readonly expo?: {
    readonly autolinking?: { readonly android?: { readonly buildFromSource?: readonly string[] } };
  };
};

// Sur Android, un module Expo est livré déjà compilé, dans son dossier
// `local-maven-repo`. Une rustine posée sur ses sources ne change alors rien, et
// rien ne le dit : l'application se compile, avec le défaut dedans.
describe('les rustines de `patches/`', () => {
  const patched = readdirSync(__dirname)
    .filter((file) => file.endsWith('.patch'))
    .filter((file) => readFileSync(`${__dirname}/${file}`, 'utf8').includes('/android/'))
    .map((file) => file.replace(/\+[^+]+\.patch$/, '').replace('+', '/'));

  it('visent des paquets installés', () => {
    expect(patched).not.toEqual([]);
    for (const name of patched) {
      expect([name, existsSync(`${ROOT}/node_modules/${name}/package.json`)]).toEqual([name, true]);
    }
  });

  it('sont compilées : le module est construit depuis ses sources', () => {
    const settings: Settings = packageJson;
    const prebuilt = patched.filter((name) =>
      existsSync(`${ROOT}/node_modules/${name}/local-maven-repo`),
    );

    expect(settings.expo?.autolinking?.android?.buildFromSource ?? []).toEqual(
      expect.arrayContaining(prebuilt),
    );
  });
});
