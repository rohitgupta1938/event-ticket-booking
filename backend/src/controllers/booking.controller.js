import { bookEventTickets } from '../services/booking.service.js';

export async function bookEvent(req, res, next) {
  try {
    const booking = await bookEventTickets(
      req.user?.id,
      req.params.id,
      req.body
    );

    res.status(201).json({
      status: 'success',
      message: 'Booking confirmed',
      booking,
    });
  } catch (error) {
    next(error);
  }
}
