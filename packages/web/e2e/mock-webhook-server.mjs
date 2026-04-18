import http from 'node:http';

const port = Number(process.env.PORT ?? 3010);
const deliveriesByCaptureId = new Map();

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json',
  });
  response.end(JSON.stringify(body));
}

async function readRequestBody(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString('utf8');
}

function getCaptureId(pathname, prefix) {
  if (!pathname.startsWith(prefix)) {
    return null;
  }

  return pathname.slice(prefix.length).split('/')[0] || null;
}

const server = http.createServer(async (request, response) => {
  const requestUrl = new URL(request.url ?? '/', `http://127.0.0.1:${port}`);

  if (request.method === 'GET' && requestUrl.pathname === '/health') {
    sendJson(response, 200, { status: 'ok' });
    return;
  }

  if (request.method === 'POST') {
    const captureId = getCaptureId(requestUrl.pathname, '/capture/');

    if (captureId) {
      const rawBody = await readRequestBody(request);
      let body = null;

      if (rawBody) {
        try {
          body = JSON.parse(rawBody);
        } catch {
          body = rawBody;
        }
      }

      const existing = deliveriesByCaptureId.get(captureId) ?? [];
      existing.push({
        body,
        headers: request.headers,
        method: request.method,
        path: requestUrl.pathname,
        rawBody,
        receivedAt: new Date().toISOString(),
      });
      deliveriesByCaptureId.set(captureId, existing);

      sendJson(response, 200, {
        captureId,
        received: true,
      });
      return;
    }
  }

  if (request.method === 'GET') {
    const captureId = getCaptureId(requestUrl.pathname, '/captures/');

    if (captureId) {
      sendJson(response, 200, {
        captureId,
        deliveries: deliveriesByCaptureId.get(captureId) ?? [],
      });
      return;
    }
  }

  if (request.method === 'DELETE') {
    const captureId = getCaptureId(requestUrl.pathname, '/captures/');

    if (captureId) {
      deliveriesByCaptureId.delete(captureId);
      sendJson(response, 200, { captureId, cleared: true });
      return;
    }
  }

  sendJson(response, 404, {
    error: 'Not found',
  });
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`[mock-webhook-server] listening on http://127.0.0.1:${port}\n`);
});

function shutdown() {
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);