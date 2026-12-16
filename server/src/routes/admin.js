const express = require('express');
const router = express.Router();
const User = require('../models/User');
const ScanLog = require('../models/ScanLog');
const { requireAuth, requireAdmin, blockDemoDeletes } = require('../middleware/authMiddleware');
const { VERDICTS, clampDays, safeTimeZone, dayKey, fillDays, topFlaggedHosts, scoreBins } = require('../utils/stats');

// All routes in this file require both authentication and admin role
router.use(requireAuth, requireAdmin, blockDemoDeletes);

// Get all users (paginated)
router.get('/users', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    const users = await User.find().select('-password').sort({ createdAt: -1 }).skip(skip).limit(limit);
    const total = await User.countDocuments();

    res.json({ ok: true, users, total, page, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    console.error('Admin get users error:', err);
    res.status(500).json({ ok: false, error: 'Server error' });
  }
});

// Delete a user
router.delete('/users/:id', async (req, res) => {
  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) {
      return res.status(404).json({ ok: false, error: 'User not found' });
    }
    // Optionally delete their scan logs too:
    // await ScanLog.deleteMany({ user: req.params.id });
    res.json({ ok: true, message: 'User deleted successfully' });
  } catch (err) {
    console.error('Admin delete user error:', err);
    res.status(500).json({ ok: false, error: 'Server error' });
  }
});

// Dashboard analytics for the last N days (default 30), bucketed by day in the caller's time zone.
// GET /api/admin/stats?days=30&tz=Asia/Kolkata
router.get('/stats', async (req, res) => {
  try {
    const days = clampDays(req.query.days);
    const timeZone = safeTimeZone(req.query.tz);
    const now = new Date();
    const dayRows = fillDays([], days, timeZone, now);
    const firstDay = dayRows[0].date;
    // Over-fetch one day, then cut at local midnight of the first day.
    const since = new Date(now.getTime() - (days + 1) * 86400000);

    const [facet] = await ScanLog.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $addFields: { day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: timeZone } } } },
      { $match: { day: { $gte: firstDay } } },
      {
        $facet: {
          daily: [
            { $group: { _id: { day: '$day', result: '$result' }, n: { $sum: 1 } } },
          ],
          byType: [
            { $group: { _id: { type: '$inputType', result: '$result' }, n: { $sum: 1 } } },
          ],
          scores: [{ $project: { _id: 0, s: '$riskScore' } }],
          people: [
            { $group: {
              _id: '$user',
              scans: { $sum: 1 },
              phishing: { $sum: { $cond: [{ $eq: ['$result', 'phishing'] }, 1, 0] } },
              guests: { $addToSet: '$guestSessionId' },
            } },
          ],
        },
      },
    ]);

    // daily: pivot { day, result, n } into one row per day
    const pivot = new Map();
    for (const { _id, n } of facet.daily) {
      const row = pivot.get(_id.day) || { date: _id.day };
      row[_id.result] = (row[_id.result] || 0) + n;
      pivot.set(_id.day, row);
    }
    const daily = fillDays([...pivot.values()], days, timeZone, now);

    const totals = { scans: 0, phishing: 0, unknown: 0, legitimate: 0 };
    for (const d of daily) {
      for (const v of VERDICTS) { totals[v] += d[v]; totals.scans += d[v]; }
    }

    const typeMap = new Map();
    for (const { _id, n } of facet.byType) {
      const row = typeMap.get(_id.type) || { inputType: _id.type, phishing: 0, unknown: 0, legitimate: 0 };
      row[_id.result] = (row[_id.result] || 0) + n;
      typeMap.set(_id.type, row);
    }
    const byType = ['url', 'email', 'attachment']
      .map((t) => typeMap.get(t) || { inputType: t, phishing: 0, unknown: 0, legitimate: 0 })
      .map((r) => ({ ...r, total: r.phishing + r.unknown + r.legitimate }));

    const scores = facet.scores.map((x) => x.s);
    const avgRisk = scores.length ? Math.round(scores.reduce((a, b) => a + (Number(b) || 0), 0) / scores.length) : 0;

    const registered = facet.people.filter((p) => p._id);
    const guestRow = facet.people.find((p) => !p._id);
    const names = await User.find({ _id: { $in: registered.map((p) => p._id) } }).select('name email role').lean();
    const nameById = new Map(names.map((u) => [String(u._id), u]));
    const topUsers = registered
      .map((p) => {
        const u = nameById.get(String(p._id)) || {};
        return { id: p._id, name: u.name || '(deleted user)', email: u.email || null, role: u.role || 'user', scans: p.scans, phishing: p.phishing };
      })
      .sort((a, b) => b.scans - a.scans)
      .slice(0, 8);
    if (guestRow) {
      topUsers.push({ id: null, name: 'guests', email: null, role: 'guest', scans: guestRow.scans, phishing: guestRow.phishing });
    }

    const linkLogs = await ScanLog.find({
      createdAt: { $gte: since },
      $or: [{ inputType: 'url', result: { $ne: 'legitimate' } }, { inputType: 'email', 'meta.extractedUrls.0': { $exists: true } }],
    }).select('inputType raw result meta.extractedUrls createdAt').lean();
    const inWindow = linkLogs.filter((l) => dayKey(l.createdAt, timeZone) >= firstDay);

    res.json({
      ok: true,
      range: { days, timeZone, from: firstDay, to: daily[daily.length - 1].date },
      totals: {
        ...totals,
        avgRisk,
        activeUsers: registered.length,
        guestSessions: guestRow ? guestRow.guests.filter(Boolean).length : 0,
        registeredUsers: await User.countDocuments(),
      },
      daily,
      byType,
      scoreBins: scoreBins(scores),
      topHosts: topFlaggedHosts(inWindow),
      topUsers,
    });
  } catch (err) {
    console.error('Admin stats error:', err);
    res.status(500).json({ ok: false, error: 'Server error' });
  }
});

// Get all scan logs (paginated)
router.get('/logs', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    const logs = await ScanLog.find().populate('user', 'name email').sort({ createdAt: -1 }).skip(skip).limit(limit);
    const total = await ScanLog.countDocuments();

    res.json({ ok: true, logs, total, page, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    console.error('Admin get logs error:', err);
    res.status(500).json({ ok: false, error: 'Server error' });
  }
});

// Delete a scan log
router.delete('/logs/:id', async (req, res) => {
  try {
    const log = await ScanLog.findByIdAndDelete(req.params.id);
    if (!log) {
      return res.status(404).json({ ok: false, error: 'Log not found' });
    }
    res.json({ ok: true, message: 'Log deleted successfully' });
  } catch (err) {
    console.error('Admin delete log error:', err);
    res.status(500).json({ ok: false, error: 'Server error' });
  }
});

module.exports = router;
