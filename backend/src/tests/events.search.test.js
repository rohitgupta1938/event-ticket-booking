import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import Event from '../models/Event.js';

const TEST_MONGO_URI =
  process.env.TEST_EVENTS_SEARCH_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_events_search_test';

function hoursFromNow(hours) {
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

function buildEvent(
  eventCode,
  name,
  hoursOffset,
  venue = 'Grand Hall',
  category = 'concert',
  ticketPrice = 45
) {
  return {
    eventCode,
    name,
    venue,
    category,
    dateTime: hoursFromNow(hoursOffset),
    ticketPrice,
    totalSeats: 100,
    availableSeats: 100,
  };
}

describe('GET /api/events/search', () => {
  beforeAll(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await Event.init();
  });

  beforeEach(async () => {
    await Event.deleteMany({});
    await Event.create([
      buildEvent('EVT-PAST-CONCERT', 'Past Rock Concert', -24, 'Delhi Arena', 'concert', 20),
      buildEvent('EVT-LATER-CONCERT', 'Jazz Concert Night', 72, 'Delhi Arena', 'concert', 90),
      buildEvent(
        'EVT-SOON-CONCERT',
        'Summer Rock Concert',
        24,
        'New Delhi Stadium',
        'concert',
        50
      ),
      buildEvent(
        'EVT-TECH-CONF',
        'Global Tech Conference',
        36,
        'Bengaluru Expo',
        'conference',
        120
      ),
      buildEvent(
        'EVT-SPORTS-DELHI',
        'Delhi Rock Marathon',
        40,
        'Delhi Stadium',
        'sports',
        0
      ),
      buildEvent(
        'EVT-THEATRE-DELHI',
        'Classic Drama Night',
        60,
        'Delhi Playhouse',
        'theatre',
        30
      ),
      buildEvent('EVT-SPECIAL', 'C++ & Rock (Live)', 48, 'Delhi Tech Park', 'concert', 75),
    ]);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Name search', () => {
    it('searches upcoming events by name with case-insensitive partial matching sorted by dateTime ascending', async () => {
      const response = await request(app).get('/api/events/search?name=concert');

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('success');
      expect(response.body.events).toHaveLength(2);
      expect(response.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
        'EVT-LATER-CONCERT',
      ]);

      const uppercasePartial = await request(app).get(
        '/api/events/search?name=ROCK'
      );
      expect(uppercasePartial.status).toBe(200);
      expect(uppercasePartial.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
        'EVT-SPORTS-DELHI',
        'EVT-SPECIAL',
      ]);
    });

    it('excludes past events even when their name matches', async () => {
      const response = await request(app).get('/api/events/search?name=Past');

      expect(response.status).toBe(200);
      expect(response.body.events).toEqual([]);
    });

    it('safely handles regex special characters in the name query', async () => {
      const response = await request(app).get(
        '/api/events/search?name=' + encodeURIComponent('C++ & Rock (Live)')
      );

      expect(response.status).toBe(200);
      expect(response.body.events).toHaveLength(1);
      expect(response.body.events[0].eventCode).toBe('EVT-SPECIAL');
    });
  });

  describe('Venue search & combined filters', () => {
    it('matches upcoming events by venue (case-insensitive) and excludes past events', async () => {
      const response = await request(app).get('/api/events/search?venue=delhi');

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('success');
      expect(response.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
        'EVT-SPORTS-DELHI',
        'EVT-SPECIAL',
        'EVT-THEATRE-DELHI',
        'EVT-LATER-CONCERT',
      ]);
    });

    it('supports partial matching on venue', async () => {
      const response = await request(app).get('/api/events/search?venue=del');

      expect(response.status).toBe(200);
      expect(response.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
        'EVT-SPORTS-DELHI',
        'EVT-SPECIAL',
        'EVT-THEATRE-DELHI',
        'EVT-LATER-CONCERT',
      ]);
    });

    it('supports combining name and venue filters together', async () => {
      const response = await request(app).get(
        '/api/events/search?name=rock&venue=delhi'
      );

      expect(response.status).toBe(200);
      expect(response.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
        'EVT-SPORTS-DELHI',
        'EVT-SPECIAL',
      ]);
    });

    it('returns an empty array when no upcoming events match venue or combined filters', async () => {
      const noVenueMatch = await request(app).get(
        '/api/events/search?venue=Mumbai'
      );
      expect(noVenueMatch.status).toBe(200);
      expect(noVenueMatch.body.events).toEqual([]);
      expect(noVenueMatch.body.total).toBe(0);

      const noCombinedMatch = await request(app).get(
        '/api/events/search?name=Tech&venue=Delhi'
      );
      expect(noCombinedMatch.status).toBe(200);
      expect(noCombinedMatch.body.events).toEqual([]);
      expect(noCombinedMatch.body.total).toBe(0);
    });
  });

  describe('Category search & validation', () => {
    it('filters upcoming events by valid category (case-insensitive)', async () => {
      const conferenceRes = await request(app).get(
        '/api/events/search?category=conference'
      );
      expect(conferenceRes.status).toBe(200);
      expect(conferenceRes.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-TECH-CONF',
      ]);

      const concertRes = await request(app).get(
        '/api/events/search?category=CONCERT'
      );
      expect(concertRes.status).toBe(200);
      expect(concertRes.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
        'EVT-SPECIAL',
        'EVT-LATER-CONCERT',
      ]);

      const theatreRes = await request(app).get(
        '/api/events/search?category=theatre'
      );
      expect(theatreRes.status).toBe(200);
      expect(theatreRes.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-THEATRE-DELHI',
      ]);
    });

    it('supports combining category with name and venue filters', async () => {
      const concertRockDelhi = await request(app).get(
        '/api/events/search?name=rock&venue=delhi&category=concert'
      );
      expect(concertRockDelhi.status).toBe(200);
      expect(concertRockDelhi.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
        'EVT-SPECIAL',
      ]);

      const sportsRockDelhi = await request(app).get(
        '/api/events/search?name=rock&venue=delhi&category=sports'
      );
      expect(sportsRockDelhi.status).toBe(200);
      expect(sportsRockDelhi.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SPORTS-DELHI',
      ]);
    });

    it('returns 400 with a clear validation error for invalid category values', async () => {
      const response = await request(app).get(
        '/api/events/search?category=festival'
      );

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/concert, conference, sports, theatre/i);
    });
  });

  describe('Date range search & timezone consistency', () => {
    it('filters upcoming events inclusively within startDate and endDate', async () => {
      const start = hoursFromNow(35).toISOString();
      const end = hoursFromNow(61).toISOString();

      const response = await request(app).get(
        `/api/events/search?startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}`
      );

      expect(response.status).toBe(200);
      expect(response.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-TECH-CONF',
        'EVT-SPORTS-DELHI',
        'EVT-SPECIAL',
        'EVT-THEATRE-DELHI',
      ]);
    });

    it('supports startDate only, endDate only, and excludes past events even when startDate is in the past', async () => {
      const pastStart = hoursFromNow(-72).toISOString();
      const midEnd = hoursFromNow(38).toISOString();

      const withPastStart = await request(app).get(
        `/api/events/search?startDate=${encodeURIComponent(pastStart)}&endDate=${encodeURIComponent(midEnd)}`
      );

      expect(withPastStart.status).toBe(200);
      expect(withPastStart.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
        'EVT-TECH-CONF',
      ]);

      const startOnly = await request(app).get(
        `/api/events/search?startDate=${encodeURIComponent(hoursFromNow(55).toISOString())}`
      );
      expect(startOnly.status).toBe(200);
      expect(startOnly.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-THEATRE-DELHI',
        'EVT-LATER-CONCERT',
      ]);
    });

    it('handles timezone offsets consistently using ISO 8601 dates', async () => {
      const utcInstant = new Date('2027-06-15T10:00:00.000Z');
      await Event.create(
        buildEvent('EVT-TZ-TEST', 'Timezone Concert', 100, 'Delhi Arena')
      );
      await Event.updateOne(
        { eventCode: 'EVT-TZ-TEST' },
        { $set: { dateTime: utcInstant } }
      );

      // 2027-06-15T15:30:00+05:30 is the exact same instant as 2027-06-15T10:00:00.000Z
      const response = await request(app).get(
        '/api/events/search?startDate=' +
          encodeURIComponent('2027-06-15T15:30:00+05:30') +
          '&endDate=' +
          encodeURIComponent('2027-06-15T06:00:00-04:00')
      );

      expect(response.status).toBe(200);
      expect(response.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-TZ-TEST',
      ]);

      // Date-only YYYY-MM-DD covers the full UTC day
      const dateOnlyRes = await request(app).get(
        '/api/events/search?startDate=2027-06-15&endDate=2027-06-15'
      );
      expect(dateOnlyRes.status).toBe(200);
      expect(dateOnlyRes.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-TZ-TEST',
      ]);
    });

    it('supports combining date filters with name, venue, category, and pagination', async () => {
      const start = hoursFromNow(20).toISOString();
      const end = hoursFromNow(65).toISOString();

      const response = await request(app).get(
        `/api/events/search?name=rock&venue=delhi&category=concert&startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}&page=1&limit=1`
      );

      expect(response.status).toBe(200);
      expect(response.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
      ]);
      expect(response.body.total).toBe(2);
      expect(response.body.pagination).toEqual({
        total: 2,
        page: 1,
        limit: 1,
        totalPages: 2,
        hasNextPage: true,
        hasPrevPage: false,
      });
    });

    it('returns 400 for invalid date formats or ambiguous non-ISO dates', async () => {
      for (const badQuery of [
        'startDate=not-a-date',
        'endDate=2026-02-30',
        'startDate=12/25/2026',
        'startDate=2026-12-20T10:00:00',
      ]) {
        const res = await request(app).get(`/api/events/search?${badQuery}`);
        expect(res.status).toBe(400);
        expect(res.body.status).toBe('error');
        expect(res.body.message).toMatch(/ISO 8601|date/i);
      }
    });

    it('returns 400 when startDate is greater than endDate', async () => {
      const response = await request(app).get(
        '/api/events/search?startDate=' +
          encodeURIComponent('2027-06-15T12:00:00Z') +
          '&endDate=' +
          encodeURIComponent('2027-06-15T15:00:00+05:30') // 09:30:00Z
      );

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/startDate.*endDate/i);
    });
  });

  describe('Ticket price filtering', () => {
    it('filters upcoming events inclusively within minPrice and maxPrice', async () => {
      const response = await request(app).get(
        '/api/events/search?minPrice=30&maxPrice=75'
      );

      expect(response.status).toBe(200);
      expect(response.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
        'EVT-SPECIAL',
        'EVT-THEATRE-DELHI',
      ]);
    });

    it('supports minPrice-only and maxPrice-only filtering including 0 for free events', async () => {
      const minOnly = await request(app).get(
        '/api/events/search?minPrice=80'
      );
      expect(minOnly.status).toBe(200);
      expect(minOnly.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-TECH-CONF',
        'EVT-LATER-CONCERT',
      ]);

      const maxOnly = await request(app).get(
        '/api/events/search?maxPrice=40'
      );
      expect(maxOnly.status).toBe(200);
      expect(maxOnly.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SPORTS-DELHI',
        'EVT-THEATRE-DELHI',
      ]);

      const freeOnly = await request(app).get(
        '/api/events/search?minPrice=0&maxPrice=0'
      );
      expect(freeOnly.status).toBe(200);
      expect(freeOnly.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SPORTS-DELHI',
      ]);
    });

    it('combines price filters with name, venue, category, date range, and pagination', async () => {
      const start = hoursFromNow(20).toISOString();
      const end = hoursFromNow(80).toISOString();

      const response = await request(app).get(
        `/api/events/search?name=rock&venue=delhi&category=concert&startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}&minPrice=40&maxPrice=60&page=1&limit=5`
      );

      expect(response.status).toBe(200);
      expect(response.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
      ]);
      expect(response.body.total).toBe(1);
    });

    it('returns 400 for negative or non-numeric price parameters', async () => {
      for (const badQuery of [
        'minPrice=-1',
        'maxPrice=-50',
        'minPrice=abc',
        'maxPrice=NaN',
      ]) {
        const res = await request(app).get(`/api/events/search?${badQuery}`);
        expect(res.status).toBe(400);
        expect(res.body.status).toBe('error');
      }
    });

    it('returns 400 when minPrice is greater than maxPrice', async () => {
      const response = await request(app).get(
        '/api/events/search?minPrice=100&maxPrice=50'
      );

      expect(response.status).toBe(400);
      expect(response.body.status).toBe('error');
      expect(response.body.message).toMatch(/minPrice.*maxPrice/i);
    });
  });

  describe('Pagination & Sorting', () => {
    it('preserves pagination and ascending dateTime sorting on search results', async () => {
      const page1 = await request(app).get(
        '/api/events/search?venue=Delhi&category=concert&page=1&limit=2'
      );

      expect(page1.status).toBe(200);
      expect(page1.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
        'EVT-SPECIAL',
      ]);
      expect(page1.body.total).toBe(3);
      expect(page1.body.pagination).toEqual({
        total: 3,
        page: 1,
        limit: 2,
        totalPages: 2,
        hasNextPage: true,
        hasPrevPage: false,
      });

      const page2 = await request(app).get(
        '/api/events/search?venue=Delhi&category=concert&page=2&limit=2'
      );

      expect(page2.status).toBe(200);
      expect(page2.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-LATER-CONCERT',
      ]);
      expect(page2.body.pagination).toEqual({
        total: 3,
        page: 2,
        limit: 2,
        totalPages: 2,
        hasNextPage: false,
        hasPrevPage: true,
      });
    });

    it('returns 400 for invalid pagination query parameters', async () => {
      for (const badQuery of [
        'venue=Delhi&page=0',
        'venue=Delhi&page=-1',
        'venue=Delhi&page=abc',
        'venue=Delhi&limit=0',
        'venue=Delhi&limit=abc',
      ]) {
        const response = await request(app).get(
          `/api/events/search?${badQuery}`
        );
        expect(response.status).toBe(400);
        expect(response.body.status).toBe('error');
      }
    });
  });

  describe('Combined filters, empty results & query parameter safety', () => {
    it('supports all filters together across multiple pages sorted by dateTime ascending', async () => {
      const start = hoursFromNow(20).toISOString();
      const end = hoursFromNow(80).toISOString();

      const page1 = await request(app).get(
        `/api/events/search?name=rock&venue=delhi&category=concert&startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}&minPrice=40&maxPrice=80&page=1&limit=1`
      );

      expect(page1.status).toBe(200);
      expect(page1.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SOON-CONCERT',
      ]);
      expect(page1.body.total).toBe(2);
      expect(page1.body.pagination).toEqual({
        total: 2,
        page: 1,
        limit: 1,
        totalPages: 2,
        hasNextPage: true,
        hasPrevPage: false,
      });

      const page2 = await request(app).get(
        `/api/events/search?name=rock&venue=delhi&category=concert&startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}&minPrice=40&maxPrice=80&page=2&limit=1`
      );

      expect(page2.status).toBe(200);
      expect(page2.body.events.map((e) => e.eventCode)).toEqual([
        'EVT-SPECIAL',
      ]);
      expect(page2.body.pagination.page).toBe(2);
      expect(page2.body.pagination.totalPages).toBe(2);
    });

    it('returns empty events array and zeroed pagination when combined filters match nothing', async () => {
      const response = await request(app).get(
        '/api/events/search?name=rock&venue=Bengaluru&category=theatre&minPrice=10&maxPrice=20&page=1&limit=5'
      );

      expect(response.status).toBe(200);
      expect(response.body.events).toEqual([]);
      expect(response.body.total).toBe(0);
      expect(response.body.pagination).toEqual({
        total: 0,
        page: 1,
        limit: 5,
        totalPages: 0,
        hasNextPage: false,
        hasPrevPage: false,
      });
    });

    it('returns 400 for unknown or non-string/operator-injected query parameters', async () => {
      for (const badQuery of [
        'unknownParam=value',
        'sort=desc',
        'name[$ne]=hack',
        'category=concert&category=sports',
      ]) {
        const response = await request(app).get(
          `/api/events/search?${badQuery}`
        );
        expect(response.status).toBe(400);
        expect(response.body.status).toBe('error');
      }
    });
  });
});
