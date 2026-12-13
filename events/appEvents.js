const EventEmitter = require('events');

const MAX_RECENT_EVENTS = 50;

/**
 * Centralized event bus for system telemetry and security audit logging.
 * Stores the latest 50 system events in memory and notifies live subscribers.
 */
class AppEventBus extends EventEmitter {
  constructor() {
    super();
    this.recentEvents = [];
    this.sequence = 0;
    this.registerListeners();
  }

  recordEvent(type, message, metadata = {}) {
    this.sequence += 1;
    const entry = {
      id: this.sequence,
      type,
      message,
      metadata,
      timestamp: new Date().toISOString(),
    };

    this.recentEvents.unshift(entry);
    if (this.recentEvents.length > MAX_RECENT_EVENTS) {
      this.recentEvents.pop();
    }

    this.emit('event:recorded', entry);
    return entry;
  }

  registerListeners() {
    this.on('user:registered', (payload = {}) => {
      const { username = 'unknown', email = 'unknown' } = payload;
      const message = `[EVENT] New user registered: ${username} (${email})`;
      console.log(message);
      this.recordEvent('user:registered', message, payload);
    });

    this.on('user:login', (payload = {}) => {
      const { username = 'unknown' } = payload;
      const message = `[EVENT] User logged in: ${username}`;
      console.log(message);
      this.recordEvent('user:login', message, payload);
    });

    const noteActions = [
      ['note:created', 'created'],
      ['note:updated', 'updated'],
      ['note:deleted', 'deleted'],
    ];

    for (const [eventName, action] of noteActions) {
      this.on(eventName, (payload = {}) => {
        const { userId = 'unknown' } = payload;
        const message = `[EVENT] Note ${action} by user ${userId}`;
        console.log(message);
        this.recordEvent(eventName, message, payload);
      });
    }

    this.on('security:unauthorized', (payload = {}) => {
      const { path = 'unknown' } = payload;
      const message = `[SECURITY ALERT] Blocked unauthorized access attempt to ${path}`;
      console.warn(message);
      this.recordEvent('security:unauthorized', message, payload);
    });
  }

  getRecentEvents() {
    return [...this.recentEvents];
  }
}

module.exports = new AppEventBus();
