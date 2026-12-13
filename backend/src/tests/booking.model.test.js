import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import User from '../models/User.js';

const TEST_MONGO_URI =
  process.env.TEST_BOOKING_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_booking_model_test';

describe('Booking Model', () => {
  let sampleUser;
  let sampleEvent;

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

    sampleUser = await User.registerPublic({
      name: 'Alice Johnson',
      email: 'alice@example.com',
      password: 'Password123',
    });

    sampleEvent = await Event.create({
      eventCode: 'EVT-BOOK-001',
      name: 'Live Concert',
      venue: 'Main Arena',
      category: 'concert',
      dateTime: new Date(Date.now() + 48 * 60 * 60 * 1000),
      ticketPrice: 50,
      totalSeats: 100,
      availableSeats: 100,
    });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Schema & Validation', () => {
    it('creates a valid booking with default status "confirmed", bookedAt, and timestamps', async () => {
      const booking = await Booking.create({
        user: sampleUser._id,
        event: sampleEvent._id,
        tickets: 2,
        totalPrice: 2 * sampleEvent.ticketPrice,
      });

      expect(booking._id).toBeDefined();
      expect(booking.user.toString()).toBe(sampleUser._id.toString());
      expect(booking.event.toString()).toBe(sampleEvent._id.toString());
      expect(booking.tickets).toBe(2);
      expect(booking.totalPrice).toBe(100);
      expect(booking.status).toBe('confirmed');
      expect(booking.bookedAt).toBeInstanceOf(Date);
      expect(booking.createdAt).toBeInstanceOf(Date);
      expect(booking.updatedAt).toBeInstanceOf(Date);
    });

    it('requires user, event, tickets, and totalPrice', () => {
      const booking = new Booking({});
      const error = booking.validateSync();

      expect(error).toBeDefined();
      expect(error.errors.user).toBeDefined();
      expect(error.errors.event).toBeDefined();
      expect(error.errors.tickets).toBeDefined();
      expect(error.errors.totalPrice).toBeDefined();
    });

    it('rejects tickets < 1, non-integer tickets, negative totalPrice, and invalid status', () => {
      const zeroTickets = new Booking({
        user: sampleUser._id,
        event: sampleEvent._id,
        tickets: 0,
        totalPrice: 0,
      });
      expect(zeroTickets.validateSync().errors.tickets).toBeDefined();

      const floatTickets = new Booking({
        user: sampleUser._id,
        event: sampleEvent._id,
        tickets: 1.5,
        totalPrice: 75,
      });
      expect(floatTickets.validateSync().errors.tickets).toBeDefined();

      const negativePrice = new Booking({
        user: sampleUser._id,
        event: sampleEvent._id,
        tickets: 1,
        totalPrice: -10,
      });
      expect(negativePrice.validateSync().errors.totalPrice).toBeDefined();

      const invalidStatus = new Booking({
        user: sampleUser._id,
        event: sampleEvent._id,
        tickets: 1,
        totalPrice: 50,
        status: 'pending',
      });
      expect(invalidStatus.validateSync().errors.status).toBeDefined();
    });

    it('accepts cancelled status and 0 totalPrice for free events', async () => {
      const booking = await Booking.create({
        user: sampleUser._id,
        event: sampleEvent._id,
        tickets: 3,
        totalPrice: 0,
        status: 'cancelled',
      });

      expect(booking.totalPrice).toBe(0);
      expect(booking.status).toBe('cancelled');
    });
  });

  describe('Price Snapshot & Sensitive Data Protection', () => {
    it('preserves totalPrice stored at booking time even if event ticketPrice changes later', async () => {
      const booking = await Booking.create({
        user: sampleUser._id,
        event: sampleEvent._id,
        tickets: 2,
        totalPrice: 2 * sampleEvent.ticketPrice,
      });

      sampleEvent.ticketPrice = 120;
      await sampleEvent.save();

      const reloaded = await Booking.findById(booking._id);
      expect(reloaded.totalPrice).toBe(100);
    });

    it('does not store passwords or sensitive user data on Booking documents', async () => {
      const booking = await Booking.create({
        user: sampleUser._id,
        event: sampleEvent._id,
        tickets: 1,
        totalPrice: 50,
        password: 'LeakedPassword',
        userEmail: sampleUser.email,
      });

      const raw = await mongoose.connection.db
        .collection('bookings')
        .findOne({ _id: booking._id });

      expect(raw.password).toBeUndefined();
      expect(raw.userEmail).toBeUndefined();

      const populated = await Booking.findById(booking._id).populate('user');
      expect(populated.user.password).toBeUndefined();
      expect(populated.user.email).toBe(sampleUser.email);
    });
  });

  describe('Indexes', () => {
    it('defines indexes for user and event on the MongoDB collection', async () => {
      const indexes = await Booking.listIndexes();

      const userIndex = indexes.find((idx) => idx.key && idx.key.user === 1);
      expect(userIndex).toBeDefined();

      const eventIndex = indexes.find((idx) => idx.key && idx.key.event === 1);
      expect(eventIndex).toBeDefined();
    });
  });
});
