import mongoose from 'mongoose';

export const EVENT_CATEGORIES = ['concert', 'conference', 'sports', 'theatre'];

function isValidSeatCount(value) {
  return Number.isInteger(value);
}

function doesNotExceedTotalSeats(value) {
  let maxSeats = this.totalSeats;

  if (maxSeats === undefined && typeof this.getUpdate === 'function') {
    const update = this.getUpdate() || {};
    maxSeats = update.$set?.totalSeats ?? update.totalSeats;
  }

  if (typeof maxSeats !== 'number') {
    return true;
  }

  return value <= maxSeats;
}

const eventSchema = new mongoose.Schema(
  {
    eventCode: {
      type: String,
      required: [true, 'Event code is required'],
      unique: true,
      trim: true,
      uppercase: true,
      minlength: [2, 'Event code must be at least 2 characters'],
      maxlength: [50, 'Event code cannot exceed 50 characters'],
    },
    name: {
      type: String,
      required: [true, 'Event name is required'],
      trim: true,
      minlength: [2, 'Event name must be at least 2 characters'],
      maxlength: [200, 'Event name cannot exceed 200 characters'],
    },
    venue: {
      type: String,
      required: [true, 'Venue is required'],
      trim: true,
      minlength: [2, 'Venue must be at least 2 characters'],
      maxlength: [200, 'Venue cannot exceed 200 characters'],
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      lowercase: true,
      trim: true,
      enum: {
        values: EVENT_CATEGORIES,
        message: 'Category must be concert, conference, sports, or theatre',
      },
    },
    dateTime: {
      type: Date,
      required: [true, 'Event date and time is required'],
    },
    ticketPrice: {
      type: Number,
      required: [true, 'Ticket price is required'],
      min: [0, 'Ticket price cannot be negative'],
    },
    totalSeats: {
      type: Number,
      required: [true, 'Total seats is required'],
      min: [1, 'Total seats must be at least 1'],
      validate: {
        validator: isValidSeatCount,
        message: 'Total seats must be an integer',
      },
    },
    availableSeats: {
      type: Number,
      required: [true, 'Available seats is required'],
      min: [0, 'Available seats cannot be negative'],
      validate: [
        {
          validator: isValidSeatCount,
          message: 'Available seats must be an integer',
        },
        {
          validator: doesNotExceedTotalSeats,
          message: 'Available seats cannot exceed total seats',
        },
      ],
    },
  },
  {
    timestamps: true,
  }
);

eventSchema.index({ category: 1, dateTime: 1 });
eventSchema.index({ dateTime: 1 });
eventSchema.index({ name: 'text', venue: 'text' });

const Event = mongoose.model('Event', eventSchema);

export default Event;
