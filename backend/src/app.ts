import express from 'express';
import cors from 'cors';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import logger from './utils/logger';
import apiRoutes from './api/routes';
import path from 'path';

const app = express();

// Security & Performance Middleware
app.set('trust proxy', 1); // Trust first proxy (Nginx)
app.use(compression());
app.use(pinoHttp({ logger }));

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

app.use(cors());
app.use(express.json());

// API Routes
app.use('/api/v1', apiRoutes);

// Serve uploaded files
const uploadsPath = path.join(__dirname, '../uploads');
app.use('/uploads', express.static(uploadsPath));

// Serve Mini App Static Files
const frontendPath = path.join(__dirname, '../../frontend/dist');
app.use(express.static(frontendPath));

// Handle SPA routing
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(frontendPath, 'index.html'));
});

export default app;
