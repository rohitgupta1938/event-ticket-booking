import mongoose from 'mongoose';
import Event, { EVENT_CATEGORIES } from '../models/Event.js';
import { createHttpError } from '../utils/httpError.js';
import { isNonEmptyString } from '../utils/validation.js';

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

const ALLOWED_UPDATE_FIELDS = new Set([
  'eventCode',
  'name',
  'venue',
  'category',
  'dateTime',
  'ticketPrice',
  'totalSeats',
  'availableSeats',
]);

function parseTrimmedString(value, fieldName) {
  if (!isNonEmptyString(value)) {
    throw createHttpError(`${fieldName} must be a non-empty string`, 400);
  }
  return value.trim();
}

function validateCategory(category) {
  const normalized = parseTrimmedString(category, 'category').toLowerCase();
  if (!EVENT_CATEGORIES.includes(normalized)) {
    throw createHttpError(
      `Category must be one of: ${EVENT_CATEGORIES.join(', ')}`,
      400
    );
  }
  return normalized;
}

function parseFutureDate(dateTime) {
  if (dateTime === undefined || dateTime === null || dateTime === '') {
    throw createHttpError('Please provide a valid event dateTime', 400);
  }

  const parsedDate = new Date(dateTime);
  if (Number.isNaN(parsedDate.getTime())) {
    throw createHttpError('Please provide a valid event dateTime', 400);
  }
  if (parsedDate.getTime() <= Date.now()) {
    throw createHttpError('Event dateTime must be in the future', 400);
  }

  return parsedDate;
}

function validateTicketPrice(ticketPrice) {
  if (
    typeof ticketPrice !== 'number' ||
    !Number.isFinite(ticketPrice) ||
    ticketPrice < 0
  ) {
    throw createHttpError('ticketPrice must be a number of 0 or greater', 400);
  }
  return ticketPrice;
}

function validateTotalSeats(totalSeats) {
  if (!Number.isInteger(totalSeats) || totalSeats < 1) {
    throw createHttpError('totalSeats must be an integer of at least 1', 400);
  }
  return totalSeats;
}

function validateAvailableSeats(availableSeats) {
  if (!Number.isInteger(availableSeats) || availableSeats < 0) {
    throw createHttpError(
      'availableSeats must be a non-negative integer',
      400
    );
  }
  return availableSeats;
}

function validateCreateEventInput({
  eventCode,
  name,
  venue,
  category,
  dateTime,
  ticketPrice,
  totalSeats,
}) {
  if (
    !isNonEmptyString(eventCode) ||
    !isNonEmptyString(name) ||
    !isNonEmptyString(venue) ||
    !isNonEmptyString(category) ||
    dateTime === undefined ||
    dateTime === null ||
    dateTime === '' ||
    ticketPrice === undefined ||
    ticketPrice === null ||
    totalSeats === undefined ||
    totalSeats === null
  ) {
    throw createHttpError(
      'eventCode, name, venue, category, dateTime, ticketPrice, and totalSeats are required',
      400
    );
  }

  return {
    eventCode: parseTrimmedString(eventCode, 'eventCode').toUpperCase(),
    name: parseTrimmedString(name, 'name'),
    venue: parseTrimmedString(venue, 'venue'),
    category: validateCategory(category),
    dateTime: parseFutureDate(dateTime),
    ticketPrice: validateTicketPrice(ticketPrice),
    totalSeats: validateTotalSeats(totalSeats),
  };
}

function parsePositiveInteger(value, defaultValue, fieldName) {
  if (value === undefined || value === '') {
    return defaultValue;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw createHttpError(`${fieldName} must be a positive integer`, 400);
  }

  return parsed;
}

const UPDATE_FIELD_PARSERS = {
  eventCode: (value) => parseTrimmedString(value, 'eventCode').toUpperCase(),
  name: (value) => parseTrimmedString(value, 'name'),
  venue: (value) => parseTrimmedString(value, 'venue'),
  category: validateCategory,
  dateTime: parseFutureDate,
  ticketPrice: validateTicketPrice,
  totalSeats: validateTotalSeats,
  availableSeats: validateAvailableSeats,
};

