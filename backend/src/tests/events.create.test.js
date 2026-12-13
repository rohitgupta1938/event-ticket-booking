import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import env from '../config/env.js';
import Event from '../models/Event.js';

const TEST_MONGO_URI =
  process.env.TEST_EVENTS_CREATE_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_events_create_test';

function buildToken(role) {
  return jwt.sign(
    { sub: new mongoose.Types.ObjectId().toString(), role },
    env.jwtSecret,
    { expiresIn: '1h' }
  );
}

function futureDateISO(hoursAhead = 48) {
  return new Date(Date.now() + hoursAhead * 60 * 60 * 1000).toISOString();
}

function validEventPayload(overrides = {}) {
  return {
    eventCode: 'EVT-2026-100',
    name: 'Symphony Under the Stars',
    venue: 'City Amphitheater',
    category: 'concert',
    dateTime: futureDateISO(),
    ticketPrice: 75,
    totalSeats: 200,
    ...overrides,
  };
}

describe('POST /api/events', () => {
  const adminToken = buildToken('admin');
  const userToken = buildToken('user');

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await Event.init();
  });

  beforeEach(async () => {
    await Event.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Authentication & Authorization', () => {
    it('returns 401 when request is unauthenticated', async () => {
      const response = await request(app)
        .post('/api/events')
        .send(validEventPayload());

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 403 when authenticated user is not an admin', async () => {
      const response = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${userToken}`)
        .send(validEventPayload());

      expect(response.status).toBe(403);
      expect(response.body.status).toBe('error');
    });
  });

  describe('Admin Event Creation', () => {
    it('creates an event with availableSeats initialized equal to totalSeats', async () => {
      const payload = validEventPayload({
        eventCode: '  evt-2026-100  ',
        availableSeats: 5,
      });

      const response = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload);

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('success');
      expect(response.body.event).toMatchObject({
        eventCode: 'EVT-2026-100',
        name: payload.name,
        venue: payload.venue,
        category: 'concert',
        ticketPrice: 75,
        totalSeats: 200,
        availableSeats: 200,
      });
      expect(response.body.event._id).toBeDefined();

      const saved = await Event.findOne({ eventCode: 'EVT-2026-100' });
      expect(saved).not.toBeNull();
      expect(saved.availableSeats).toBe(200);
    });

    it('returns 400 when required fields are missing', async () => {
      const response = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Incomplete Event' });

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
    });

    it('returns 400 when ticketPrice is negative or non-numeric', async () => {
      const negativePrice = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload({ ticketPrice: -10 }));

      expect(negativePrice.status).toBe(400);
      expect(negativePrice.body.status).toBe('error');

      const stringPrice = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload({ ticketPrice: 'free' }));

      expect(stringPrice.status).toBe(400);
      expect(stringPrice.body.status).toBe('error');
    });

    it('returns 400 when totalSeats is less than 1 or not an integer', async () => {
      const zeroSeats = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload({ totalSeats: 0 }));

      expect(zeroSeats.status).toBe(400);

      const floatSeats = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload({ totalSeats: 10.5 }));

      expect(floatSeats.status).toBe(400);
    });

    it('returns 400 when dateTime is invalid or in the past', async () => {
      const invalidDate = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload({ dateTime: 'not-a-valid-date' }));

      expect(invalidDate.status).toBe(400);
      expect(invalidDate.body.message).toMatch(/date/i);

      const pastDate = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(
          validEventPayload({
            dateTime: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
          })
        );

      expect(pastDate.status).toBe(400);
      expect(pastDate.body.message).toMatch(/future|past/i);
    });

    it('returns 409 when eventCode already exists (case-insensitive)', async () => {
      await Event.create(
        validEventPayload({
          eventCode: 'EVT-DUP-01',
          availableSeats: 200,
        })
      );

      const response = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validEventPayload({ eventCode: 'evt-dup-01' }));

      expect(response.status).toBe(409);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/eventCode|event code/i);
    });
  });
});
