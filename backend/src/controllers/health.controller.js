import env from '../config/env.js';

export function getHealth(_req, res) {
  res.status(200).json({
    status: 'ok',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
  });
}
