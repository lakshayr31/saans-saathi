import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const localEnv = resolve(root, '.env');
if (existsSync(localEnv)) process.loadEnvFile(localEnv);

const { default: worker } = await import(resolve(root, 'dist/server/index.js'));
const port = Number(process.env.PORT ?? 8787);

createServer(async (incoming, outgoing) => {
  try {
    const host = incoming.headers.host;
    if ((host !== `localhost:${port}` && host !== `127.0.0.1:${port}`)
      || !incoming.url?.startsWith('/')) {
      outgoing.writeHead(400);
      outgoing.end('Invalid local request');
      return;
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of incoming) {
      bytes += chunk.length;
      if (bytes > 64_000) {
        outgoing.writeHead(413);
        outgoing.end('Request too large');
        return;
      }
      chunks.push(chunk);
    }

    const request = new Request(
      `http://${host}${incoming.url}`,
      {
        method: incoming.method,
        headers: incoming.headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      },
    );
    const response = await worker.fetch(request, process.env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error('Local preview request failed', error);
    outgoing.writeHead(500);
    outgoing.end('Preview request failed');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Preview ready at http://localhost:${port}`);
});
