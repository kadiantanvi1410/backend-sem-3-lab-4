const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const appEvents = require('../events/appEvents');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
const SALT_ROUNDS = 10;
const VALID_ROLES = ['user', 'admin'];

/**
 * POST /api/auth/signup
 * Registers a new user with bcrypt-hashed password and optional role.
 */
router.post('/signup', async (req, res, next) => {
  try {
    const { username, email, password, role } = req.body || {};

    if (
      typeof username !== 'string' ||
      !username.trim() ||
      typeof email !== 'string' ||
      !email.trim() ||
      typeof password !== 'string' ||
      !password
    ) {
      return res.status(400).json({
        message: 'Username, email, and password are required',
      });
    }

    const chosenRole = role === undefined ? 'user' : String(role).trim();
    if (!VALID_ROLES.includes(chosenRole)) {
      return res.status(400).json({
        message: "Role must be either 'user' or 'admin'",
      });
    }

    const normalizedUsername = username.trim();
    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await User.findOne({
      $or: [{ email: normalizedEmail }, { username: normalizedUsername }],
    });

    if (existingUser) {
      return res.status(409).json({
        message: 'Username or email already exists',
      });
    }

    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
    const user = await User.create({
      username: normalizedUsername,
      email: normalizedEmail,
      password: hashedPassword,
      role: chosenRole,
    });

    appEvents.emit('user:registered', {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      role: user.role,
    });

    return res.status(201).json({
      message: 'User registered',
      id: user._id.toString(),
      username: user.username,
      email: user.email,
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        message: 'Username or email already exists',
      });
    }
    return next(err);
  }
});

/**
 * POST /api/auth/login
 * Validates credentials, issues a JWT in both an HTTP cookie and JSON body.
 */
router.post('/login', async (req, res, next) => {
  try {
    const { email, username, identifier, password } = req.body || {};
    const loginId =
      typeof identifier === 'string' && identifier.trim()
        ? identifier.trim()
        : typeof email === 'string' && email.trim()
        ? email.trim()
        : typeof username === 'string' && username.trim()
        ? username.trim()
        : '';

    if (!loginId || typeof password !== 'string' || !password) {
      return res.status(400).json({
        message: 'Email or username and password are required',
      });
    }

    const query =
      typeof email === 'string' && email.trim() && !identifier
        ? { email: email.trim().toLowerCase() }
        : typeof username === 'string' && username.trim() && !identifier
        ? { username: username.trim() }
        : {
            $or: [
              { email: loginId.toLowerCase() },
              { username: loginId },
            ],
          };

    const user = await User.findOne(query);
    const passwordMatches = user
      ? await bcrypt.compare(password, user.password)
      : false;

    if (!user || !passwordMatches) {
      appEvents.emit('security:unauthorized', {
        path: req.originalUrl,
        reason: 'Invalid login credentials',
      });
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const tokenPayload = {
      id: user._id.toString(),
      username: user.username,
      role: user.role,
    };

    const token = jwt.sign(tokenPayload, process.env.JWT_SECRET, {
      expiresIn: '24h',
    });

    res.cookie('token', token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000,
    });

    appEvents.emit('user:login', tokenPayload);

    return res.status(200).json({
      message: 'Login successful',
      token,
      user: {
        id: user._id.toString(),
        username: user.username,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/logout
 * Clears the HTTP `token` cookie.
 */
router.post('/logout', (_req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    sameSite: 'lax',
  });
  return res.status(200).json({ message: 'Logged out successfully' });
});

/**
 * GET /api/auth/me
 * Returns the currently authenticated user profile.
 */
router.get('/me', authenticate, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    return res.status(200).json({
      user: {
        id: user._id.toString(),
        username: user.username,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
