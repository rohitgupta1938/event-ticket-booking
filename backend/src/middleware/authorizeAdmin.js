import { createHttpError } from '../utils/httpError.js';

export function authorizeRoles(...allowedRoles) {
  return function roleGuard(req, _res, next) {
    if (!req.user || !req.user.id) {
      return next(createHttpError('Authentication required', 401));
    }

    if (!allowedRoles.includes(req.user.role)) {
      const message =
        allowedRoles.length === 1 && allowedRoles[0] === 'admin'
          ? 'Admin access required'
          : 'Forbidden: insufficient permissions';
      return next(createHttpError(message, 403));
    }

    return next();
  };
}

export const authorizeAdmin = authorizeRoles('admin');

export default authorizeAdmin;
