const jwt = require('jsonwebtoken');
const appEvents = require('../events/appEvents');

/**
 * Parses an HTTP Cookie header string into a key-value map using built-in string methods.
 * @param {string|undefined} cookieHeader
 * @returns {Record<string, string>}
 */
function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return cookies;
  }

  for (const segment of cookieHeader.split(';')) {
    const separatorIndex = segment.indexOf('=');
    if (separatorIndex === -1) continue;

    const name = segment.slice(0, separatorIndex).trim();
    const rawValue = segment.slice(separatorIndex + 1).trim();
    if (!name) continue;

    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }

  return cookies;
}

/**
 * Extracts a JWT from Authorization Bearer header or Cookie header (`token=<jwt>`).
 * @param {{ authorization?: string, cookie?: string }} headers
 * @returns {string|null}
 */
function extractTokenFromHeaders(headers = {}) {
  const authHeader = headers.authorization;
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim()) {
      return match[1].trim();
    }
  }

  const cookies = parseCookies(headers.cookie);
  if (cookies.token && cookies.token.trim()) {
    return cookies.token.trim();
  }

  return null;
}

/**
 * Verifies a JWT string using the configured JWT_SECRET.
 * @param {string} token
 * @returns {{ id: string, username: string, role: string }}
 */
function verifyToken(token) {
  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  return {
    id: decoded.id,
    username: decoded.username,
    role: decoded.role,
  };
}

/**
 * Express middleware that requires a valid JWT in Bearer header or `token` cookie.
 */
function authenticate(req, res, next) {
  const token = extractTokenFromHeaders(req.headers);

  if (!token) {
    appEvents.emit('security:unauthorized', {
      path: req.originalUrl,
      reason: 'No token provided',
    });
    return res.status(403).json({ message: 'No token provided' });
  }

  try {
    req.user = verifyToken(token);
    return next();
  } catch {
    appEvents.emit('security:unauthorized', {
      path: req.originalUrl,
      reason: 'Invalid or expired token',
    });
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}

/**
 * Role-Based Access Control (RBAC) middleware factory.
 * @param  {...string} allowedRoles
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      appEvents.emit('security:unauthorized', {
        path: req.originalUrl,
        reason: `Insufficient role (${req.user?.role || 'none'})`,
        userId: req.user?.id,
      });
      return res.status(403).json({
        message: 'Access denied: insufficient permissions',
      });
    }
    return next();
  };
}

module.exports = {
  parseCookies,
  extractTokenFromHeaders,
  verifyToken,
  authenticate,
  requireRole,
};
