import { X509Certificate } from 'crypto';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { trustLetsEncrypt } from './withAndroid7Certificate';

describe('trustLetsEncrypt', () => {
  let android: string;
  const read = (path: string): string =>
    readFileSync(join(android, 'app', 'src', 'release', path), 'utf8');

  beforeEach(() => {
    android = mkdtempSync(join(tmpdir(), 'android-'));
    trustLetsEncrypt(android);
  });

  afterEach(() => {
    rmSync(android, { recursive: true });
  });

  it('désigne sa configuration dans le manifeste de la version publiée', () => {
    expect(read('AndroidManifest.xml')).toContain(
      'android:networkSecurityConfig="@xml/network_security_config"',
    );
  });

  it("ajoute l'autorité sur Android 7, sans retirer celles du téléphone", () => {
    const config = read('res/xml/network_security_config.xml');

    expect(config).toContain('<certificates src="system" />');
    expect(config).toContain('<certificates src="@raw/isrg_root_x1" />');
  });

  // Se fier à un certificat de plus engage toute l'application : l'empreinte
  // est celle que publie Let's Encrypt, et rien ne doit l'accompagner.
  it("n'ajoute que ISRG Root X1", () => {
    const pem = read('res/raw/isrg_root_x1.pem');

    expect(pem.match(/BEGIN CERTIFICATE/g)).toHaveLength(1);
    expect(new X509Certificate(pem).fingerprint256).toBe(
      '96:BC:EC:06:26:49:76:F3:74:60:77:9A:CF:28:C5:A7:CF:E8:A3:C0:AA:E1:1A:8F:FC:EE:05:C0:BD:DF:08:C6',
    );
  });

  it("n'ajoute aucune autorité à partir d'Android 8", () => {
    expect(read('res/xml-v26/network_security_config.xml')).not.toContain('<certificates');
  });
});
