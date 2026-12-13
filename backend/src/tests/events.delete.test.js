import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import env from '../config/env.js';
import Event from '../models/Event.js';

const TEST_MONGO_URI =
  process.env.TEST_EVENTS_DELETE_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_events_delete_test';

function buildToken(role) {
  return jwt.sign(
    { sub: new mongoose.Types.ObjectId().toString(), role },
    env.jwtSecret,
    { expiresIn: '1h' }
  );
}

function futureDate(hoursAhead = 48) {
  return new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
}

describe('DELETE /api/events/:id', () => {
  const adminToken = buildToken('admin');
  const userToken = buildToken('user');
  let unbookedEvent;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await Event.init();
  });

  beforeEach(async () => {
    await Event.deleteMany({});
    await mongoose.connection.db.collection('bookings').deleteMany({});

    unbookedEvent = await Event.create({
      eventCode: 'EVT-DEL-001',
      name: 'Deletable Concert',
      venue: 'City Hall',
      category: 'concert',
      dateTime: futureDate(),
      ticketPrice: 40,
      totalSeats: 100,
      availableSeats: 100,
    });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Authentication & Authorization', () => {
    it('returns 401 when request is unauthenticated', async () => {
      const response = await request(app).delete(
        `/api/events/${unbookedEvent._id}`
      );

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 403 when authenticated user is not an admin', async () => {
      const response = await request(app)
        .delete(`/api/events/${unbookedEvent._id}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(response.status).toBe(403);
      expect(response.body.status).toBe('error');
    });
  });

  describe('ID Validation & Missing Event', () => {
    it('returns 400 for an invalid MongoDB event ID', async () => {
      const response = await request(app)
        .delete('/api/events/invalid-event-id')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/id/i);
    });

    it('returns 404 when the event does not exist', async () => {
      const missingId = new mongoose.Types.ObjectId().toString();
      const response = await request(app)
        .delete(`/api/events/${missingId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(404);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/not found/i);
    });
  });

  describe('Deletion & Confirmed Booking Protection', () => {
    it('allows admin to delete an event with no confirmed bookings and returns success', async () => {
      const response = await request(app)
        .delete(`/api/events/${unbookedEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('success');
      expect(response.body.message).toMatch(/deleted/i);

      const deleted = await Event.findById(unbookedEvent._id);
      expect(deleted).toBeNull();
    });

    it('prevents deleting an event that has booked seats (availableSeats < totalSeats)', async () => {
      const eventWithBookedSeats = await Event.create({
        eventCode: 'EVT-BOOKED-1',
        name: 'Booked Conference',
        venue: 'Expo Center',
        category: 'conference',
        dateTime: futureDate(72),
        ticketPrice: 120,
        totalSeats: 50,
        availableSeats: 45,
      });

      const response = await request(app)
        .delete(`/api/events/${eventWithBookedSeats._id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(409);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/confirmed bookings/i);

      const stillExists = await Event.findById(eventWithBookedSeats._id);
      expect(stillExists).not.toBeNull();
    });

    it('prevents deleting an event that has confirmed booking records in bookings collection', async () => {
      await mongoose.connection.db.collection('bookings').insertOne({
        event: unbookedEvent._id,
        status: 'confirmed',
        seats: 2,
      });

      const response = await request(app)
        .delete(`/api/events/${unbookedEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(409);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/confirmed bookings/i);

      const stillExists = await Event.findById(unbookedEvent._id);
      expect(stillExists).not.toBeNull();
    });
  });
});
