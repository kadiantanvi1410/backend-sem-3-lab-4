const express = require('express');
const User = require('../models/User');
const appEvents = require('../events/appEvents');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, requireRole('admin'));

/**
 * GET /api/admin/users
 * Admin-only endpoint to view all registered users and recent system audit logs.
 */
router.get('/users', async (_req, res, next) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    return res.status(200).json({
      totalUsers: users.length,
      users,
      auditLogs: appEvents.getRecentEvents(),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
