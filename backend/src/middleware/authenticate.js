import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import { createHttpError } from '../utils/httpError.js';

function extractBearerToken(authorizationHeader) {
  if (
    typeof authorizationHeader !== 'string' ||
    !authorizationHeader.startsWith('Bearer ')
  ) {
    return null;
  }

  const token = authorizationHeader.slice(7).trim();
  return token || null;
}

export function authenticate(req, _res, next) {
  const token = extractBearerToken(req.headers?.authorization);
  if (!token) {
    return next(createHttpError('Authentication token is required', 401));
  }

  if (!env.jwtSecret) {
    return next(createHttpError('JWT_SECRET is not configured', 500));
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    const userId =
      decoded && typeof decoded === 'object' ? decoded.sub || decoded.id : null;

    if (!userId) {
      return next(createHttpError('Invalid authentication token', 401));
    }

    req.user = {
      id: userId,
      role: decoded.role,
      ...(decoded.email && { email: decoded.email }),
    };

    return next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return next(createHttpError('Token has expired', 401));
    }

    return next(createHttpError('Invalid authentication token', 401));
  }
}

export default authenticate;
