import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';
import User from '../models/User.js';

const TEST_MONGO_URI =
  process.env.TEST_MONGO_URI ||
  'mongodb://127.0.0.1:27017/event_ticket_booking_test';

describe('User Model', () => {
  beforeAll(async () => {
    await mongoose.connect(TEST_MONGO_URI);
    await User.init();
  });

  beforeEach(async () => {
    await User.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('Schema & Validation', () => {
    it('creates a valid user with default role "user" and timestamps', async () => {
      const user = await User.create({
        name: '  Alice Johnson  ',
        email: 'ALICE@EXAMPLE.COM',
        password: 'StrongPassword123',
      });

      expect(user._id).toBeDefined();
      expect(user.name).toBe('Alice Johnson');
      expect(user.email).toBe('alice@example.com');
      expect(user.role).toBe('user');
      expect(user.createdAt).toBeInstanceOf(Date);
      expect(user.updatedAt).toBeInstanceOf(Date);
    });

    it('requires name, email, and password', async () => {
      const user = new User({});
      const error = user.validateSync();

      expect(error).toBeDefined();
      expect(error.errors.name).toBeDefined();
      expect(error.errors.email).toBeDefined();
      expect(error.errors.password).toBeDefined();
    });

    it('rejects invalid email format, short name, and short password', () => {
      const user = new User({
        name: 'A',
        email: 'not-an-email',
        password: '123',
      });

      const error = user.validateSync();

      expect(error).toBeDefined();
      expect(error.errors.name).toBeDefined();
      expect(error.errors.email).toBeDefined();
      expect(error.errors.password).toBeDefined();
    });

    it('rejects roles other than "user" or "admin"', () => {
      const user = new User({
        name: 'Bob Smith',
        email: 'bob@example.com',
        password: 'StrongPassword123',
        role: 'superadmin',
      });

      const error = user.validateSync();

      expect(error).toBeDefined();
      expect(error.errors.role).toBeDefined();
    });
  });

  describe('Email Uniqueness', () => {
    it('enforces unique lowercase email in MongoDB', async () => {
      await User.create({
        name: 'Jane Doe',
        email: 'jane@example.com',
        password: 'StrongPassword123',
      });

      await expect(
        User.create({
          name: 'Jane Duplicate',
          email: 'JANE@EXAMPLE.COM',
          password: 'AnotherPassword123',
        })
      ).rejects.toMatchObject({ code: 11000 });
    });
  });

  describe('Role Assignment Protection', () => {
    it('never allows public registration to assign the admin role', async () => {
      const user = await User.registerPublic({
        name: 'Mallory',
        email: 'mallory@example.com',
        password: 'StrongPassword123',
        role: 'admin',
      });

      expect(user.role).toBe('user');

      const savedUser = await User.findById(user._id);
      expect(savedUser.role).toBe('user');
    });

    it('allows internal creation of an admin user when explicitly created outside public registration', async () => {
      const admin = await User.create({
        name: 'System Admin',
        email: 'admin@example.com',
        password: 'AdminPassword123',
        role: 'admin',
      });

      expect(admin.role).toBe('admin');
    });
  });
});
