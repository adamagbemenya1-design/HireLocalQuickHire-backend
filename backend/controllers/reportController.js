// Import the models this controller works with
const mongoose = require('mongoose');
const Job = require('../models/job');
const User = require('../models/user');
const Report = require('../models/report');

const REASONS = [
    'Scam or fraud',
    'Asking for money',
    'Offensive content',
    'Fake job',
    'Harassment',
    'Something else',
];

// ========================================
//  CREATE A REPORT
// ========================================
// POST /api/reports  { target_type, target_id, reason, details }
// Signed-in only: it is the cheapest spam filter there is, and a real user
// has a reputation to lose.
const createReport = async (req, res) => {
    try {
        const { target_type, target_id, reason, details } = req.body || {};

        if (!['job', 'user'].includes(target_type)) {
            return res.status(400).json({ message: 'Report a job or an account' });
        }

        if (!mongoose.isValidObjectId(target_id)) {
            return res.status(404).json({ message: 'That listing no longer exists' });
        }

        if (!REASONS.includes(reason)) {
            return res.status(400).json({ message: 'Pick a reason for the report' });
        }

        // The target has to exist, otherwise the admin queue fills with
        // reports about nothing.
        if (target_type === 'job') {
            const exists = await Job.exists({ _id: target_id });
            if (!exists) return res.status(404).json({ message: 'That job no longer exists' });
        } else {
            const exists = await User.exists({ _id: target_id });
            if (!exists) return res.status(404).json({ message: 'That account no longer exists' });
            if (target_id === req.user.id) {
                return res.status(400).json({ message: 'You cannot report yourself' });
            }
        }

        // The unique index is the real guard, but it is only built after the
        // server has started once; this check answers the same thing even on a
        // brand-new database, and gives a clearer message than a raw E11000.
        const already = await Report.exists({
            reporter: req.user.id,
            target_type,
            target_id,
        });
        if (already) {
            return res.status(409).json({ message: 'You have already reported this' });
        }

        const report = await Report.create({
            reporter: req.user.id,
            target_type,
            target_id,
            reason,
            details: String(details || '').trim().slice(0, 1000),
        });

        res.status(201).json({ message: 'Report received. Thank you.', id: report._id.toString() });
    } catch (error) {
        // The index on { reporter, target_type, target_id } catches repeats.
        if (error.code === 11000) {
            return res.status(409).json({ message: 'You have already reported this' });
        }
        console.error('[api] Could not save the report:', error.message);
        res.status(500).json({ message: 'We could not save your report. Try again. If the problem stays, write to support and say what happened.' });
    }
};

module.exports = { createReport, REASONS };
