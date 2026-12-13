import {
  addEventSeats,
  createEvent,
  deleteEvent,
  listUpcomingEvents,
  searchEvents,
  updateEvent,
} from '../services/event.service.js';

export async function create(req, res, next) {
  try {
    const event = await createEvent(req.body);

    res.status(201).json({
      status: 'success',
      message: 'Event created successfully',
      event,
    });
  } catch (error) {
    next(error);
  }
}

export async function list(req, res, next) {
  try {
    const result = await listUpcomingEvents(req.query);

    res.status(200).json({
      status: 'success',
      ...result,
    });
  } catch (error) {
    next(error);
  }
}

export async function search(req, res, next) {
  try {
    const result = await searchEvents(req.query);

    res.status(200).json({
      status: 'success',
      ...result,
    });
  } catch (error) {
    next(error);
  }
}

export async function update(req, res, next) {
  try {
    const event = await updateEvent(req.params.id, req.body);

    res.status(200).json({
      status: 'success',
      message: 'Event updated successfully',
      event,
    });
  } catch (error) {
    next(error);
  }
}

export async function remove(req, res, next) {
  try {
    const { deletedEventId } = await deleteEvent(req.params.id);

    res.status(200).json({
      status: 'success',
      message: 'Event deleted successfully',
      deletedEventId,
    });
  } catch (error) {
    next(error);
  }
}

export async function addSeats(req, res, next) {
  try {
    const event = await addEventSeats(req.params.id, req.body);

    res.status(200).json({
      status: 'success',
      message: 'Seats added successfully',
      event,
    });
  } catch (error) {
    next(error);
  }
}
