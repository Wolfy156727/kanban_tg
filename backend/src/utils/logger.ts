import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: (process.env.NODE_ENV === 'development' || process.env.DEBUG === 'true')
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
});

export default logger;
