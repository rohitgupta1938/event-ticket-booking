import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import env from '../config/env.js';
import Event from '../models/Event.js';

const TEST_MONGO_URI =
  process.env.TEST_EVENTS_UPDATE_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_events_update_test';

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

describe('PUT /api/events/:id', () => {
  const adminToken = buildToken('admin');
  const userToken = buildToken('user');
  let primaryEvent;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await Event.init();
  });

  beforeEach(async () => {
    await Event.deleteMany({});
    primaryEvent = await Event.create({
      eventCode: 'EVT-ORIG-100',
      name: 'Original Concert',
      venue: 'Original Arena',
      category: 'concert',
      dateTime: new Date(futureDateISO(48)),
      ticketPrice: 50,
      totalSeats: 100,
      availableSeats: 60, // 40 booked seats
    });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Authentication & Authorization', () => {
    it('returns 401 when unauthenticated', async () => {
      const response = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .send({ name: 'Updated Name' });

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 403 when authenticated as a normal user', async () => {
      const response = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ name: 'Updated Name' });

      expect(response.status).toBe(403);
      expect(response.body.status).toBe('error');
    });
  });

  describe('ID Validation', () => {
    it('returns 400 for an invalid MongoDB event ID', async () => {
      const response = await request(app)
        .put('/api/events/not-a-valid-id')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Updated Name' });

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/id/i);
    });

    it('returns 404 when event does not exist', async () => {
      const missingId = new mongoose.Types.ObjectId().toString();
      const response = await request(app)
        .put(`/api/events/${missingId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Updated Name' });

      expect(response.status).toBe(404);
      expect(response.body.status).toBe('error');
    });
  });

  describe('Valid Updates', () => {
    it('updates name, venue, category, dateTime, ticketPrice, and eventCode and returns updated event', async () => {
      const nextDate = futureDateISO(96);
      const response = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          eventCode: '  evt-updated-200 ',
          name: 'Updated Jazz Night',
          venue: 'Grand Theater',
          category: 'THEATRE',
          dateTime: nextDate,
          ticketPrice: 89.5,
        });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('success');
      expect(response.body.event).toMatchObject({
        _id: primaryEvent._id.toString(),
        eventCode: 'EVT-UPDATED-200',
        name: 'Updated Jazz Night',
        venue: 'Grand Theater',
        category: 'theatre',
        ticketPrice: 89.5,
        totalSeats: 100,
        availableSeats: 60,
      });
      expect(new Date(response.body.event.dateTime).toISOString()).toBe(
        nextDate
      );
    });

    it('allows keeping the same eventCode on the same event', async () => {
      const response = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          eventCode: 'evt-orig-100',
          name: 'Same Code Updated Name',
        });

      expect(response.status).toBe(200);
      expect(response.body.event.eventCode).toBe('EVT-ORIG-100');
      expect(response.body.event.name).toBe('Same Code Updated Name');
    });

    it('updates totalSeats when >= booked seats and preserves booked seat count in availableSeats', async () => {
      // primaryEvent has totalSeats: 100, availableSeats: 60 => 40 booked
      const response = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ totalSeats: 120 });

      expect(response.status).toBe(200);
      expect(response.body.event.totalSeats).toBe(120);
      expect(response.body.event.availableSeats).toBe(80);
    });
  });

  describe('Duplicate Codes & Validation Failures', () => {
    it('returns 409 when updating eventCode to a code already used by another event', async () => {
      await Event.create({
        eventCode: 'EVT-OTHER-999',
        name: 'Other Event',
        venue: 'Other Venue',
        category: 'sports',
        dateTime: new Date(futureDateISO(72)),
        ticketPrice: 30,
        totalSeats: 50,
        availableSeats: 50,
      });

      const response = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ eventCode: 'evt-other-999' });

      expect(response.status).toBe(409);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/eventCode|event code/i);
    });

    it('returns 400 when availableSeats exceeds totalSeats', async () => {
      const response = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ availableSeats: 101 });

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/availableSeats|exceed/i);
    });

    it('returns 400 when totalSeats is less than already booked seats', async () => {
      // 40 seats are already booked (100 - 60)
      const response = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ totalSeats: 35 });

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/booked/i);
    });

    it('returns 400 for invalid field values, past dates, empty payloads, or disallowed fields', async () => {
      const negativePrice = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ticketPrice: -1 });
      expect(negativePrice.status).toBe(400);

      const badCategory = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ category: 'festival' });
      expect(badCategory.status).toBe(400);

      const pastDate = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          dateTime: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        });
      expect(pastDate.status).toBe(400);

      const emptyBody = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(emptyBody.status).toBe(400);

      const disallowedField = await request(app)
        .put(`/api/events/${primaryEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Valid Name', unknownField: 'hack' });
      expect(disallowedField.status).toBe(400);
    });
  });
});
