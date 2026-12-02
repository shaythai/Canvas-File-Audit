import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { launchRoutes, settings } from '../src/lti.mjs';

const appOrigin = 'https://audit.example.edu';
const canvasOrigin = 'https://test.instructure.com';
const issuer = 'https://canvas.instructure.com';
const claim = 'https://purl.imsglobal.org/spec/lti/claim/';
const role = 'http://purl.imsglobal.org/vocab/lis/v2/membership#';
const unauthenticated = { headers: {} };
const target = appOrigin + '/lti/launch';
const client = '123';
const deployment = '42:deployment';

function withCookie(header) {
  return { headers: { cookie: header.split(';')[0] } };
}

test('validates signed instructor launch, one-time state, OAuth identity and isolated session', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const original = globalThis.fetch;
  let tokenUser = '200';
  let tokenRequests = 0;
  const cfg = settings({
    APP_ORIGIN: appOrigin, CANVAS_ORIGIN: canvasOrigin, LTI_CLIENT_ID: client,
    LTI_DEPLOYMENT_IDS: deployment, CANVAS_API_CLIENT_ID: 'api', CANVAS_API_CLIENT_SECRET: 'fixture',
  });
  const routes = launchRoutes(cfg);
  globalThis.fetch = async (url, options) => {
    if (String(url) === cfg.keys) return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'key' }] });
    assert.equal(String(url), canvasOrigin + '/login/oauth2/token');
    assert.equal(options.body.get('code'), 'granted');
    tokenRequests++;
    return Response.json({ access_token: 'fixture-token', user: { id: tokenUser } });
  };
  function launchParameters(overrides = {}) {
    const login = routes.login(new URLSearchParams({ iss: issuer, target_link_uri: target, client_id: client, login_hint: 'present' }));
    const redirect = new URL(login.location);
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: issuer, aud: client, sub: 'canvas-user', iat: now, exp: now + 180,
      nonce: redirect.searchParams.get('nonce'),
      [claim + 'deployment_id']: deployment,
      [claim + 'target_link_uri']: target,
      [claim + 'message_type']: 'LtiResourceLinkRequest',
      [claim + 'version']: '1.3.0',
      [claim + 'roles']: [role + 'Instructor'],
      [claim + 'context']: { id: 'opaque-course-id' },
      [claim + 'custom']: { canvas_course_id: '7', canvas_user_id: '200' },
      ...overrides,
    };
    const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const payload = encode({ alg: 'RS256', kid: 'key' }) + '.' + encode(claims);
    return {
      request: withCookie(login.cookies[0]),
      params: new URLSearchParams({ state: redirect.searchParams.get('state'), id_token: payload + '.' + sign('RSA-SHA256', Buffer.from(payload), privateKey).toString('base64url') }),
    };
  }
  async function exchange(launched) {
    const redirect = await routes.launch(launched.request, launched.params);
    const state = new URL(redirect.location).searchParams.get('state');
    return routes.oauth(withCookie(redirect.cookies[1]), new URLSearchParams({ state, code: 'granted' }));
  }
  try {
    const registration = routes.registration();
    assert.equal(registration.target_link_uri, target);
    assert.equal(registration.extensions[0].settings.placements[0].windowTarget, '_blank');
    const fixture = launchParameters();
    await assert.rejects(routes.launch(unauthenticated, fixture.params), { status: 401 });
    const done = await exchange(fixture);
    await assert.rejects(routes.launch(fixture.request, fixture.params), { status: 401 });
    const id = done.location.split('/')[2];
    assert.throws(() => routes.getSession(unauthenticated, id), { status: 401 });
    assert.equal(routes.getSession(withCookie(done.cookies[1]), id).courseId, '7');
    await assert.rejects(exchange(launchParameters({ [claim + 'roles']: [role + 'Learner'] })), { status: 403 });
    await assert.rejects(exchange(launchParameters({ [claim + 'deployment_id']: 'unknown' })), { status: 401 });
    tokenUser = '201';
    await assert.rejects(exchange(launchParameters()), { status: 403 });
    assert.equal(tokenRequests, 2);
    routes.endSession(id);
    assert.throws(() => routes.getSession(withCookie(done.cookies[1]), id), { status: 401 });
  } finally {
    globalThis.fetch = original;
  }
});