function buildEventUpdates(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createHttpError('Invalid update payload', 400);
  }

  const keys = Object.keys(payload);
  if (keys.length === 0) {
    throw createHttpError(
      'Please provide at least one valid field to update',
      400
    );
  }

  const disallowed = keys.filter((key) => !ALLOWED_UPDATE_FIELDS.has(key));
  if (disallowed.length > 0) {
    throw createHttpError(
      `Invalid update field(s): ${disallowed.join(', ')}`,
      400
    );
  }

  const updates = {};
  for (const key of keys) {
    if (payload[key] !== undefined) {
      updates[key] = UPDATE_FIELD_PARSERS[key](payload[key]);
    }
  }

  return updates;
}

export async function createEvent(payload = {}) {
  const validated = validateCreateEventInput(payload);

  const existing = await Event.findOne({ eventCode: validated.eventCode });
  if (existing) {
    throw createHttpError('Event code already exists', 409);
  }

  const event = await Event.create({
    ...validated,
    availableSeats: validated.totalSeats,
  });

  return event.toJSON();
}

export async function listUpcomingEvents(query = {}) {
  const page = parsePositiveInteger(query.page, DEFAULT_PAGE, 'page');
  const requestedLimit = parsePositiveInteger(
    query.limit,
    DEFAULT_LIMIT,
    'limit'
  );
  const limit = Math.min(requestedLimit, MAX_LIMIT);
  const skip = (page - 1) * limit;

  const filter = { dateTime: { $gt: new Date() } };

  const [events, total] = await Promise.all([
    Event.find(filter).sort({ dateTime: 1, _id: 1 }).skip(skip).limit(limit),
    Event.countDocuments(filter),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    events: events.map((event) => event.toJSON()),
    total,
    pagination: {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1 && total > 0,
    },
  };
}

async function findEventByIdOrThrow(eventId) {
  if (!mongoose.isValidObjectId(eventId)) {
    throw createHttpError('Invalid event ID', 400);
  }

  const event = await Event.findById(eventId);
  if (!event) {
    throw createHttpError('Event not found', 404);
  }

  return event;
}

async function hasConfirmedBookings(event) {
  if (event.availableSeats < event.totalSeats) {
    return true;
  }

  if (mongoose.models.Booking) {
    const existing = await mongoose.models.Booking.exists({
      event: event._id,
      status: 'confirmed',
    });
    return Boolean(existing);
  }

  const bookingsCollection = mongoose.connection.db?.collection('bookings');
  if (!bookingsCollection) {
    return false;
  }

  const existing = await bookingsCollection.findOne(
    { event: event._id, status: 'confirmed' },
    { projection: { _id: 1 } }
  );
  return Boolean(existing);
}

export async function updateEvent(eventId, payload = {}) {
  const event = await findEventByIdOrThrow(eventId);
  const updates = buildEventUpdates(payload);

  if (updates.eventCode && updates.eventCode !== event.eventCode) {
    const duplicate = await Event.findOne({
      eventCode: updates.eventCode,
      _id: { $ne: eventId },
    });
    if (duplicate) {
      throw createHttpError('Event code already exists', 409);
    }
  }

  const bookedSeats = event.totalSeats - event.availableSeats;
  const targetTotalSeats = updates.totalSeats ?? event.totalSeats;

  if (updates.totalSeats !== undefined && updates.totalSeats < bookedSeats) {
    throw createHttpError(
      `totalSeats cannot be less than already booked seats (${bookedSeats})`,
      400
    );
  }

  if (updates.availableSeats !== undefined) {
    if (updates.availableSeats > targetTotalSeats) {
      throw createHttpError('availableSeats cannot exceed totalSeats', 400);
    }
  } else if (updates.totalSeats !== undefined) {
    updates.availableSeats = targetTotalSeats - bookedSeats;
  }

  Object.assign(event, updates);
  await event.save();

  return event.toJSON();
}

export async function deleteEvent(eventId) {
  const event = await findEventByIdOrThrow(eventId);

  if (await hasConfirmedBookings(event)) {
    throw createHttpError(
      'Cannot delete event with confirmed bookings',
      409
    );
  }

  await event.deleteOne();

  return {
    deletedEventId: event._id.toString(),
  };
}
