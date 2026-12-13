import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import User from '../models/User.js';

const TEST_MONGO_URI =
  process.env.TEST_AUTH_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_auth_test';

describe('POST /api/auth/register', () => {
  beforeAll(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await User.init();
  });

  beforeEach(async () => {
    await User.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('registers a new user, hashes password with bcrypt, and never returns password', async () => {
    const payload = {
      name: '  Alice Johnson  ',
      email: 'ALICE@Example.com',
      password: 'Password123',
    };

    const response = await request(app)
      .post('/api/auth/register')
      .send(payload);

    expect(response.status).toBe(201);
    expect(response.body.status).toBe('success');
    expect(response.body.user).toMatchObject({
      name: 'Alice Johnson',
      email: 'alice@example.com',
      role: 'user',
    });
    expect(response.body.user.id || response.body.user._id).toBeDefined();
    expect(response.body.user.createdAt).toBeDefined();
    expect(response.body.user.password).toBeUndefined();

    const savedUser = await User.findOne({ email: 'alice@example.com' }).select(
      '+password'
    );
    expect(savedUser).not.toBeNull();
    expect(savedUser.password).not.toBe(payload.password);
    expect(await bcrypt.compare(payload.password, savedUser.password)).toBe(
      true
    );
  });

  it('always assigns role "user" even when role "admin" is sent in the payload', async () => {
    const response = await request(app).post('/api/auth/register').send({
      name: 'Mallory',
      email: 'mallory@example.com',
      password: 'Password123',
      role: 'admin',
    });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe('user');

    const savedUser = await User.findOne({ email: 'mallory@example.com' });
    expect(savedUser.role).toBe('user');
  });

  it('returns 400 when required fields are missing or blank', async () => {
    const response = await request(app).post('/api/auth/register').send({
      name: '   ',
      email: '',
    });

    expect(response.status).toBe(400);
    expect(response.body.status).toBe('error');
    expect(response.body.message).toBeTruthy();
  });

  it('returns 400 when email format is invalid', async () => {
    const response = await request(app).post('/api/auth/register').send({
      name: 'Bob Smith',
      email: 'invalid-email',
      password: 'Password123',
    });

    expect(response.status).toBe(400);
    expect(response.body.status).toBe('error');
    expect(response.body.message).toMatch(/email/i);
  });

  it('returns 400 when password is shorter than 8 characters', async () => {
    const response = await request(app).post('/api/auth/register').send({
      name: 'Bob Smith',
      email: 'bob@example.com',
      password: 'short',
    });

    expect(response.status).toBe(400);
    expect(response.body.status).toBe('error');
    expect(response.body.message).toMatch(/8/);
  });

  it('returns 409 when registering with an already registered email (case-insensitive)', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Jane Doe',
      email: 'jane@example.com',
      password: 'Password123',
    });

    const duplicateResponse = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Jane Two',
        email: 'JANE@example.com',
        password: 'AnotherPassword123',
      });

    expect(duplicateResponse.status).toBe(409);
    expect(duplicateResponse.body.status).toBe('error');
    expect(duplicateResponse.body.message).toMatch(/already/i);
  });
});
