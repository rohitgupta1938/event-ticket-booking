import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';
import Event from '../models/Event.js';

const TEST_MONGO_URI =
  process.env.TEST_EVENT_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_event_model_test';

function buildValidEventData(overrides = {}) {
  return {
    eventCode: 'EVT-2026-001',
    name: 'Rock Night Live',
    venue: 'Grand Arena',
    category: 'concert',
    dateTime: new Date('2026-12-30T19:00:00.000Z'),
    ticketPrice: 49.99,
    totalSeats: 100,
    availableSeats: 100,
    ...overrides,
  };
}

describe('Event Model', () => {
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

  describe('Schema & Validation', () => {
    it('creates a valid event with timestamps and trimmed/normalized fields', async () => {
      const event = await Event.create(
        buildValidEventData({
          eventCode: '  evt-2026-001  ',
          name: '  Tech Summit 2026  ',
          venue: '  Convention Center  ',
          category: 'CONFERENCE',
          ticketPrice: 0,
        })
      );

      expect(event._id).toBeDefined();
      expect(event.eventCode).toBe('EVT-2026-001');
      expect(event.name).toBe('Tech Summit 2026');
      expect(event.venue).toBe('Convention Center');
      expect(event.category).toBe('conference');
      expect(event.ticketPrice).toBe(0);
      expect(event.totalSeats).toBe(100);
      expect(event.availableSeats).toBe(100);
      expect(event.createdAt).toBeInstanceOf(Date);
      expect(event.updatedAt).toBeInstanceOf(Date);
    });

    it('requires eventCode, name, venue, category, dateTime, ticketPrice, totalSeats, and availableSeats', () => {
      const event = new Event({});
      const error = event.validateSync();

      expect(error).toBeDefined();
      expect(error.errors.eventCode).toBeDefined();
      expect(error.errors.name).toBeDefined();
      expect(error.errors.venue).toBeDefined();
      expect(error.errors.category).toBeDefined();
      expect(error.errors.dateTime).toBeDefined();
      expect(error.errors.ticketPrice).toBeDefined();
      expect(error.errors.totalSeats).toBeDefined();
      expect(error.errors.availableSeats).toBeDefined();
    });

    it('rejects unsupported category values', () => {
      const event = new Event(buildValidEventData({ category: 'webinar' }));
      const error = event.validateSync();

      expect(error).toBeDefined();
      expect(error.errors.category).toBeDefined();
    });

    it('accepts all supported categories: concert, conference, sports, theatre', () => {
      for (const category of ['concert', 'conference', 'sports', 'theatre']) {
        const event = new Event(buildValidEventData({ category }));
        const error = event.validateSync();
        expect(error).toBeUndefined();
      }
    });

    it('rejects negative ticketPrice, totalSeats < 1, negative availableSeats, and non-integer seats', () => {
      const invalidPrice = new Event(buildValidEventData({ ticketPrice: -5 }));
      expect(invalidPrice.validateSync().errors.ticketPrice).toBeDefined();

      const zeroTotalSeats = new Event(
        buildValidEventData({ totalSeats: 0, availableSeats: 0 })
      );
      expect(zeroTotalSeats.validateSync().errors.totalSeats).toBeDefined();

      const negativeAvailable = new Event(
        buildValidEventData({ availableSeats: -1 })
      );
      expect(
        negativeAvailable.validateSync().errors.availableSeats
      ).toBeDefined();

      const fractionalSeats = new Event(
        buildValidEventData({ totalSeats: 10.5, availableSeats: 5.5 })
      );
      const fractionalErr = fractionalSeats.validateSync();
      expect(fractionalErr.errors.totalSeats).toBeDefined();
      expect(fractionalErr.errors.availableSeats).toBeDefined();
    });

    it('rejects availableSeats exceeding totalSeats', () => {
      const event = new Event(
        buildValidEventData({ totalSeats: 50, availableSeats: 51 })
      );
      const error = event.validateSync();

      expect(error).toBeDefined();
      expect(error.errors.availableSeats).toBeDefined();
      expect(error.errors.availableSeats.message).toMatch(/exceed/i);
    });

    it('allows availableSeats to equal 0 (sold out) or totalSeats', () => {
      const soldOut = new Event(
        buildValidEventData({ totalSeats: 50, availableSeats: 0 })
      );
      expect(soldOut.validateSync()).toBeUndefined();

      const fullAvailable = new Event(
        buildValidEventData({ totalSeats: 50, availableSeats: 50 })
      );
      expect(fullAvailable.validateSync()).toBeUndefined();
    });
  });

  describe('Indexes & Uniqueness', () => {
    it('enforces unique eventCode in MongoDB', async () => {
      await Event.create(buildValidEventData({ eventCode: 'EVT-UNIQUE-1' }));

      await expect(
        Event.create(buildValidEventData({ eventCode: 'evt-unique-1' }))
      ).rejects.toMatchObject({ code: 11000 });
    });

    it('defines unique eventCode and search indexes on MongoDB collection', async () => {
      const indexes = await Event.listIndexes();

      const eventCodeIndex = indexes.find(
        (idx) => idx.key && idx.key.eventCode === 1
      );
      expect(eventCodeIndex).toBeDefined();
      expect(eventCodeIndex.unique).toBe(true);

      const categoryDateIndex = indexes.find(
        (idx) => idx.key && idx.key.category === 1 && idx.key.dateTime === 1
      );
      expect(categoryDateIndex).toBeDefined();

      const dateIndex = indexes.find(
        (idx) => idx.key && idx.key.dateTime === 1 && !idx.key.category
      );
      expect(dateIndex).toBeDefined();

      const textIndex = indexes.find(
        (idx) => idx.key && idx.key._fts === 'text'
      );
      expect(textIndex).toBeDefined();
      expect(textIndex.weights).toMatchObject({ name: 1, venue: 1 });
    });
  });
});
