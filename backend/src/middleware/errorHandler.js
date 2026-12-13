import env from '../config/env.js';

function resolveErrorResponse(err) {
  if (err.name === 'ValidationError') {
    const firstMessage = Object.values(err.errors || {})[0]?.message;
    return {
      statusCode: 400,
      message: firstMessage || err.message || 'Validation failed',
    };
  }

  if (err.code === 11000) {
    return {
      statusCode: 409,
      message: 'Resource already exists',
    };
  }

  return {
    statusCode: err.statusCode || err.status || 500,
    message: err.message || 'Internal Server Error',
  };
}

export function errorHandler(err, _req, res, _next) {
  const { statusCode, message } = resolveErrorResponse(err);

  res.status(statusCode).json({
    status: 'error',
    message,
    ...(env.nodeEnv === 'development' && { stack: err.stack }),
  });
}
