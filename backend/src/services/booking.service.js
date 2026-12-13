import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import User from '../models/User.js';
import { createHttpError } from '../utils/httpError.js';
import { parsePositiveWholeNumber } from '../utils/validation.js';

const MAX_TRANSACTION_ATTEMPTS = 3;
const TRANSACTION_TOPOLOGIES = new Set(['ReplicaSetWithPrimary', 'Sharded']);

export const transactionContext = {
  supportsTransactions() {
    const topologyType =
      mongoose.connection.client?.topology?.description?.type;
    return TRANSACTION_TOPOLOGIES.has(topologyType);
  },
};

function calculateTotalPrice(ticketPrice, tickets) {
  return Number((ticketPrice * tickets).toFixed(2));
}

function validateBookingPayload(payload) {
  if (
    payload &&
    typeof payload === 'object' &&
    !Array.isArray(payload) &&
    Object.hasOwn(payload, 'totalPrice')
  ) {
    throw createHttpError(
      'totalPrice cannot be submitted by client; it is calculated server-side',
      400
    );
  }

  return parsePositiveWholeNumber(payload, 'tickets');
}

function isTransientTransactionError(error) {
  return (
    error?.code === 112 ||
    error?.errorLabels?.includes('TransientTransactionError') ||
    Boolean(error?.hasErrorLabel?.('TransientTransactionError'))
  );
}

function isUnsupportedTransactionError(error) {
  return (
    error?.code === 20 ||
    /replica set|mongos/i.test(error?.message || '')
  );
}

async function resolveBookingFailure(eventId, now, session = null) {
  const query = Event.findById(eventId).select('dateTime availableSeats');
  if (session) {
    query.session(session);
  }

  const existingEvent = await query;

  if (!existingEvent) {
    return createHttpError('Event not found', 404);
  }

  if (existingEvent.dateTime.getTime() <= now.getTime()) {
    return createHttpError(
      'Cannot book tickets for past or already started events',
      400
    );
  }

  if (existingEvent.availableSeats === 0) {
    return createHttpError('Event is sold out (0 seats remaining)', 409);
  }

  return createHttpError(
    `Not enough available seats (${existingEvent.availableSeats} remaining)`,
    409
  );
}

async function reserveSeatsAtomically(eventId, tickets, now, session = null) {
  const options = session ? { new: true, session } : { new: true };
  const updatedEvent = await Event.findOneAndUpdate(
    {
      _id: eventId,
      dateTime: { $gt: now },
      availableSeats: { $gte: tickets },
    },
    {
      $inc: { availableSeats: -tickets },
    },
    options
  );

  if (!updatedEvent) {
    throw await resolveBookingFailure(eventId, now, session);
  }

  return updatedEvent;
}

async function createBookingRecord(
  { userId, event, tickets, now },
  session = null
) {
  const totalPrice = calculateTotalPrice(event.ticketPrice, tickets);
  const doc = {
    user: userId,
    event: event._id,
    tickets,
    totalPrice,
    bookedAt: now,
    status: 'confirmed',
  };

  if (session) {
    const [booking] = await Booking.create([doc], { session });
    return booking.toJSON();
  }

  const booking = await Booking.create(doc);
  return booking.toJSON();
}

async function rollbackReservedSeats(eventId, tickets) {
  try {
    await Event.updateOne(
      { _id: eventId },
      { $inc: { availableSeats: tickets } }
    );
  } catch (rollbackError) {
    console.error(
      `Failed to roll back ${tickets} seats for event ${eventId}:`,
      rollbackError.message
    );
  }
}

async function bookWithAtomicUpdate(userId, eventId, tickets, now) {
  const updatedEvent = await reserveSeatsAtomically(eventId, tickets, now);

  try {
    return await createBookingRecord({
      userId,
      event: updatedEvent,
      tickets,
      now,
    });
  } catch (error) {
    await rollbackReservedSeats(updatedEvent._id, tickets);
    throw error;
  }
}

async function safeAbortTransaction(session) {
  try {
    await session.abortTransaction();
  } catch {
    // Ignore abort errors if transaction was never started or already aborted
  }
}

async function bookWithTransaction(userId, eventId, tickets, now) {
  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const updatedEvent = await reserveSeatsAtomically(
        eventId,
        tickets,
        now,
        session
      );
      const booking = await createBookingRecord(
        { userId, event: updatedEvent, tickets, now },
        session
      );

      await session.commitTransaction();
      return booking;
    } catch (error) {
      await safeAbortTransaction(session);

      if (isUnsupportedTransactionError(error)) {
        return bookWithAtomicUpdate(userId, eventId, tickets, now);
      }

      if (isTransientTransactionError(error)) {
        if (attempt < MAX_TRANSACTION_ATTEMPTS) {
          continue;
        }
        throw createHttpError(
          'Booking conflict due to concurrent requests, please try again',
          409
        );
      }

      throw error;
    } finally {
      await session.endSession();
    }
  }
}

export async function bookEventTickets(userId, eventId, payload = {}) {
  if (!mongoose.isValidObjectId(userId)) {
    throw createHttpError('Invalid authentication token', 401);
  }

  if (!mongoose.isValidObjectId(eventId)) {
    throw createHttpError('Invalid event ID', 400);
  }

  const tickets = validateBookingPayload(payload);

  const userExists = await User.exists({ _id: userId });
  if (!userExists) {
    throw createHttpError('User not found', 401);
  }

  const now = new Date();

  if (transactionContext.supportsTransactions()) {
    return bookWithTransaction(userId, eventId, tickets, now);
  }

  return bookWithAtomicUpdate(userId, eventId, tickets, now);
}
