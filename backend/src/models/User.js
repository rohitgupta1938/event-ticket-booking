import bcrypt from 'bcrypt';
import mongoose from 'mongoose';

const ALLOWED_ROLES = ['user', 'admin'];
const SALT_ROUNDS = 10;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD_LENGTH = 8;

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [EMAIL_REGEX, 'Please provide a valid email address'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [
        MIN_PASSWORD_LENGTH,
        `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      ],
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: ALLOWED_ROLES,
        message: 'Role must be either user or admin',
      },
      default: 'user',
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.password;
        return ret;
      },
    },
  }
);

/**
 * Hash the password before saving when it is new or modified.
 */
userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) {
    return;
  }

  this.password = await bcrypt.hash(this.password, SALT_ROUNDS);
});

/**
 * Compare a plaintext candidate password against the stored bcrypt hash.
 */
userSchema.methods.comparePassword = function comparePassword(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

/**
 * Creates a user from public registration input, always enforcing the default
 * 'user' role so client payloads cannot escalate privileges to 'admin'.
 */
userSchema.statics.registerPublic = function registerPublic(userData = {}) {
  const { name, email, password } = userData;

  return this.create({
    name,
    email,
    password,
    role: 'user',
  });
};

const User = mongoose.model('User', userSchema);

export default User;
