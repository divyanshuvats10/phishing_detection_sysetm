const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret_key_for_dev_only';

// Register User
router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    
    if (!email || !password) {
      return res.status(400).json({ ok: false, error: 'Email and password are required' });
    }

    if (password.length < 8) {
      return res.status(400).json({ ok: false, error: 'Password must be at least 8 characters long' });
    }

    let user = await User.findOne({ email });
    if (user) {
      return res.status(400).json({ ok: false, error: 'User already exists' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    user = new User({
      name,
      email,
      password: hashedPassword
    });

    await user.save();

    const payload = {
      user: {
        id: user.id,
        role: user.role
      }
    };

    jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' }, (err, token) => {
      if (err) throw err;
      res.json({ ok: true, token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
    });
  } catch (err) {
    console.error('Registration error:', err.message);
    res.status(500).json({ ok: false, error: 'Server error' });
  }
});

// Login User
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ ok: false, error: 'Email and password are required' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ ok: false, error: 'Invalid credentials' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ ok: false, error: 'Invalid credentials' });
    }

    const payload = {
      user: {
        id: user.id,
        role: user.role
      }
    };

    jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' }, (err, token) => {
      if (err) throw err;
      res.json({ ok: true, token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
    });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ ok: false, error: 'Server error' });
  }
});

// Demo sign-in: one click logs a visitor in as a demo account, so the Logs
// page and Admin dashboard can be explored without registering. The accounts
// and their scan history come from `node scripts/seed_demo.js`.
// Demo sessions cannot delete anything (see authMiddleware). DEMO_LOGIN=off turns it off.
const DEMO_ACCOUNTS = { user: 'priya@demo.local', admin: 'admin@demo.local' };

router.post('/demo', async (req, res) => {
  if (process.env.DEMO_LOGIN === 'off') {
    return res.status(404).json({ ok: false, error: 'Demo sign-in is turned off' });
  }
  const role = req.body && req.body.role;
  if (!Object.prototype.hasOwnProperty.call(DEMO_ACCOUNTS, role)) {
    return res.status(400).json({ ok: false, error: 'Pick user or admin' });
  }
  try {
    const user = await User.findOne({ email: DEMO_ACCOUNTS[role] });
    if (!user || user.role !== role) {
      return res.status(503).json({ ok: false, error: 'Demo accounts are not set up yet. Run scripts/seed_demo.js on the server.' });
    }
    const payload = { user: { id: user.id, role: user.role, demo: true } };
    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '1d' });
    res.json({ ok: true, token, user: { id: user.id, name: user.name, email: user.email, role: user.role, demo: true } });
  } catch (err) {
    console.error('Demo login error:', err.message);
    res.status(500).json({ ok: false, error: 'Server error' });
  }
});

// Get Current User
router.get('/me', async (req, res) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (!token) {
      return res.status(401).json({ ok: false, error: 'No token, authorization denied' });
    }
    
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.user.id).select('-password');
    if (!user) return res.status(401).json({ ok: false, error: 'Token is not valid' });
    res.json({ ok: true, user: { ...user.toObject(), demo: Boolean(decoded.user.demo) } });
  } catch (err) {
    console.error('Auth error:', err.message);
    res.status(401).json({ ok: false, error: 'Token is not valid' });
  }
});

module.exports = router;
