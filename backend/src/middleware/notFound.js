import { createHttpError } from '../utils/httpError.js';

export function notFound(req, _res, next) {
  next(createHttpError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}
