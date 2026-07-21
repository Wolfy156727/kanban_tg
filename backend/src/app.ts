import express from 'express';
import cors from 'cors';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import logger from './utils/logger';
import apiRoutes from './api/routes';
import path from 'path';
import { verifyUploadSignature } from './utils/uploadSign';

const app = express();

// Security & Performance Middleware
app.set('trust proxy', 1); // Trust first proxy (Nginx)
// Never compress the SSE stream — buffering would hold events back forever.
app.use(compression({
  filter: (req, res) => (req.path === '/api/v1/events' ? false : compression.filter(req, res)),
}));
app.use(pinoHttp({
  logger,
  // The SSE endpoint carries the JWT in ?token= — keep it out of access logs.
  redact: { paths: ['req.query.token', 'req.headers.authorization'], censor: '[redacted]' },
}));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // Limit each IP to 1000 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  validate: { trustProxy: false },
  message: { error: 'Too many requests, please try again later.' }
});

// Stricter limit for auth
const authLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20, // 20 requests per minute
  validate: { trustProxy: false },
  message: { error: 'Too many login attempts, please try again later.' }
});

app.use('/api/v1/auth/login', authLimiter);
app.use('/api', limiter);

// The frontend is served by this same server (same origin). Cross-origin
// requests are only expected from the MINI_APP_URL host, if it differs.
const allowedOrigins = new Set<string>();
if (process.env.MINI_APP_URL) {
  try { allowedOrigins.add(new URL(process.env.MINI_APP_URL).origin); } catch {}
}
app.use(cors({
  origin: (origin, cb) => {
    // Same-origin / non-browser requests carry no Origin header.
    if (!origin || allowedOrigins.size === 0 || allowedOrigins.has(origin)) return cb(null, true);
    return cb(null, false);
  },
}));
app.use(express.json());

// API Routes
app.use('/api/v1', apiRoutes);

// Serve uploaded files — only via short-lived signed URLs issued by the API
// (attachments render via <img src>/<a href>, so Bearer auth is not possible).
const uploadsPath = path.join(__dirname, '../uploads');
app.get('/uploads/:filename', (req, res) => {
  const filename = path.basename(String(req.params.filename)); // no traversal
  const { exp, sig } = req.query as { exp?: string; sig?: string };
  if (!verifyUploadSignature(filename, exp, sig)) {
    return res.status(403).json({ error: 'Invalid or expired file link' });
  }
  res.sendFile(path.join(uploadsPath, filename), (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'File not found' });
  });
});

// Serve Mini App Static Files. Vite emits content-hashed filenames under
// /assets — they are immutable, so let flaky mobile networks keep them for a
// year instead of revalidating ~800KB of JS on every open. index.html is
// deliberately not long-cached (it points at the current hashes).
const frontendPath = path.join(__dirname, '../../frontend/dist');
app.use(express.static(frontendPath, {
  setHeaders: (res, filePath) => {
    if (/[\\/]assets[\\/]/.test(filePath) || /\.(woff2?|png|svg|ico)$/.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  },
}));

// Handle SPA routing
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(frontendPath, 'index.html'));
});

export default app;
