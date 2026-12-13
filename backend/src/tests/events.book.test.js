import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import env from '../config/env.js';
import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import User from '../models/User.js';

const TEST_MONGO_URI =
  process.env.TEST_EVENTS_BOOK_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_events_book_test';

function futureDate(hoursAhead = 48) {
  return new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
}

describe('POST /api/events/:id/book', () => {
  let user;
  let userToken;
  let upcomingEvent;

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

    user = await User.registerPublic({
      name: 'Alice Johnson',
      email: 'alice@example.com',
      password: 'Password123',
    });

    userToken = jwt.sign(
      { sub: user._id.toString(), role: user.role },
      env.jwtSecret,
      { expiresIn: '1h' }
    );

    upcomingEvent = await Event.create({
      eventCode: 'EVT-BOOK-100',
      name: 'Rock Festival',
      venue: 'National Stadium',
      category: 'concert',
      dateTime: futureDate(48),
      ticketPrice: 49.99,
      totalSeats: 10,
      availableSeats: 10,
    });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Authentication & Event Lookup', () => {
    it('returns 401 when request is unauthenticated', async () => {
      const response = await request(app)
        .post(`/api/events/${upcomingEvent._id}/book`)
        .send({ tickets: 2 });

      expect(response.status).toBe(401);
      expect(response.body.status).toBe('error');
    });

    it('returns 400 for an invalid MongoDB event ID', async () => {
      const response = await request(app)
        .post('/api/events/not-a-valid-id/book')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 2 });

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
    });

    it('returns 404 when the event does not exist', async () => {
      const missingId = new mongoose.Types.ObjectId().toString();
      const response = await request(app)
        .post(`/api/events/${missingId}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 2 });

      expect(response.status).toBe(404);
      expect(response.body.status).toBe('error');
    });
  });

  describe('Ticket & Event Validation', () => {
    it('rejects missing tickets field with 400 and does not modify seats or create bookings', async () => {
      const response = await request(app)
        .post(`/api/events/${upcomingEvent._id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({});

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/required/i);

      const reloaded = await Event.findById(upcomingEvent._id);
      expect(reloaded.availableSeats).toBe(10);
      expect(await Booking.countDocuments()).toBe(0);
    });

    it('rejects zero, negative, decimal, and string ticket counts with 400 and creates no bookings', async () => {
      const invalidCases = [
        { payload: { tickets: 0 }, expectedMsg: /at least 1|greater than or equal to 1/i },
        { payload: { tickets: -2 }, expectedMsg: /at least 1|greater than or equal to 1/i },
        { payload: { tickets: 1.5 }, expectedMsg: /whole number|integer/i },
        { payload: { tickets: '2' }, expectedMsg: /number/i },
      ];

      for (const { payload, expectedMsg } of invalidCases) {
        const response = await request(app)
          .post(`/api/events/${upcomingEvent._id}/book`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(payload);

        expect(response.status).toBe(400);
        expect(response.body.status).toBe('error');
        expect(response.body.message).toMatch(expectedMsg);
      }

      const reloaded = await Event.findById(upcomingEvent._id);
      expect(reloaded.availableSeats).toBe(10);
      expect(await Booking.countDocuments()).toBe(0);
    });

    it('rejects booking for past or already started events and leaves availableSeats unchanged', async () => {
      const pastEvent = await Event.create({
        eventCode: 'EVT-PAST-BOOK',
        name: 'Started Show',
        venue: 'Old Theater',
        category: 'theatre',
        dateTime: new Date(Date.now() - 60 * 1000),
        ticketPrice: 30,
        totalSeats: 20,
        availableSeats: 20,
      });

      const response = await request(app)
        .post(`/api/events/${pastEvent._id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 2 });

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/past|started/i);

      const reloaded = await Event.findById(pastEvent._id);
      expect(reloaded.availableSeats).toBe(20);
      expect(await Booking.countDocuments()).toBe(0);
    });

    it('rejects bookings exceeding available seats with remaining seat count and leaves availableSeats unchanged', async () => {
      const response = await request(app)
        .post(`/api/events/${upcomingEvent._id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 11 });

      expect(response.status).toBe(409);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/10 remaining|available seats/i);

      const reloaded = await Event.findById(upcomingEvent._id);
      expect(reloaded.availableSeats).toBe(10);
      expect(await Booking.countDocuments()).toBe(0);
    });

    it('rejects bookings on a sold-out event with 409 sold-out message and creates no booking', async () => {
      await Event.updateOne(
        { _id: upcomingEvent._id },
        { $set: { availableSeats: 0 } }
      );

      const response = await request(app)
        .post(`/api/events/${upcomingEvent._id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 1 });

      expect(response.status).toBe(409);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/sold out/i);

      const reloaded = await Event.findById(upcomingEvent._id);
      expect(reloaded.availableSeats).toBe(0);
      expect(await Booking.countDocuments()).toBe(0);
    });
  });

  describe('Successful Booking & Atomicity', () => {
    it('books tickets, calculates totalPrice, decreases availableSeats, and returns booking details', async () => {
      const response = await request(app)
        .post(`/api/events/${upcomingEvent._id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 2 });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('success');
      expect(response.body.booking).toMatchObject({
        user: user._id.toString(),
        event: upcomingEvent._id.toString(),
        tickets: 2,
        totalPrice: 99.98,
        status: 'confirmed',
      });
      expect(response.body.booking.bookedAt).toBeDefined();

      const reloadedEvent = await Event.findById(upcomingEvent._id);
      expect(reloadedEvent.availableSeats).toBe(8);

      const savedBooking = await Booking.findById(response.body.booking._id);
      expect(savedBooking).not.toBeNull();
      expect(savedBooking.status).toBe('confirmed');
      expect(savedBooking.totalPrice).toBe(99.98);
    });

    it('prevents overselling under concurrent booking requests', async () => {
      await Event.updateOne(
        { _id: upcomingEvent._id },
        { $set: { totalSeats: 5, availableSeats: 5 } }
      );

      const [res1, res2, res3] = await Promise.all([
        request(app)
          .post(`/api/events/${upcomingEvent._id}/book`)
          .set('Authorization', `Bearer ${userToken}`)
          .send({ tickets: 3 }),
        request(app)
          .post(`/api/events/${upcomingEvent._id}/book`)
          .set('Authorization', `Bearer ${userToken}`)
          .send({ tickets: 3 }),
        request(app)
          .post(`/api/events/${upcomingEvent._id}/book`)
          .set('Authorization', `Bearer ${userToken}`)
          .send({ tickets: 3 }),
      ]);

      const statuses = [res1.status, res2.status, res3.status];
      expect(statuses.filter((s) => s === 201)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(2);

      const reloadedEvent = await Event.findById(upcomingEvent._id);
      expect(reloadedEvent.availableSeats).toBe(2);
      expect(await Booking.countDocuments({ event: upcomingEvent._id })).toBe(
        1
      );
    });

    it('restores availableSeats if saving the booking fails', async () => {
      const createSpy = jest
        .spyOn(Booking, 'create')
        .mockRejectedValueOnce(new Error('Simulated booking persistence error'));

      const response = await request(app)
        .post(`/api/events/${upcomingEvent._id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 4 });

      createSpy.mockRestore();

      expect(response.status).toBe(500);

      const reloadedEvent = await Event.findById(upcomingEvent._id);
      expect(reloadedEvent.availableSeats).toBe(10);
    });
  });

  describe('Server-Side Price Calculation & Snapshot Integrity', () => {
    it('prevents clients from submitting their own totalPrice', async () => {
      for (const payload of [
        { tickets: 2, totalPrice: 0.01 },
        { tickets: 2, totalPrice: 99.98 },
      ]) {
        const response = await request(app)
          .post(`/api/events/${upcomingEvent._id}/book`)
          .set('Authorization', `Bearer ${userToken}`)
          .send(payload);

        expect(response.status).toBe(400);
        expect(response.body.status).toBe('error');
        expect(response.body.message).toMatch(/totalPrice/i);
      }

      const reloadedEvent = await Event.findById(upcomingEvent._id);
      expect(reloadedEvent.availableSeats).toBe(10);
      expect(await Booking.countDocuments()).toBe(0);
    });

    it('preserves existing booking totalPrice when event ticketPrice is updated via PUT /api/events/:id', async () => {
      const admin = await User.create({
        name: 'Admin User',
        email: 'admin@example.com',
        password: 'Password123',
        role: 'admin',
      });
      const adminToken = jwt.sign(
        { sub: admin._id.toString(), role: 'admin' },
        env.jwtSecret,
        { expiresIn: '1h' }
      );

      // Book 2 tickets at $49.99 -> totalPrice = 99.98
      const firstBookingRes = await request(app)
        .post(`/api/events/${upcomingEvent._id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 2 });

      expect(firstBookingRes.status).toBe(201);
      expect(firstBookingRes.body.booking.totalPrice).toBe(99.98);

      // Admin updates event ticketPrice to $120
      const updatePriceRes = await request(app)
        .put(`/api/events/${upcomingEvent._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ticketPrice: 120 });

      expect(updatePriceRes.status).toBe(200);
      expect(updatePriceRes.body.event.ticketPrice).toBe(120);

      // Existing booking keeps the price from booking time
      const reloadedFirstBooking = await Booking.findById(
        firstBookingRes.body.booking._id
      );
      expect(reloadedFirstBooking.totalPrice).toBe(99.98);

      // New booking uses the updated price ($120 * 3 = 360)
      const secondBookingRes = await request(app)
        .post(`/api/events/${upcomingEvent._id}/book`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ tickets: 3 });

      expect(secondBookingRes.status).toBe(201);
      expect(secondBookingRes.body.booking.totalPrice).toBe(360);
    });
  });
});
