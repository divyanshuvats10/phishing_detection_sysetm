const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret_key_for_dev_only';

// Middleware to extract user ID if token is provided, but allow guests
const optionalAuth = (req, res, next) => {
  const token = req.header('Authorization')?.replace('Bearer ', '');
  if (!token) {
    req.userId = null;
    return next();
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.user.id;
    req.userRole = decoded.user.role;
  } catch (err) {
    req.userId = null;
  }
  next();
};

// Middleware to require authentication
const requireAuth = (req, res, next) => {
  const token = req.header('Authorization')?.replace('Bearer ', '');
  if (!token) {
    return res.status(401).json({ ok: false, error: 'No token, authorization denied' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.user.id;
    req.userRole = decoded.user.role;
    req.isDemo = Boolean(decoded.user.demo);
    next();
  } catch (err) {
    res.status(401).json({ ok: false, error: 'Token is not valid' });
  }
};

// Middleware to require admin role
const requireAdmin = (req, res, next) => {
  // FUTURE SCOPE: Query the DB here for the user to ensure their role hasn't been revoked recently.
  // For now, we just rely on the token payload.
  if (req.userRole !== 'admin') {
    return res.status(403).json({ ok: false, error: 'Access denied: Admins only' });
  }
  next();
};

// Demo accounts are shared by every visitor, so they can look at everything
// but not delete users or logs. Run after requireAuth.
const blockDemoDeletes = (req, res, next) => {
  if (req.isDemo && req.method === 'DELETE') {
    return res.status(403).json({ ok: false, error: "Deleting is turned off for demo accounts. Everything else works." });
  }
  next();
};

module.exports = { optionalAuth, requireAuth, requireAdmin, blockDemoDeletes };
