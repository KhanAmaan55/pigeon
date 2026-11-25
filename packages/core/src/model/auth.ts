/**
 * Auth model (docs/data-model.md §4.1, PIGN-026). The type is `ProjectAuth` from `@pigeon/formats`
 * (which maps it to Postman's auth objects); this schema lets the editor `Request` carry it.
 */

import type { ProjectAuth } from '@pigeon/formats';

import { z } from './zod';

const source = z.record(z.string(), z.unknown()).optional();

export const AuthSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('noauth'), source }),
  z.object({ type: z.literal('basic'), username: z.string(), password: z.string(), source }),
  z.object({ type: z.literal('bearer'), token: z.string(), source }),
  z.object({
    type: z.literal('apikey'),
    key: z.string(),
    value: z.string(),
    in: z.enum(['header', 'query']),
    source,
  }),
  z.object({
    type: z.literal('digest'),
    username: z.string(),
    password: z.string(),
    realm: z.string(),
    nonce: z.string(),
    algorithm: z.string(),
    qop: z.string(),
    nonceCount: z.string(),
    clientNonce: z.string(),
    opaque: z.string(),
    source,
  }),
  z.object({
    type: z.literal('awsv4'),
    accessKey: z.string(),
    secretKey: z.string(),
    region: z.string(),
    service: z.string(),
    sessionToken: z.string(),
    addAuthDataToQuery: z.boolean(),
    source,
  }),
  z.object({
    type: z.literal('oauth2'),
    grantType: z.string(),
    authUrl: z.string(),
    accessTokenUrl: z.string(),
    clientId: z.string(),
    clientSecret: z.string(),
    scope: z.string(),
    state: z.string(),
    redirectUri: z.string(),
    username: z.string(),
    password: z.string(),
    challengeAlgorithm: z.string(),
    codeVerifier: z.string(),
    clientAuthentication: z.string(),
    addTokenTo: z.string(),
    headerPrefix: z.string(),
    accessToken: z.string(),
    tokenName: z.string(),
    source,
  }),
  z.object({
    type: z.literal('unsupported'),
    authType: z.string(),
    source: z.unknown().optional(),
  }),
]);

export type Auth = ProjectAuth;

/**
 * The auth an item really uses as its own: auth Pigeon can't send (kept in the file as
 * `unsupported`, e.g. Hawk) counts as none, so the item inherits from its folder or collection,
 * silently (PIGN-064). The file keeps the original until the user picks another type.
 */
export function usableAuth(
  auth: Auth | undefined,
): Exclude<Auth, { type: 'unsupported' }> | undefined {
  return auth?.type === 'unsupported' ? undefined : auth;
}
export type { AuthType } from '@pigeon/formats';
