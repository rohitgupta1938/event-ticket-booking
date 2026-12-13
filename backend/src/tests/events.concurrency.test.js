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
import { transactionContext } from '../services/booking.service.js';

const TEST_MONGO_URI =
  process.env.TEST_CONCURRENCY_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_concurrency_test';

function futureDate(hoursAhead = 48) {
  return new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
}

async function createUsersWithTokens(count) {
  const users = [];
  for (let i = 0; i < count; i += 1) {
    const user = await User.registerPublic({
      name: `User ${i + 1}`,
      email: `user${i + 1}@example.com`,
      password: 'Password123',
    });
    const token = jwt.sign(
      { sub: user._id.toString(), role: user.role },
      env.jwtSecret,
      { expiresIn: '1h' }
    );
    users.push({ user, token });
  }
  return users;
}

describe('Booking Concurrency & Transaction Integrity', () => {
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
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Concurrent Multi-User Bookings', () => {
    it('prevents two users from booking the same remaining seats simultaneously', async () => {
      const [userA, userB] = await createUsersWithTokens(2);
      const event = await Event.create({
        eventCode: 'EVT-RACE-2',
        name: 'Intimate Acoustic Night',
        venue: 'Blue Note Club',
        category: 'concert',
        dateTime: futureDate(),
        ticketPrice: 80,
        totalSeats: 4,
        availableSeats: 4,
      });

      const [resA, resB] = await Promise.all([
        request(app)
          .post(`/api/events/${event._id}/book`)
          .set('Authorization', `Bearer ${userA.token}`)
          .send({ tickets: 3 }),
        request(app)
          .post(`/api/events/${event._id}/book`)
          .set('Authorization', `Bearer ${userB.token}`)
          .send({ tickets: 3 }),
      ]);

      const statuses = [resA.status, resB.status];
      expect(statuses.filter((s) => s === 201)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(1);

      const reloadedEvent = await Event.findById(event._id);
      expect(reloadedEvent.availableSeats).toBe(1);
      expect(reloadedEvent.availableSeats).toBeGreaterThanOrEqual(0);

      const bookings = await Booking.find({
        event: event._id,
        status: 'confirmed',
      });
      expect(bookings).toHaveLength(1);
      expect(bookings[0].tickets).toBe(3);
      expect(bookings[0].tickets + reloadedEvent.availableSeats).toBe(
        reloadedEvent.totalSeats
      );
    });

    it('maintains seat & booking invariants across 8 simultaneous users competing for 10 seats', async () => {
      const users = await createUsersWithTokens(8);
      const event = await Event.create({
        eventCode: 'EVT-BURST-10',
        name: 'Championship Finals',
        venue: 'National Arena',
        category: 'sports',
        dateTime: futureDate(),
        ticketPrice: 150,
        totalSeats: 10,
        availableSeats: 10,
      });

      const responses = await Promise.all(
        users.map(({ token }) =>
          request(app)
            .post(`/api/events/${event._id}/book`)
            .set('Authorization', `Bearer ${token}`)
            .send({ tickets: 2 })
        )
      );

      const successes = responses.filter((r) => r.status === 201);
      const failures = responses.filter((r) => r.status === 409);

      expect(successes).toHaveLength(5);
      expect(failures).toHaveLength(3);

      const reloadedEvent = await Event.findById(event._id);
      expect(reloadedEvent.availableSeats).toBe(0);
      expect(reloadedEvent.availableSeats).toBeGreaterThanOrEqual(0);

      const bookings = await Booking.find({
        event: event._id,
        status: 'confirmed',
      });
      expect(bookings).toHaveLength(5);

      const bookingIds = new Set(bookings.map((b) => b._id.toString()));
      expect(bookingIds.size).toBe(5);
      for (const res of successes) {
        expect(bookingIds.has(res.body.booking._id)).toBe(true);
      }

      const totalConfirmedTickets = bookings.reduce(
        (sum, b) => sum + b.tickets,
        0
      );
      expect(totalConfirmedTickets).toBe(10);
      expect(totalConfirmedTickets).toBeLessThanOrEqual(
        reloadedEvent.totalSeats
      );
      expect(totalConfirmedTickets + reloadedEvent.availableSeats).toBe(
        reloadedEvent.totalSeats
      );
    });

    it('handles mixed concurrent ticket counts without overselling or negative seats', async () => {
      const ticketRequests = [3, 2, 2, 1, 1, 1];
      const users = await createUsersWithTokens(ticketRequests.length);
      const event = await Event.create({
        eventCode: 'EVT-MIXED-5',
        name: 'Tech Keynote',
        venue: 'Expo Hall',
        category: 'conference',
        dateTime: futureDate(),
        ticketPrice: 50,
        totalSeats: 5,
        availableSeats: 5,
      });

      const responses = await Promise.all(
        users.map(({ token }, idx) =>
          request(app)
            .post(`/api/events/${event._id}/book`)
            .set('Authorization', `Bearer ${token}`)
            .send({ tickets: ticketRequests[idx] })
        )
      );

      const successes = responses.filter((r) => r.status === 201);
      const failures = responses.filter((r) => r.status === 409);
      expect(successes.length + failures.length).toBe(ticketRequests.length);

      const reloadedEvent = await Event.findById(event._id);
      expect(reloadedEvent.availableSeats).toBeGreaterThanOrEqual(0);

      const bookings = await Booking.find({
        event: event._id,
        status: 'confirmed',
      });
      expect(bookings).toHaveLength(successes.length);

      const totalConfirmedTickets = bookings.reduce(
        (sum, b) => sum + b.tickets,
        0
      );
      expect(totalConfirmedTickets).toBeLessThanOrEqual(
        reloadedEvent.totalSeats
      );
      expect(totalConfirmedTickets + reloadedEvent.availableSeats).toBe(
        reloadedEvent.totalSeats
      );
    });
  });

  describe('Rollback & Transaction Error Handling', () => {
    it('preserves original error when Booking.create fails even if compensating rollback errors', async () => {
      const [userA] = await createUsersWithTokens(1);
      const event = await Event.create({
        eventCode: 'EVT-ROLLBACK-1',
        name: 'Rollback Concert',
        venue: 'Hall A',
        category: 'concert',
        dateTime: futureDate(),
        ticketPrice: 40,
        totalSeats: 10,
        availableSeats: 10,
      });

      const createSpy = jest
        .spyOn(Booking, 'create')
        .mockRejectedValueOnce(new Error('Primary booking write failed'));
      const rollbackSpy = jest
        .spyOn(Event, 'updateOne')
        .mockRejectedValueOnce(new Error('Rollback connection hiccup'));
      const consoleSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      const response = await request(app)
        .post(`/api/events/${event._id}/book`)
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ tickets: 2 });

      createSpy.mockRestore();
      rollbackSpy.mockRestore();
      consoleSpy.mockRestore();

      expect(response.status).toBe(500);
      expect(response.body.message).toBe('Primary booking write failed');
      expect(await Booking.countDocuments({ event: event._id })).toBe(0);
    });

    it('uses MongoDB transaction on replica sets, retries transient WriteConflict, and returns 409 when conflicts exhaust retries', async () => {
      const [userA] = await createUsersWithTokens(1);
      const event = await Event.create({
        eventCode: 'EVT-TX-1',
        name: 'Transaction Gala',
        venue: 'Grand Hall',
        category: 'theatre',
        dateTime: futureDate(),
        ticketPrice: 100,
        totalSeats: 10,
        availableSeats: 10,
      });

      const supportsTxSpy = jest
        .spyOn(transactionContext, 'supportsTransactions')
        .mockReturnValue(true);

      const mockSession = {
        startTransaction: jest.fn(),
        commitTransaction: jest.fn(),
        abortTransaction: jest.fn().mockResolvedValue(undefined),
        endSession: jest.fn().mockResolvedValue(undefined),
      };

      const startSessionSpy = jest
        .spyOn(mongoose, 'startSession')
        .mockResolvedValue(mockSession);

      const writeConflict = new Error('WriteConflict');
      writeConflict.code = 112;
      writeConflict.errorLabels = ['TransientTransactionError'];

      const findOneAndUpdateSpy = jest
        .spyOn(Event, 'findOneAndUpdate')
        .mockRejectedValue(writeConflict);

      const response = await request(app)
        .post(`/api/events/${event._id}/book`)
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ tickets: 2 });

      supportsTxSpy.mockRestore();
      startSessionSpy.mockRestore();
      findOneAndUpdateSpy.mockRestore();

      expect(response.status).toBe(409);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/conflict|try again/i);
      expect(mockSession.startTransaction).toHaveBeenCalledTimes(3);
      expect(mockSession.abortTransaction).toHaveBeenCalledTimes(3);
      expect(mockSession.endSession).toHaveBeenCalledTimes(3);
      expect(await Booking.countDocuments({ event: event._id })).toBe(0);
    });

    it('aborts transaction and cleans up session when Booking.create fails inside a transaction', async () => {
      const [userA] = await createUsersWithTokens(1);
      const event = await Event.create({
        eventCode: 'EVT-TX-ABORT',
        name: 'Abort Test Event',
        venue: 'Grand Hall',
        category: 'concert',
        dateTime: futureDate(),
        ticketPrice: 60,
        totalSeats: 10,
        availableSeats: 10,
      });

      const supportsTxSpy = jest
        .spyOn(transactionContext, 'supportsTransactions')
        .mockReturnValue(true);

      const mockSession = {
        startTransaction: jest.fn(),
        commitTransaction: jest.fn(),
        abortTransaction: jest.fn().mockResolvedValue(undefined),
        endSession: jest.fn().mockResolvedValue(undefined),
      };

      const startSessionSpy = jest
        .spyOn(mongoose, 'startSession')
        .mockResolvedValue(mockSession);
      const findOneAndUpdateSpy = jest
        .spyOn(Event, 'findOneAndUpdate')
        .mockResolvedValueOnce({
          _id: event._id,
          ticketPrice: 60,
          availableSeats: 8,
        });
      const createSpy = jest
        .spyOn(Booking, 'create')
        .mockRejectedValueOnce(new Error('Transaction booking failure'));

      const response = await request(app)
        .post(`/api/events/${event._id}/book`)
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ tickets: 2 });

      supportsTxSpy.mockRestore();
      startSessionSpy.mockRestore();
      findOneAndUpdateSpy.mockRestore();
      createSpy.mockRestore();

      expect(response.status).toBe(500);
      expect(mockSession.startTransaction).toHaveBeenCalledTimes(1);
      expect(mockSession.abortTransaction).toHaveBeenCalledTimes(1);
      expect(mockSession.commitTransaction).not.toHaveBeenCalled();
      expect(mockSession.endSession).toHaveBeenCalledTimes(1);
    });
  });
});
