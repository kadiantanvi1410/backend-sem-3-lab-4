const express = require('express');
const appEvents = require('../events/appEvents');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

/**
 * GET /api/events
 * Returns the latest 50 in-memory system and security events.
 */
router.get('/', (_req, res) => {
  const events = appEvents.getRecentEvents();
  return res.status(200).json({
    count: events.length,
    events,
  });
});

module.exports = router;
