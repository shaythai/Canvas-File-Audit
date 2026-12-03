import { createPublicKey, generateKeyPairSync, randomBytes, verify } from 'node:crypto';
import { scopes } from './canvas.mjs';

const lti = 'https://purl.imsglobal.org/spec/lti/claim/';
const membership = 'http://purl.imsglobal.org/vocab/lis/v2/membership#';
const systemRole = 'http://purl.imsglobal.org/vocab/lis/v2/system/person#';
const institutionalRole = 'http://purl.imsglobal.org/vocab/lis/v2/institution/person#';
const allowedRoles = new Set([
  membership + 'Instructor', membership + 'Instructor#TeachingAssistant',
  membership + 'Administrator', systemRole + 'Administrator', systemRole + 'SysAdmin', institutionalRole + 'Administrator',
]);
const integer = value => /^\d+$/.test(String(value ?? ''));
export const random = () => randomBytes(32).toString('base64url');
const validToken = value => /^[A-Za-z0-9_-]{43}$/.test(value || '');
const clock = () => Date.now();

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function httpsUrl(value, name, requireOrigin = false) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
      (requireOrigin && url.href !== url.origin + '/')) {
    throw new Error(name + ' must be a trusted HTTPS ' + (requireOrigin ? 'origin.' : 'URL.'));
  }
  return url;
}

export function settings(env) {
  const canvas = env.CANVAS_ORIGIN ? httpsUrl(env.CANVAS_ORIGIN, 'CANVAS_ORIGIN', true) : null;
  const tenantEnvironment = canvas?.hostname.match(/\.(beta|test)\.instructure\.com$/)?.[1];
  const issuer = env.LTI_ISSUER || (tenantEnvironment ? 'https://canvas.' + tenantEnvironment + '.instructure.com' : 'https://canvas.instructure.com');
  const hostedEnvironment = issuer.match(/^https:\/\/canvas\.(beta|test)\.instructure\.com$/)?.[1];
  const sso = 'https://sso.' + (hostedEnvironment ? hostedEnvironment + '.' : '') + 'canvaslms.com';
  const config = {
    publicOrigin: env.APP_ORIGIN ? httpsUrl(env.APP_ORIGIN, 'APP_ORIGIN', true).origin : null,
    origin: canvas?.origin ?? null,
    issuer,
    authorize: httpsUrl(env.LTI_AUTHORIZE_URL || sso + '/api/lti/authorize_redirect', 'LTI_AUTHORIZE_URL').href,
    keys: httpsUrl(env.LTI_JWKS_URL || sso + '/api/lti/security/jwks', 'LTI_JWKS_URL').href,
    client: env.LTI_CLIENT_ID,
    deployments: new Set((env.LTI_DEPLOYMENT_IDS || '').split(',').map(s => s.trim()).filter(Boolean)),
    oauthClient: env.CANVAS_API_CLIENT_ID,
    oauthSecret: env.CANVAS_API_CLIENT_SECRET,
    register: env.LTI_TOOL_JWKS ? JSON.parse(env.LTI_TOOL_JWKS) : null,
  };
  config.ready = Boolean(config.publicOrigin && config.origin && config.client && config.deployments.size && config.oauthClient && config.oauthSecret);
  return config;
}

function cookies(request) {
  return new Map(String(request.headers.cookie || '').split(';').map(pair => {
    const i = pair.indexOf('=');
    return [pair.slice(0, i).trim(), pair.slice(i + 1)];
  }));
}

function cookie(name, value, path, age, sameSite = 'Lax') {
  return name + '=' + value + '; Path=' + path + '; Max-Age=' + age + '; HttpOnly; Secure; SameSite=' + sameSite;
}

