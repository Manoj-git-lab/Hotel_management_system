import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { getDb } from './server/db';
import { registerRoutes } from './server/routes';

export function createExpressApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const isProduction = process.env.NODE_ENV === 'production';

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    const scriptSrc = isProduction ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'";
    const connectSrc = isProduction ? "connect-src 'self'" : "connect-src 'self' ws: wss:";
    const csp = [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: https: http:",
      connectSrc,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);

    const forwardedProto = req.headers['x-forwarded-proto'];
    if (isProduction && (req.secure || forwardedProto === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(express.json({ limit: '6mb' }));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    next(err);
  });

  // Ensure database & seed data initialize on boot
  getDb();

  // Register API routes before Vite SPA fallback
  registerRoutes(app);

  // Return structured JSON 404 for unknown /api routes rather than falling through to SPA HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Serve generated/local static assets safely in both dev & production
  const srcAssetsPath = path.resolve(process.cwd(), 'src', 'assets');
  if (fs.existsSync(srcAssetsPath)) {
    app.use('/src/assets', express.static(srcAssetsPath));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'An unexpected server error occurred.' });
    }
  });

  return app;
}

async function startServer() {
  const app = createExpressApp();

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

if (process.env.STAYEASE_SKIP_LISTEN !== '1') {
  startServer().catch((err) => {
    console.error('Failed to start StayEase server:', err);
    process.exit(1);
  });
}
