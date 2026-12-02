// Starts the local API:  npm run server
import { serve } from '@hono/node-server';
import { loadTextEmbedder } from '../scripts/clip.js';
import { openDb } from '../scripts/db.js';
import { createAi } from './ai.js';
import { createApp } from './app.js';

const HOST = '127.0.0.1'; // only this computer can connect
const PORT = 3001;

const app = createApp({ db: openDb(), loadEmbedder: loadTextEmbedder, createAi });
const server = serve({ fetch: app.fetch, hostname: HOST, port: PORT }, () => {
  console.log(`Embody API running at http://${HOST}:${PORT}`);
});
server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use.` : `Could not start: ${err.code}`);
  process.exit(1);
});
