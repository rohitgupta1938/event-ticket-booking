import {
  getCurrentUser,
  loginUser,
  registerUser,
} from '../services/auth.service.js';

export async function register(req, res, next) {
  try {
    const user = await registerUser(req.body);

    res.status(201).json({
      status: 'success',
      message: 'User registered successfully',
      user,
    });
  } catch (error) {
    next(error);
  }
}

export async function login(req, res, next) {
  try {
    const { token, user } = await loginUser(req.body);

    res.status(200).json({
      status: 'success',
      message: 'Login successful',
      token,
      user,
    });
  } catch (error) {
    next(error);
  }
}

export async function getMe(req, res, next) {
  try {
    const user = await getCurrentUser(req.user?.id);

    res.status(200).json({
      status: 'success',
      user,
    });
  } catch (error) {
    next(error);
  }
}
