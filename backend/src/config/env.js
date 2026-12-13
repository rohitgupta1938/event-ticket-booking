import 'dotenv/config';

const nodeEnv = process.env.NODE_ENV || 'development';

const env = Object.freeze({
  port: Number(process.env.PORT) || 5000,
  nodeEnv,
  mongoUri: process.env.MONGO_URI || '',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  jwtSecret:
    process.env.JWT_SECRET ||
    (nodeEnv === 'production' ? '' : 'dev_jwt_secret_change_in_production'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
});

export default env;
