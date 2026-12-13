import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import env from '../config/env.js';
import Event from '../models/Event.js';

const TEST_MONGO_URI =
  process.env.TEST_EVENTS_LIST_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_events_list_test';

function hoursFromNow(hours) {
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

function buildEvent(eventCode, name, hoursOffset) {
  return {
    eventCode,
    name,
    venue: 'Main Hall',
    category: 'concert',
    dateTime: hoursFromNow(hoursOffset),
    ticketPrice: 50,
    totalSeats: 100,
    availableSeats: 100,
  };
}

describe('GET /api/events', () => {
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

  it('returns only upcoming events, excludes past events, and supports unauthenticated users', async () => {
    await Event.create([
      buildEvent('EVT-PAST-1', 'Past Concert 1', -48),
      buildEvent('EVT-PAST-2', 'Past Concert 2', -1),
      buildEvent('EVT-UP-1', 'Upcoming Concert 1', 24),
      buildEvent('EVT-UP-2', 'Upcoming Concert 2', 48),
    ]);

    const response = await request(app).get('/api/events');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('success');
    expect(response.body.total).toBe(2);
    expect(response.body.events).toHaveLength(2);

    const codes = response.body.events.map((e) => e.eventCode);
    expect(codes).toEqual(['EVT-UP-1', 'EVT-UP-2']);
    expect(codes).not.toContain('EVT-PAST-1');
    expect(codes).not.toContain('EVT-PAST-2');
  });

  it('also supports authenticated users', async () => {
    await Event.create([buildEvent('EVT-AUTH-1', 'Upcoming Show', 12)]);

    const token = jwt.sign(
      { sub: new mongoose.Types.ObjectId().toString(), role: 'user' },
      env.jwtSecret,
      { expiresIn: '1h' }
    );

    const response = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.events).toHaveLength(1);
    expect(response.body.events[0].eventCode).toBe('EVT-AUTH-1');
  });

  it('sorts upcoming events by dateTime in ascending order', async () => {
    await Event.create([
      buildEvent('EVT-LATER', 'Later Event', 72),
      buildEvent('EVT-SOONEST', 'Soonest Event', 10),
      buildEvent('EVT-MIDDLE', 'Middle Event', 36),
    ]);

    const response = await request(app).get('/api/events');

    expect(response.status).toBe(200);
    const codes = response.body.events.map((e) => e.eventCode);
    expect(codes).toEqual(['EVT-SOONEST', 'EVT-MIDDLE', 'EVT-LATER']);

    const timestamps = response.body.events.map((e) =>
      new Date(e.dateTime).getTime()
    );
    expect(timestamps[0]).toBeLessThan(timestamps[1]);
    expect(timestamps[1]).toBeLessThan(timestamps[2]);
  });

  it('paginates upcoming events using page and limit query parameters and returns pagination info', async () => {
    await Event.create([
      buildEvent('EVT-PAST', 'Past Event', -10),
      buildEvent('EVT-1', 'Event 1', 10),
      buildEvent('EVT-2', 'Event 2', 20),
      buildEvent('EVT-3', 'Event 3', 30),
      buildEvent('EVT-4', 'Event 4', 40),
      buildEvent('EVT-5', 'Event 5', 50),
    ]);

    const page1 = await request(app).get('/api/events?page=1&limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.events.map((e) => e.eventCode)).toEqual([
      'EVT-1',
      'EVT-2',
    ]);
    expect(page1.body.total).toBe(5);
    expect(page1.body.pagination).toEqual({
      total: 5,
      page: 1,
      limit: 2,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: false,
    });

    const page2 = await request(app).get('/api/events?page=2&limit=2');
    expect(page2.status).toBe(200);
    expect(page2.body.events.map((e) => e.eventCode)).toEqual([
      'EVT-3',
      'EVT-4',
    ]);
    expect(page2.body.pagination).toEqual({
      total: 5,
      page: 2,
      limit: 2,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true,
    });

    const page3 = await request(app).get('/api/events?page=3&limit=2');
    expect(page3.status).toBe(200);
    expect(page3.body.events.map((e) => e.eventCode)).toEqual(['EVT-5']);
    expect(page3.body.pagination).toEqual({
      total: 5,
      page: 3,
      limit: 2,
      totalPages: 3,
      hasNextPage: false,
      hasPrevPage: true,
    });
  });

  it('returns empty events list with accurate pagination when no upcoming events exist or page exceeds totalPages', async () => {
    const emptyRes = await request(app).get('/api/events?page=1&limit=5');
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.events).toEqual([]);
    expect(emptyRes.body.total).toBe(0);
    expect(emptyRes.body.pagination).toEqual({
      total: 0,
      page: 1,
      limit: 5,
      totalPages: 0,
      hasNextPage: false,
      hasPrevPage: false,
    });
  });

  it('returns 400 when page or limit query parameters are invalid', async () => {
    const invalidPage = await request(app).get('/api/events?page=0&limit=5');
    expect(invalidPage.status).toBe(400);
    expect(invalidPage.body.status).toBe('error');

    const invalidLimit = await request(app).get('/api/events?page=1&limit=-2');
    expect(invalidLimit.status).toBe(400);
    expect(invalidLimit.body.status).toBe('error');
  });
});
