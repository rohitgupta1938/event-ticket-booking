import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import env from '../config/env.js';
import User from '../models/User.js';

const TEST_MONGO_URI =
  process.env.TEST_LOGIN_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_login_test';

describe('POST /api/auth/login', () => {
  const registeredUser = {
    name: 'Alice Johnson',
    email: 'alice@example.com',
    password: 'Password123',
  };

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await User.init();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await User.registerPublic(registeredUser);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('configures JWT_SECRET and JWT_EXPIRES_IN in env config', () => {
    expect(typeof env.jwtSecret).toBe('string');
    expect(env.jwtSecret.length).toBeGreaterThan(0);
    expect(env.jwtExpiresIn).toBe(process.env.JWT_EXPIRES_IN || '1d');
  });

  it('logs in with valid credentials, returns a valid JWT token, and never exposes password', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: 'ALICE@Example.com',
      password: registeredUser.password,
    });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('success');
    expect(typeof response.body.token).toBe('string');

    const decoded = jwt.verify(response.body.token, env.jwtSecret);
    expect(decoded.sub).toBeDefined();
    expect(decoded.role).toBe('user');
    expect(decoded.exp).toBeGreaterThan(decoded.iat);

    expect(response.body.user).toMatchObject({
      name: registeredUser.name,
      email: registeredUser.email,
      role: 'user',
    });
    expect(response.body.user.password).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain(registeredUser.password);
  });

  it('returns 400 when email or password is missing', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: registeredUser.email,
    });

    expect(response.status).toBe(400);
    expect(response.body.status).toBe('error');
    expect(response.body.message).toBeTruthy();
  });

  it('returns 401 when email does not exist', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: 'unknown@example.com',
      password: registeredUser.password,
    });

    expect(response.status).toBe(401);
    expect(response.body.status).toBe('error');
    expect(response.body.token).toBeUndefined();
    expect(response.body.message).toMatch(/invalid email or password/i);
  });

  it('returns 401 when password is incorrect', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: registeredUser.email,
      password: 'WrongPassword123',
    });

    expect(response.status).toBe(401);
    expect(response.body.status).toBe('error');
    expect(response.body.token).toBeUndefined();
    expect(response.body.message).toMatch(/invalid email or password/i);
  });
});