export function launchRoutes(config) {
  const loginState = new Map();
  const oauthState = new Map();
  const sessions = new Map();
  const jwk = config.register || { keys: [{ ...generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'jwk' }), use: 'sig', alg: 'RS256', kid: random() }] };
  let keyCache = { validUntil: 0, keys: [] };

  function put(map, id, data, age) {
    for (const [key, value] of map) if (value.expires <= clock()) map.delete(key);
    if (map.size >= 1000) throw new HttpError(503, 'The audit service is busy. Please try again shortly.');
    map.set(id, { ...data, expires: clock() + age * 1000 });
  }

  function requireReady() {
    if (!config.ready) throw new HttpError(503, 'This installation is waiting for its Canvas registration and API credentials.');
  }

  function transaction(map, state, browser) {
    if (!validToken(state)) throw new HttpError(401, 'The authorization transaction is invalid. Reopen File Audit in Canvas.');
    const item = map.get(state);
    if (!item || item.expires <= clock() || !browser || item.browser !== browser) {
      throw new HttpError(401, 'The authorization transaction expired or browser cookies were blocked. Reopen File Audit in Canvas.');
    }
    map.delete(state);
    return item;
  }

  async function keys(refresh = false) {
    if (!refresh && keyCache.validUntil > clock()) return keyCache.keys;
    const response = await fetch(config.keys, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new HttpError(502, 'Canvas signing keys are temporarily unavailable.');
    const data = await response.json();
    if (!Array.isArray(data.keys)) throw new HttpError(502, 'Canvas returned invalid signing keys.');
    keyCache = { keys: data.keys, validUntil: clock() + 300_000 };
    return keyCache.keys;
  }

  async function verifyLaunch(token, nonce) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3 || parts.some(part => !/^[a-z0-9_-]+$/i.test(part))) throw new HttpError(401, 'Canvas sent an invalid launch token.');
    let header, claims;
    try {
      [header, claims] = parts.slice(0, 2).map(part => JSON.parse(Buffer.from(part, 'base64url').toString()));
    } catch { throw new HttpError(401, 'Canvas sent an invalid launch token.'); }
    if (header?.alg !== 'RS256' || typeof header.kid !== 'string' || !claims || typeof claims !== 'object' || header.crit) {
      throw new HttpError(401, 'Canvas sent an unsupported launch token.');
    }
    const match = key => key.kty === 'RSA' && key.kid === header.kid && (!key.use || key.use === 'sig') && (!key.alg || key.alg === 'RS256');
    const key = (await keys()).find(match) || (await keys(true)).find(match);
    const signature = Buffer.from(parts[2], 'base64url');
    if (!key || !verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), createPublicKey({ key, format: 'jwk' }), signature)) {
      throw new HttpError(401, 'The Canvas launch signature could not be verified.');
    }
    const now = Math.floor(clock() / 1000);
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== config.issuer || !audience.includes(config.client) ||
        ((audience.length > 1 || claims.azp != null) && claims.azp !== config.client) ||
        !Number.isFinite(claims.exp) || claims.exp <= now - 30 ||
        !Number.isFinite(claims.iat) || claims.iat > now + 60 || claims.iat < now - 600 ||
        (claims.nbf != null && (!Number.isFinite(claims.nbf) || claims.nbf > now + 30)) ||
        typeof claims.sub !== 'string' || !claims.sub || claims.nonce !== nonce ||
        !config.deployments.has(claims[lti + 'deployment_id']) ||
        claims[lti + 'target_link_uri'] !== config.publicOrigin + '/lti/launch' ||
        claims[lti + 'message_type'] !== 'LtiResourceLinkRequest' || claims[lti + 'version'] !== '1.3.0') {
      throw new HttpError(401, 'The Canvas launch did not match this installation.');
    }
    const roles = claims[lti + 'roles'];
    if (!Array.isArray(roles) || !roles.some(role => allowedRoles.has(role))) {
      throw new HttpError(403, 'File Audit is available to instructors and Canvas administrators.');
    }
    const custom = claims[lti + 'custom'];
    if (!integer(custom?.canvas_course_id) || !integer(custom?.canvas_user_id) || !claims[lti + 'context']?.id) {
      throw new HttpError(422, 'Open File Audit from a Canvas course with the configured course and user substitutions.');
    }
    return { courseId: String(custom.canvas_course_id), userId: String(custom.canvas_user_id) };
  }

  return {
    registration() {
      if (!config.publicOrigin) throw new HttpError(503, 'Set APP_ORIGIN before downloading the Canvas configuration.');
      const origin = config.publicOrigin;
      const target = origin + '/lti/launch';
      return {
        title: 'File Audit',
        description: 'Review course files with no detected content references.',
        oidc_initiation_url: origin + '/lti/login',
        target_link_uri: target,
        redirect_uris: [target],
        public_jwk_url: origin + '/lti/jwks',
        scopes: [],
        custom_fields: { canvas_course_id: '$Canvas.course.id', canvas_user_id: '$Canvas.user.id' },
        extensions: [{
          platform: 'canvas.instructure.com',
          domain: new URL(origin).hostname,
          privacy_level: 'public',
          settings: {
            text: 'File Audit',
            placements: [{
              placement: 'course_navigation', message_type: 'LtiResourceLinkRequest', enabled: true,
              target_link_uri: target, text: 'File Audit', visibility: 'admins', default: 'enabled', windowTarget: '_blank',
            }],
          },
        }],
      };
    },
    jwk,
    login(params) {
      requireReady();
      const target = config.publicOrigin + '/lti/launch';
      if (params.get('iss') !== config.issuer) {
        throw new HttpError(400, 'The Canvas issuer did not match. Check LTI_ISSUER for the Canvas environment you launched from.');
      }
      if (params.has('client_id') && params.get('client_id') !== config.client) {
        throw new HttpError(400, 'The Canvas LTI client ID did not match. Check LTI_CLIENT_ID against the LTI Developer Key in this Canvas environment.');
      }
      if (params.has('target_link_uri') && params.get('target_link_uri') !== target) {
        throw new HttpError(400, 'The Canvas launch URL did not match. Check APP_ORIGIN and the target URL in the LTI key and course placement.');
      }
      if (!params.get('login_hint')) {
        throw new HttpError(400, 'Canvas did not supply a login hint. Open File Audit from your Canvas course navigation.');
      }
      const deploymentHints = [...params.getAll('deployment_id'), ...params.getAll('lti_deployment_id')];
      if (deploymentHints.some(id => !config.deployments.has(id))) {
        throw new HttpError(400, 'The Canvas deployment ID did not match. Check LTI_DEPLOYMENT_IDS against the installed app in this Canvas environment.');
      }
      const state = random(), nonce = random(), browser = random(), lifetime = 300;
      put(loginState, state, { nonce, browser }, lifetime);
      const uri = new URL(config.authorize);
      for (const [key, value] of Object.entries({
        scope: 'openid', response_type: 'id_token', response_mode: 'form_post', prompt: 'none',
        client_id: config.client, redirect_uri: target,
        login_hint: params.get('login_hint'), state, nonce,
      })) uri.searchParams.set(key, value);
      if (params.has('lti_message_hint')) uri.searchParams.set('lti_message_hint', params.get('lti_message_hint'));
      return { location: uri.href, cookies: [cookie('lti_' + state, browser, '/lti/launch', lifetime, 'None')] };
    },
    async launch(request, params) {
      requireReady();
      const state = params.get('state'), name = 'lti_' + state;
      const flow = transaction(loginState, state, cookies(request).get(name));
      const identity = await verifyLaunch(params.get('id_token'), flow.nonce);
      const oauth = random(), browser = random(), lifetime = 600;
      put(oauthState, oauth, { ...identity, browser }, lifetime);
      const uri = new URL('/login/oauth2/auth', config.origin);
      uri.search = new URLSearchParams({
        client_id: config.oauthClient,
        response_type: 'code',
        redirect_uri: config.publicOrigin + '/oauth/callback',
        scope: scopes.join(' '),
        state: oauth,
      }).toString();
      return { location: uri.href, cookies: [
        cookie(name, '', '/lti/launch', 0, 'None'),
        cookie('oauth_' + oauth, browser, '/oauth/callback', lifetime),
      ] };
    },
    async oauth(request, params) {
      requireReady();
      const state = params.get('state'), name = 'oauth_' + state;
      const flow = transaction(oauthState, state, cookies(request).get(name));
      if (params.has('error') || !params.get('code')) {
        throw new HttpError(403, 'Canvas API access was not granted. Reopen File Audit in Canvas to try again.');
      }
      const response = await fetch(new URL('/login/oauth2/token', config.origin), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
        body: new URLSearchParams({
          grant_type: 'authorization_code', client_id: config.oauthClient, client_secret: config.oauthSecret,
          redirect_uri: config.publicOrigin + '/oauth/callback', code: params.get('code'),
        }),
      });
      if (!response.ok) throw new HttpError(502, 'Canvas could not authorize the API connection. Check the developer key and its scopes.');
      const token = await response.json();
      if (String(token.user?.id) !== flow.userId || typeof token.access_token !== 'string' || !token.access_token) {
        throw new HttpError(403, 'The Canvas account authorizing API access must match the course launch.');
      }
      const id = random(), browser = random();
      const life = Math.min(55 * 60, Math.floor(Number(token.expires_in) || 3600) - 15);
      if (life < 1) throw new HttpError(502, 'Canvas issued an expired API token.');
      const path = '/audit/' + id;
      put(sessions, id, { browser, courseId: flow.courseId, token: token.access_token, busy: false }, life);
      return { location: path + '/', cookies: [cookie(name, '', '/oauth/callback', 0), cookie('audit', browser, path, life)] };
    },
    getSession(request, id) {
      const session = sessions.get(id);
      if (!session || session.expires <= clock() || session.browser !== cookies(request).get('audit')) {
        throw new HttpError(401, 'This session expired. Reopen File Audit from the Canvas course.');
      }
      return session;
    },
    endSession(id) {
      sessions.delete(id);
      return cookie('audit', '', '/audit/' + id, 0);
    },
  };
}
