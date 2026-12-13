import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import env from '../config/env.js';
import User, {
  EMAIL_REGEX,
  MIN_PASSWORD_LENGTH,
} from '../models/User.js';
import { createHttpError } from '../utils/httpError.js';

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateRegistrationInput({ name, email, password }) {
  if (
    !isNonEmptyString(name) ||
    !isNonEmptyString(email) ||
    !isNonEmptyString(password)
  ) {
    throw createHttpError('Name, email, and password are required', 400);
  }

  const trimmedName = name.trim();
  const normalizedEmail = email.trim().toLowerCase();

  if (trimmedName.length < 2) {
    throw createHttpError('Name must be at least 2 characters', 400);
  }

  if (!EMAIL_REGEX.test(normalizedEmail)) {
    throw createHttpError('Please provide a valid email address', 400);
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    throw createHttpError(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`,
      400
    );
  }

  return {
    name: trimmedName,
    email: normalizedEmail,
    password,
  };
}

function validateLoginInput({ email, password }) {
  if (!isNonEmptyString(email) || typeof password !== 'string' || !password) {
    throw createHttpError('Email and password are required', 400);
  }

  return {
    email: email.trim().toLowerCase(),
    password,
  };
}

function signAuthToken(user) {
  if (!env.jwtSecret) {
    throw createHttpError('JWT_SECRET is not configured', 500);
  }

  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

export async function registerUser(payload = {}) {
  const { name, email, password } = validateRegistrationInput(payload);

  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw createHttpError('Email is already registered', 409);
  }

  const user = await User.registerPublic({ name, email, password });
  return user.toJSON();
}

export async function loginUser(payload = {}) {
  const { email, password } = validateLoginInput(payload);

  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    throw createHttpError('Invalid email or password', 401);
  }

  const token = signAuthToken(user);

  return {
    token,
    user: user.toJSON(),
  };
}

export async function getCurrentUser(userId) {
  if (!mongoose.isValidObjectId(userId)) {
    throw createHttpError('Invalid authentication token', 401);
  }

  const user = await User.findById(userId).select('_id name email role');
  if (!user) {
    throw createHttpError('User not found', 401);
  }

  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}
