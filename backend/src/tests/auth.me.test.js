import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import env from '../config/env.js';
import User from '../models/User.js';

const TEST_MONGO_URI =
  process.env.TEST_ME_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_me_test';

describe('GET /api/auth/me', () => {
  let createdUser;
  let validToken;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await User.init();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    createdUser = await User.registerPublic({
      name: 'Alice Johnson',
      email: 'alice@example.com',
      password: 'Password123',
    });

    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'Password123',
    });
    validToken = loginRes.body.token;
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Valid JWT scenarios', () => {
    it('returns 200 with logged-in user id, name, email, and role without password or sensitive fields', async () => {
      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${validToken}`);

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('success');
      expect(response.body.user).toEqual({
        id: createdUser._id.toString(),
        name: 'Alice Johnson',
        email: 'alice@example.com',
        role: 'user',
      });
      expect(response.body.user.password).toBeUndefined();
      expect(response.body.user.__v).toBeUndefined();

      const stored = await User.findById(createdUser._id).select('+password');
      expect(JSON.stringify(response.body)).not.toContain(stored.password);
    });

    it('returns admin role accurately for an authenticated admin user', async () => {
      const admin = await User.create({
        name: 'Admin User',
        email: 'admin@example.com',
        password: 'AdminPassword123',
        role: 'admin',
      });

      const adminToken = jwt.sign(
        { sub: admin._id.toString(), role: admin.role },
        env.jwtSecret,
        { expiresIn: '1h' }
      );

      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body.user).toEqual({
        id: admin._id.toString(),
        name: 'Admin User',
        email: 'admin@example.com',
        role: 'admin',
      });
    });
  });

  describe('Invalid JWT scenarios', () => {
    it('returns 401 when Authorization header is missing', async () => {
      const response = await request(app).get('/api/auth/me');

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 401 when Authorization scheme is not Bearer', async () => {
      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Token ${validToken}`);

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 401 when JWT is malformed', async () => {
      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer malformed.jwt.token');

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 401 when JWT is signed with an invalid secret', async () => {
      const badToken = jwt.sign(
        { sub: createdUser._id.toString(), role: 'user' },
        'wrong_secret',
        { expiresIn: '1h' }
      );

      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${badToken}`);

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 401 when JWT is expired', async () => {
      const expiredToken = jwt.sign(
        { sub: createdUser._id.toString(), role: 'user' },
        env.jwtSecret,
        { expiresIn: '-10s' }
      );

      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 401 when JWT user no longer exists in database', async () => {
      const deletedId = new mongoose.Types.ObjectId().toString();
      const orphanToken = jwt.sign(
        { sub: deletedId, role: 'user' },
        env.jwtSecret,
        { expiresIn: '1h' }
      );

      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${orphanToken}`);

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });
  });
});
