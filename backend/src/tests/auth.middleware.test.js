import { describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import env from '../config/env.js';
import { authenticate } from '../middleware/authenticate.js';
import { errorHandler } from '../middleware/errorHandler.js';

function createProtectedTestApp() {
  const app = express();

  app.get('/protected', authenticate, (req, res) => {
    res.status(200).json({
      status: 'success',
      user: req.user,
    });
  });

  app.use(errorHandler);
  return app;
}

describe('JWT Authentication Middleware (authenticate)', () => {
  const app = createProtectedTestApp();

  it('attaches decoded user info to req.user and calls next() for a valid Bearer token', async () => {
    const token = jwt.sign(
      { sub: '64f1a2b3c4d5e6f7a8b9c0d1', role: 'user' },
      env.jwtSecret,
      { expiresIn: '1h' }
    );

    const req = {
      headers: {
        authorization: `Bearer ${token}`,
      },
    };
    const res = {};
    const next = jest.fn();

    authenticate(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
    expect(req.user).toEqual({
      id: '64f1a2b3c4d5e6f7a8b9c0d1',
      role: 'user',
    });

    const response = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({
      id: '64f1a2b3c4d5e6f7a8b9c0d1',
      role: 'user',
    });
  });

  it('returns 401 when Authorization header is missing', async () => {
    const response = await request(app).get('/protected');

    expect(response.status).toBe(401);
    expect(response.body.status).toBe('error');
    expect(response.body.message).toMatch(/token/i);
  });

  it('returns 401 when Authorization scheme is not Bearer', async () => {
    const response = await request(app)
      .get('/protected')
      .set('Authorization', 'Basic dXNlcjpwYXNz');

    expect(response.status).toBe(401);
    expect(response.body.status).toBe('error');
  });

  it('returns 401 when Bearer token is empty', async () => {
    const response = await request(app)
      .get('/protected')
      .set('Authorization', 'Bearer   ');

    expect(response.status).toBe(401);
    expect(response.body.status).toBe('error');
  });

  it('returns 401 when JWT is malformed or invalid', async () => {
    const response = await request(app)
      .get('/protected')
      .set('Authorization', 'Bearer not.a.valid.jwt');

    expect(response.status).toBe(401);
    expect(response.body.status).toBe('error');
    expect(response.body.message).toMatch(/invalid/i);
  });

  it('returns 401 when JWT is signed with the wrong secret', async () => {
    const wrongToken = jwt.sign(
      { sub: '64f1a2b3c4d5e6f7a8b9c0d1', role: 'user' },
      'wrong_secret_key',
      { expiresIn: '1h' }
    );

    const response = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${wrongToken}`);

    expect(response.status).toBe(401);
    expect(response.body.status).toBe('error');
  });

  it('returns 401 when JWT is expired', async () => {
    const expiredToken = jwt.sign(
      { sub: '64f1a2b3c4d5e6f7a8b9c0d1', role: 'user' },
      env.jwtSecret,
      { expiresIn: '-10s' }
    );

    const response = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${expiredToken}`);

    expect(response.status).toBe(401);
    expect(response.body.status).toBe('error');
    expect(response.body.message).toMatch(/expired/i);
  });

  it('returns 401 when JWT payload is missing subject/user id', async () => {
    const tokenWithoutSub = jwt.sign({ role: 'user' }, env.jwtSecret, {
      expiresIn: '1h',
    });

    const response = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${tokenWithoutSub}`);

    expect(response.status).toBe(401);
    expect(response.body.status).toBe('error');
  });
});
