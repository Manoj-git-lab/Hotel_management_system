import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { getDb } from './server/db';
import { registerRoutes } from './server/routes';

async function startServer() {
  const app = express();
  app.use(express.json());

  // Ensure database & seed data initialize on boot
  getDb();

  // Register API routes
  registerRoutes(app);

  // Serve generated/local static assets safely in both dev & production
  const srcAssetsPath = path.resolve(process.cwd(), 'src', 'assets');
  if (fs.existsSync(srcAssetsPath)) {
    app.use('/src/assets', express.static(srcAssetsPath));
  }

  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`StayEase server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start StayEase server:', err);
  process.exit(1);
});
