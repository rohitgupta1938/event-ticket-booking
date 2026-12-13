import { createHttpError } from './httpError.js';

const ISO_8601_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))$/;
const ISO_8601_DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function parsePositiveWholeNumber(payload, fieldName) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createHttpError(`Request body must contain ${fieldName}`, 400);
  }

  const value = payload[fieldName];
  if (value === undefined || value === null) {
    throw createHttpError(`${fieldName} field is required`, 400);
  }

  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw createHttpError(`${fieldName} must be a valid number`, 400);
  }

  if (!Number.isInteger(value) || value < 1) {
    throw createHttpError(
      `${fieldName} must be a whole number greater than or equal to 1`,
      400
    );
  }

  return value;
}

export function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isValidCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function parseIso8601Date(rawValue, { endOfDay = false } = {}) {
  if (!isNonEmptyString(rawValue)) {
    return null;
  }

  const value = rawValue.trim();

  const dateOnlyMatch = ISO_8601_DATE_ONLY_REGEX.exec(value);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);

    if (!isValidCalendarDate(year, month, day)) {
      return null;
    }

    return new Date(
      Date.UTC(
        year,
        month - 1,
        day,
        endOfDay ? 23 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 999 : 0
      )
    );
  }

  const dateTimeMatch = ISO_8601_WITH_TZ_REGEX.exec(value);
  if (!dateTimeMatch) {
    return null;
  }

  const year = Number(dateTimeMatch[1]);
  const month = Number(dateTimeMatch[2]);
  const day = Number(dateTimeMatch[3]);
  const hour = Number(dateTimeMatch[4]);
  const minute = Number(dateTimeMatch[5]);
  const second = dateTimeMatch[6] !== undefined ? Number(dateTimeMatch[6]) : 0;
  const tz = dateTimeMatch[7];

  if (
    !isValidCalendarDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }

  if (tz !== 'Z') {
    const [offsetHours, offsetMinutes] = tz.slice(1).split(':').map(Number);
    if (offsetHours > 23 || offsetMinutes > 59) {
      return null;
    }
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
