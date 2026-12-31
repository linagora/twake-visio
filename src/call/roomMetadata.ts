// `metadata` est une chaîne libre, partagée avec d'autres fonctionnalités et
// écrite par un serveur que nous ne contrôlons pas : tout ce qui n'est pas un
// objet JSON est traité comme une absence, jamais comme une erreur.
export function readMetadata(metadata: string | undefined): Record<string, unknown> | null {
  if (metadata === undefined || metadata.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(metadata);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}
