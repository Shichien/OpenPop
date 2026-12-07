import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, type NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { beginOAuth, finishOAuth, authCookieNames, isProvider, providerEnabled, PROVIDERS } from '@/lib/auth';
import { upsertOAuthUser } from '@/lib/database';

vi.mock('@/lib/config', () => ({ publicUrl: 'http://127.0.0.1:8011', sessionCookieSecure: () => false, sessionSecret: () => new TextEncoder().encode('local-auth-test-signing-secret') }));
vi.mock('@/lib/database', () => ({
  getUser: vi.fn(),
  upsertOAuthUser: vi.fn(async identity => ({ id: 'local-user', handle: 'player', display_name: identity.displayName, avatar_url: identity.avatarUrl })),
}));

const profiles = {
  github: { id: 123, login: 'knight', name: 'Knight', avatar_url: 'https://avatars.githubusercontent.com/u/123' },
  discord: { id: '175928847299117063', username: 'knight', global_name: 'Knight', avatar: null },
  x: { data: { id: '123', username: 'knight', name: 'Knight', profile_image_url: 'https://pbs.twimg.com/profile_images/example_normal.jpg' } },
};

beforeEach(() => {
  for (const provider of ['GITHUB', 'DISCORD', 'X']) {
    vi.stubEnv(provider + '_CLIENT_ID', provider.toLowerCase() + '-client');
    vi.stubEnv(provider + '_CLIENT_SECRET', provider.toLowerCase() + '-secret');
  }
  vi.clearAllMocks();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function callback(provider: string, cookie: string, state: string) {
  return new NextRequest('http://127.0.0.1:8011/auth/' + provider + '/callback?code=local-code' + (provider === 'github' ? '&iss=https%3A%2F%2Fgithub.com%2Flogin%2Foauth' : '') + '&state=' + state, { headers: { cookie: 'pop_oauth_' + provider + '=' + cookie } });
}

describe('provider sign-in', () => {
  it('offers exactly the three configured providers', () => {
    expect(PROVIDERS).toEqual(['github', 'discord', 'x']);
    expect(isProvider('twitter')).toBe(false);
    expect(isProvider('x')).toBe(true);
  });
  it('keeps providers disabled until both credentials are present', () => {
    vi.stubEnv('X_CLIENT_ID', '');
    expect(providerEnabled('x')).toBe(false);
    vi.stubEnv('X_CLIENT_ID', 'x-client');
    vi.stubEnv('X_CLIENT_SECRET', '');
    expect(providerEnabled('x')).toBe(false);
  });
  for (const provider of PROVIDERS) {
    it(provider + ' completes PKCE, resolves the identity and signs the session', async () => {
      const flow = await beginOAuth(new NextRequest('http://127.0.0.1:8011/auth/' + provider), provider);
      const params = flow.authorizationUrl.searchParams;
      expect(params.get('redirect_uri')).toBe('http://127.0.0.1:8011/auth/' + provider + '/callback');
      expect(params.get('code_challenge_method')).toBe('S256');
      expect(params.get('code_challenge')).toBeTruthy();
      if (provider === 'x') {
        expect(flow.authorizationUrl.origin).toBe('https://x.com');
        expect(params.get('scope')).toBe('tweet.read users.read');
      }
      const network = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/oauth2/token') || url.includes('/access_token')) {
          const body = new URLSearchParams(String(init?.body));
          expect(body.get('grant_type')).toBe('authorization_code');
          expect(body.get('code_verifier')).toBeTruthy();
          if (provider === 'x') {
            const basic = new Headers(init?.headers).get('authorization')!;
            expect(basic.startsWith('Basic ')).toBe(true);
            const [id, secret] = Buffer.from(basic.slice(6), 'base64').toString().split(':');
            expect([id, secret]).toEqual(['x-client', 'x-secret']);
            expect(body.get('client_secret')).toBeNull();
          } else {
            expect(body.get('client_secret')).toBe(provider + '-secret');
          }
          return Response.json({ access_token: 'local-access-token', token_type: 'Bearer' });
        }
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer local-access-token');
        return Response.json(profiles[provider]);
      });
      vi.stubGlobal('fetch', network);
      const result = await finishOAuth(callback(provider, flow.cookie, params.get('state')!), provider);
      expect(network).toHaveBeenCalledTimes(2);
      expect(upsertOAuthUser).toHaveBeenCalledWith(expect.objectContaining({ provider, providerUserId: expect.any(String), displayName: 'Knight' }));
      expect((await jwtVerify(result.session, new TextEncoder().encode('local-auth-test-signing-secret'))).payload.userId).toBe('local-user');
      expect(result.user.display_name).toBe('Knight');
    });
  }
  it('rejects a mismatched callback state before exchanging tokens', async () => {
    const flow = await beginOAuth(new NextRequest('http://127.0.0.1:8011/auth/x'), 'x');
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    await expect(finishOAuth(callback('x', flow.cookie, 'wrong-state'), 'x')).rejects.toThrow();
    expect(network).not.toHaveBeenCalled();
  });
  it('rejects a callback from a different provider', async () => {
    const flow = await beginOAuth(new NextRequest('http://127.0.0.1:8011/auth/github'), 'github');
    await expect(finishOAuth(callback('x', flow.cookie, flow.authorizationUrl.searchParams.get('state')!), 'x')).rejects.toThrow('expired');
  });
  it('rejects missing X account IDs instead of creating an empty identity', async () => {
    const flow = await beginOAuth(new NextRequest('http://127.0.0.1:8011/auth/x'), 'x');
    vi.stubGlobal('fetch', vi.fn(async (input) => String(input).includes('/token')
      ? Response.json({ access_token: 'local-access-token', token_type: 'Bearer' })
      : Response.json({ data: { username: 'knight' } })));
    await expect(finishOAuth(callback('x', flow.cookie, flow.authorizationUrl.searchParams.get('state')!), 'x')).rejects.toThrow('account ID');
    expect(upsertOAuthUser).not.toHaveBeenCalled();
  });
  it('keeps simultaneous sign-in flows for different providers separate', async () => {
    const flows = await Promise.all(PROVIDERS.map(async provider => ({
      provider,
      flow: await beginOAuth(new NextRequest('http://127.0.0.1:8011/auth/' + provider), provider),
    })));
    const jar = flows.map(({provider, flow}) => authCookieNames.oauth(provider) + '=' + flow.cookie).join('; ');
    expect(new Set(PROVIDERS.map(authCookieNames.oauth)).size).toBe(PROVIDERS.length);
    for (const {provider, flow} of flows) {
      const network = vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        return url.includes('/oauth2/token') || url.includes('/access_token')
          ? Response.json({ access_token: 'local-access-token', token_type: 'Bearer' })
          : Response.json(profiles[provider]);
      });
      vi.stubGlobal('fetch', network);
      const original = callback(provider, flow.cookie, flow.authorizationUrl.searchParams.get('state')!);
      const request = new NextRequest(original.url, { headers: { cookie: jar } });
      const result = await finishOAuth(request, provider);
      expect(result.user.display_name).toBe('Knight');
      expect(network).toHaveBeenCalledTimes(2);
    }
  });

  it('the callback removes only its own pending sign-in cookie', async () => {
    const { GET: begin } = await import('@/app/auth/[provider]/route');
    const { GET: complete } = await import('@/app/auth/[provider]/callback/route');
    const flows = await Promise.all(PROVIDERS.map(async provider => ({
      provider,
      response: await begin(new NextRequest('http://127.0.0.1:8011/auth/' + provider), { params: Promise.resolve({provider}) }) as NextResponse,
    })));
    const jar = flows.map(({provider,response}) => authCookieNames.oauth(provider) + '=' + response.cookies.get(authCookieNames.oauth(provider))!.value).join('; ');
    const flow = flows.find(f => f.provider === 'github')!;
    const state = new URL(flow.response.headers.get('location')!).searchParams.get('state')!;
    vi.stubGlobal('fetch', vi.fn(async (input) => String(input).includes('/access_token')
      ? Response.json({access_token:'local-access-token',token_type:'Bearer'})
      : Response.json(profiles.github)));
    const request = new NextRequest(callback('github','unused',state).url, {headers:{cookie:jar}});
    const response = await complete(request, {params:Promise.resolve({provider:'github'})}) as NextResponse;
    expect(response.status).toBe(303);
    expect(response.cookies.get(authCookieNames.oauth('github'))?.value).toBe('');
    expect(response.cookies.get(authCookieNames.oauth('discord'))).toBeUndefined();
    expect(response.cookies.get(authCookieNames.oauth('x'))).toBeUndefined();
    expect(response.cookies.get(authCookieNames.session)?.value).toBeTruthy();
  });

  it('sign-out clears all pending provider flows', async () => {
    const { POST } = await import('@/app/auth/logout/route');
    const response = POST();
    for (const provider of PROVIDERS) expect(response.cookies.get(authCookieNames.oauth(provider))?.value).toBe('');
    expect(response.cookies.get(authCookieNames.session)?.value).toBe('');
  });
});
