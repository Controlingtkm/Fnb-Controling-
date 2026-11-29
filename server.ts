import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { openDatabase } from './server/db';
import { buildApiRouter } from './server/routes';

async function startServer() {
  const app = express();
  const db = openDatabase();
  const PORT = Number(process.env.PORT ?? 3000);

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timezone: 'Asia/Jakarta' });
  });

  app.use('/api', buildApiRouter(db));

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`F&B Inventory Control Server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
