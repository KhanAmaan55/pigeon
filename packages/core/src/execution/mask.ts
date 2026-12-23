/**
 * Secret masking for anything shown or stored about a sent request (results, timeline, error
 * details, history): `PreparedRequest.meta.secretValues` holds the resolved values of secret
 * variables.
 *
 * Values shorter than {@link MIN_MASKED_LENGTH} are not masked in free text (they would match
 * everywhere); a result that used one is flagged so it is never stored (`hasShortSecret`).
 */

export const SECRET_MASK = '••••••';
export const MIN_MASKED_LENGTH = 4;

/** `text` with every secret value (longest first) replaced by {@link SECRET_MASK}. */
export function maskSecrets(text: string, secrets: readonly string[]): string {
  return [...secrets]
    .filter((secret) => secret.length >= MIN_MASKED_LENGTH)
    .sort((a, b) => b.length - a.length)
    .reduce((masked, secret) => masked.split(secret).join(SECRET_MASK), text);
}

/** Marks where the script sandbox cut a long text; `maskScriptText` removes it. */
export const TEXT_CUT = '\uE000';

/** `maskSecrets` for script output, where a length limit may have cut a secret in two. */
export function maskScriptText(text: string, secrets: readonly string[]): string {
  const pieces = text.split(TEXT_CUT);
  return pieces
    .map((piece, i) =>
      maskSecrets(i < pieces.length - 1 ? maskCutEnd(piece, secrets) : piece, secrets),
    )
    .join('');
}

/** `text` with the start of a secret at its very end (the rest was cut off) masked. */
function maskCutEnd(text: string, secrets: readonly string[]): string {
  let cut = 0;
  for (const secret of secrets) {
    if (secret.length < MIN_MASKED_LENGTH) continue;
    let length = Math.min(secret.length, text.length);
    while (length > cut && !text.endsWith(secret.slice(0, length))) length -= 1;
    cut = Math.max(cut, length);
  }
  return cut === 0 ? text : text.slice(0, -cut) + SECRET_MASK;
}

/** True when some secret is too short to be masked in free text. */
export function hasShortSecret(secrets: readonly string[]): boolean {
  return secrets.some((secret) => secret.length > 0 && secret.length < MIN_MASKED_LENGTH);
}

/** Headers with secret values masked; names are never secret. */
export function maskHeaders(
  headers: ReadonlyArray<readonly [string, string]>,
  secrets: readonly string[],
): Array<[string, string]> {
  return headers.map(([name, value]) => [name, maskSecrets(value, secrets)]);
}
