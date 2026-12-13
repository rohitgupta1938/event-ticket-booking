import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import env from '../config/env.js';
import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import User from '../models/User.js';

const TEST_MONGO_URI =
  process.env.TEST_EVENTS_ADD_SEATS_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_events_add_seats_test';

function buildToken(id, role) {
  return jwt.sign({ sub: id, role }, env.jwtSecret, { expiresIn: '1h' });
}

describe('POST /api/events/:id/add-seats', () => {
  let adminToken;
  let userToken;
  let targetEvent;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await Promise.all([User.init(), Event.init(), Booking.init()]);
  });

  beforeEach(async () => {
    await Promise.all([
      Booking.deleteMany({}),
      Event.deleteMany({}),
      User.deleteMany({}),
    ]);

    const admin = await User.create({
      name: 'Admin User',
      email: 'admin@example.com',
      password: 'Password123',
      role: 'admin',
    });

    const user = await User.registerPublic({
      name: 'Normal User',
      email: 'user@example.com',
      password: 'Password123',
    });

    adminToken = buildToken(admin._id.toString(), 'admin');
    userToken = buildToken(user._id.toString(), 'user');

    targetEvent = await Event.create({
      eventCode: 'EVT-ADD-100',
      name: 'Stadium Concert',
      venue: 'Metro Arena',
      category: 'concert',
      dateTime: new Date(Date.now() + 48 * 60 * 60 * 1000),
      ticketPrice: 60,
      totalSeats: 100,
      availableSeats: 60,
    });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Authentication & Authorization', () => {
    it('returns 401 when unauthenticated', async () => {
      const response = await request(app)
        .post(`/api/events/${targetEvent._id}/add-seats`)
        .send({ seats: 50 });

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 403 when authenticated user is not an admin', async () => {
      const response = await request(app)
        .post(`/api/events/${targetEvent._id}/add-seats`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ seats: 50 });

      expect(response.status).toBe(403);
      expect(response.body.status).toBe('error');
    });
  });

  describe('ID & Seat Validation', () => {
    it('returns 400 for invalid event ID', async () => {
      const response = await request(app)
        .post('/api/events/not-a-valid-id/add-seats')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 50 });

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
    });

    it('returns 404 when event does not exist', async () => {
      const missingId = new mongoose.Types.ObjectId().toString();
      const response = await request(app)
        .post(`/api/events/${missingId}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 50 });

      expect(response.status).toBe(404);
      expect(response.body.status).toBe('error');
    });

    it('rejects missing, zero, negative, decimal, and string seats and leaves event unchanged', async () => {
      for (const payload of [
        {},
        { seats: 0 },
        { seats: -10 },
        { seats: 5.5 },
        { seats: '50' },
      ]) {
        const response = await request(app)
          .post(`/api/events/${targetEvent._id}/add-seats`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send(payload);

        expect(response.status).toBe(400);
        expect(response.body.status).toBe('error');
      }

      const reloaded = await Event.findById(targetEvent._id);
      expect(reloaded.totalSeats).toBe(100);
      expect(reloaded.availableSeats).toBe(60);
    });
  });

  describe('Atomic Seat Addition', () => {
    it('increases both totalSeats and availableSeats and returns updated event', async () => {
      const response = await request(app)
        .post(`/api/events/${targetEvent._id}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 50 });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('success');
      expect(response.body.event).toMatchObject({
        _id: targetEvent._id.toString(),
        totalSeats: 150,
        availableSeats: 110,
      });

      const reloaded = await Event.findById(targetEvent._id);
      expect(reloaded.totalSeats).toBe(150);
      expect(reloaded.availableSeats).toBe(110);
    });

    it('handles concurrent seat additions and ticket bookings atomically without lost updates', async () => {
      const [addRes1, addRes2, bookRes] = await Promise.all([
        request(app)
          .post(`/api/events/${targetEvent._id}/add-seats`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ seats: 25 }),
        request(app)
          .post(`/api/events/${targetEvent._id}/add-seats`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ seats: 25 }),
        request(app)
          .post(`/api/events/${targetEvent._id}/book`)
          .set('Authorization', `Bearer ${userToken}`)
          .send({ tickets: 4 }),
      ]);

      expect(addRes1.status).toBe(200);
      expect(addRes2.status).toBe(200);
      expect(bookRes.status).toBe(201);

      const reloaded = await Event.findById(targetEvent._id);
      expect(reloaded.totalSeats).toBe(150);
      expect(reloaded.availableSeats).toBe(106); // 60 + 25 + 25 - 4
    });
  });
});
