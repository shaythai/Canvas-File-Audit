import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { audit, Canvas } from './canvas.mjs';
import { HttpError, launchRoutes, settings } from './lti.mjs';

const config = settings(process.env);
const lti = launchRoutes(config);
const staticFiles = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/sample.js': ['sample.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/SETUP.md': ['SETUP.md', 'text/markdown; charset=utf-8'],
};
const root = new URL('../dist/', import.meta.url);

async function form(request) {
  if (!String(request.headers['content-type']).startsWith('application/x-www-form-urlencoded')) {
    throw new HttpError(415, 'Canvas must submit a form-encoded launch.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64_000) throw new HttpError(413, 'The Canvas launch exceeded the size limit.');
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString());
}

const encode = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function serve(response, code, type, contents) {
  response.writeHead(code, { 'Content-Type': type });
  response.end(contents);
}

const json = (response, code, data) => serve(response, code, 'application/json; charset=utf-8', JSON.stringify(data));

function redirect(response, decision) {
  response.writeHead(303, { Location: decision.location, 'Set-Cookie': decision.cookies });
  response.end();
}

async function asset(response, [filename, type], mode) {
  let contents = await readFile(new URL(filename, root));
  if (mode) contents = contents.toString().replace('<body>', '<body data-mode="' + mode + '">');
  serve(response, 200, type, contents);
}

let scanCount = 0;
const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  const url = new URL(request.url, 'http://service.invalid');
  const { pathname } = url;
  const method = request.method;

  try {
    if (method === 'GET' && pathname === '/lti/config.json') return json(response, 200, lti.registration());
    if (method === 'GET' && pathname === '/lti/jwks') return json(response, 200, lti.jwk);
    if (pathname === '/lti/login' && (method === 'GET' || method === 'POST')) {
      return redirect(response, lti.login(method === 'GET' ? url.searchParams : await form(request)));
    }
    if (method === 'POST' && pathname === '/lti/launch') return redirect(response, await lti.launch(request, await form(request)));
    if (method === 'GET' && pathname === '/oauth/callback') return redirect(response, await lti.oauth(request, url.searchParams));

    const sessionPath = pathname.match(/^\/audit\/([\w-]{43})\/(scan|end)?$/);
    if (sessionPath) {
      const [, id, action] = sessionPath;
      const session = lti.getSession(request, id);
      if (method === 'GET' && !action) return await asset(response, staticFiles['/'], 'live');
      if (method === 'POST' && request.headers.origin === config.publicOrigin) {
        if (action === 'scan') {
          if (session.busy || scanCount >= 5) throw new HttpError(409, 'A scan is already running or the service is busy.');
          session.busy = true;
          scanCount++;
          const controller = new AbortController();
          response.on('close', () => controller.abort());
          try {
            const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]);
            const canvas = new Canvas(config.origin, session.token, signal);
            const report = await audit(canvas, session.courseId);
            return json(response, 200, report);
          } catch (error) {
            throw new HttpError(502, 'The Canvas file inventory could not be read. ' + error.message);
          } finally {
            session.busy = false;
            scanCount--;
          }
        }
        if (action === 'end') return redirect(response, { location: '/', cookies: [lti.endSession(id)] });
      }
      throw new HttpError(405, 'This action is unavailable.');
    }

    if (method === 'GET' && Object.hasOwn(staticFiles, pathname)) {
      return await asset(response, staticFiles[pathname], pathname === '/' ? 'installation' : null);
    }
    throw new HttpError(404, 'This page could not be found.');
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const message = status === 500 ? 'The service encountered an unexpected error.' : error.message;
    if (pathname.endsWith('/scan')) return json(response, status, { error: message });
    return serve(response, status, 'text/html; charset=utf-8', '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Canvas File Audit</title><link rel="stylesheet" href="/style.css"><main class="error-page"><h1>Canvas File Audit</h1><p>' + encode(message) + '</p><a href="/">Go to File Audit</a></main></html>');
  }
});

server.listen(Number(process.env.PORT || '3000'), process.env.HOST || '0.0.0.0', () => {
  console.log('Canvas File Audit listening on port ' + server.address().port + (config.ready ? ' with Canvas enabled.' : ' in demo mode.'));
});
