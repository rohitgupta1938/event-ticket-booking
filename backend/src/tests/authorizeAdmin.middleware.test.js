import { describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import env from '../config/env.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeAdmin } from '../middleware/authorizeAdmin.js';
import { errorHandler } from '../middleware/errorHandler.js';

function createAdminProtectedApp() {
  const app = express();
  app.use(express.json());

  app.post('/admin-only', authenticate, authorizeAdmin, (req, res) => {
    res.status(200).json({
      status: 'success',
      user: req.user,
    });
  });

  app.get('/admin-direct', authorizeAdmin, (_req, res) => {
    res.status(200).json({ status: 'success' });
  });

  app.use(errorHandler);
  return app;
}

describe('Admin Authorization Middleware (authorizeAdmin)', () => {
  const app = createAdminProtectedApp();

  describe('Admin users', () => {
    it('calls next() without error when req.user has role "admin"', () => {
      const req = {
        user: { id: '64f1a2b3c4d5e6f7a8b9c0d1', role: 'admin' },
      };
      const next = jest.fn();

      authorizeAdmin(req, {}, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith();
    });

    it('allows authenticated admin JWT to access admin route (200)', async () => {
      const adminToken = jwt.sign(
        { sub: '64f1a2b3c4d5e6f7a8b9c0d1', role: 'admin' },
        env.jwtSecret,
        { expiresIn: '1h' }
      );

      const response = await request(app)
        .post('/admin-only')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('success');
      expect(response.body.user.role).toBe('admin');
    });
  });

  describe('Normal users', () => {
    it('forwards 403 error when req.user has role "user"', () => {
      const req = {
        user: { id: '64f1a2b3c4d5e6f7a8b9c0d2', role: 'user' },
      };
      const next = jest.fn();

      authorizeAdmin(req, {}, next);

      expect(next).toHaveBeenCalledTimes(1);
      const [error] = next.mock.calls[0];
      expect(error).toBeInstanceOf(Error);
      expect(error.statusCode).toBe(403);
    });

    it('returns 403 for authenticated normal user JWT', async () => {
      const userToken = jwt.sign(
        { sub: '64f1a2b3c4d5e6f7a8b9c0d2', role: 'user' },
        env.jwtSecret,
        { expiresIn: '1h' }
      );

      const response = await request(app)
        .post('/admin-only')
        .set('Authorization', `Bearer ${userToken}`)
        .send({});

      expect(response.status).toBe(403);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/admin/i);
    });

    it('ignores role spoofed in body, query, or headers by frontend and returns 403', async () => {
      const userToken = jwt.sign(
        { sub: '64f1a2b3c4d5e6f7a8b9c0d2', role: 'user' },
        env.jwtSecret,
        { expiresIn: '1h' }
      );

      const response = await request(app)
        .post('/admin-only?role=admin')
        .set('Authorization', `Bearer ${userToken}`)
        .set('X-User-Role', 'admin')
        .send({ role: 'admin' });

      expect(response.status).toBe(403);
      expect(response.body.status).toBe('error');
    });
  });

  describe('Unauthenticated requests', () => {
    it('forwards 401 error when req.user is missing', () => {
      const req = {};
      const next = jest.fn();

      authorizeAdmin(req, {}, next);

      expect(next).toHaveBeenCalledTimes(1);
      const [error] = next.mock.calls[0];
      expect(error).toBeInstanceOf(Error);
      expect(error.statusCode).toBe(401);
    });

    it('returns 401 when authorizeAdmin runs without prior authentication', async () => {
      const response = await request(app)
        .get('/admin-direct?role=admin')
        .set('X-User-Role', 'admin');

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 401 when Authorization header is missing on admin route', async () => {
      const response = await request(app)
        .post('/admin-only')
        .send({ role: 'admin' });

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });
  });
});
