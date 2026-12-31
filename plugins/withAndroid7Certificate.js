/* global __dirname */
const { cpSync } = require('fs');
const { join } = require('path');

const { withDangerousMod } = require('expo/config-plugins');

/**
 * Fait accepter à Android 7 les certificats de Let's Encrypt.
 *
 * Son autorité, ISRG Root X1, n'est dans le magasin du téléphone qu'à partir
 * d'Android 7.1.1 (https://letsencrypt.org/docs/certificate-compatibility/).
 * Avant, l'application s'installait et s'ouvrait, mais n'entrait dans aucune
 * réunion : meet.linagora.com et sso.linagora.com en dépendent. Constaté le
 * 2026-12-29 sur Android 7.0.
 *
 * `android7-certificate/` est copié tel quel dans les sources de la variante
 * `release`. Pas dans celles de mise au point : une configuration réseau y fait
 * ignorer `usesCleartextTraffic`, et Metro, servi en http, deviendrait
 * injoignable.
 */
function trustLetsEncrypt(androidRoot) {
  cpSync(join(__dirname, 'android7-certificate'), join(androidRoot, 'app', 'src', 'release'), {
    recursive: true,
  });
}

module.exports = function withAndroid7Certificate(config) {
  return withDangerousMod(config, [
    'android',
    (modConfig) => {
      trustLetsEncrypt(modConfig.modRequest.platformProjectRoot);
      return modConfig;
    },
  ]);
};
module.exports.trustLetsEncrypt = trustLetsEncrypt;
