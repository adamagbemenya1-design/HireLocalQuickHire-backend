// Import the models the admin console manages
const mongoose = require('mongoose');
const User = require('../models/user');
const Job = require('../models/job');
const Application = require('../models/application');
const Report = require('../models/report');
const Review = require('../models/review');

const { toUserJSON, toJobJSON } = require('../utils/serialize');

// Everything in this file is reachable only through routes that run
// protect + adminOnly, so `req.user` is always an admin here.

// ========================================
//  OVERVIEW NUMBERS
// ========================================
// GET /api/admin/stats
// Every number is counted from the database, never invented.
const getStats = async (req, res) => {
    try {
        const [
            seekers,
            employers,
            admins,
            suspended,
            unverifiedEmployers,
            jobs,
            openJobs,
            removedJobs,
            applications,
            completed,
            openReports,
        ] = await Promise.all([
            User.countDocuments({ role: 'jobseeker' }),
            User.countDocuments({ role: 'employer' }),
            User.countDocuments({ role: 'admin' }),
            User.countDocuments({ suspended: true }),
            User.countDocuments({ role: 'employer', verified: false }),
            Job.countDocuments({}),
            Job.countDocuments({ status: 'open', moderation: 'live' }),
            Job.countDocuments({ moderation: 'removed' }),
            Application.countDocuments({}),
            Application.countDocuments({ status: 'completed' }),
            Report.countDocuments({ status: 'open' }),
        ]);

        res.status(200).json({
            stats: {
                seekers,
                employers,
                admins,
                suspended,
                unverifiedEmployers,
                jobs,
                openJobs,
                removedJobs,
                applications,
                completed,
                openReports,
            },
        });
    } catch (error) {
        console.error('[admin] Could not load the overview:', error.message);
        res.status(500).json({ message: 'We could not load the overview right now. Check your connection and try again.' });
    }
};

// ========================================
//  USER MANAGEMENT
// ========================================
// GET /api/admin/users?role=employer&q=ama&page=1
const getUsers = async (req, res) => {
    try {
        const { role, q } = req.query;
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = 25;

        const filter = {};
        if (role && ['jobseeker', 'employer', 'admin'].includes(String(role))) {
            filter.role = role;
        }
        if (q && String(q).trim()) {
            const term = new RegExp(String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [{ name: term }, { email: term }, { area: term }];
        }

        const [users, total] = await Promise.all([
            User.find(filter)
                .select('-password')
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
            User.countDocuments(filter),
        ]);

        res.status(200).json({ users: users.map(toUserJSON), total, page, pages: Math.ceil(total / limit) });
    } catch (error) {
        console.error('[admin] Could not load the users:', error.message);
        res.status(500).json({ message: 'We could not load the users right now. Check your connection and try again.' });
    }
};

// PATCH /api/admin/users/:id  { verified, suspended, role }
// Employer verification lives here: an admin who has seen the business
// turns the badge on.
const updateUser = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(404).json({ message: 'User not found' });
        }

        const user = await User.findById(id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        // An admin cannot suspend, demote or delete themselves. That keeps
        // one wrong click from locking the console out for good.
        if (user._id.toString() === req.user.id) {
            return res.status(400).json({ message: 'You cannot change your own admin account here' });
        }

        const { verified, suspended, role } = req.body || {};

        if (verified !== undefined) {
            if (user.role !== 'employer') {
                return res.status(400).json({ message: 'Only employer accounts can be verified' });
            }
            user.verified = Boolean(verified);
        }

        if (suspended !== undefined) {
            user.suspended = Boolean(suspended);
        }

        if (role !== undefined) {
            // Admins are created only through the createAdmin script, never
            // through the console, so one compromised session cannot mint
            // another admin.
            if (!['jobseeker', 'employer'].includes(role)) {
                return res.status(400).json({ message: 'Unknown role' });
            }
            user.role = role;
        }

        await user.save();

        res.status(200).json({ message: 'Account updated', user: toUserJSON(user) });
    } catch (error) {
        console.error('[admin] Could not update the account:', error.message);
        res.status(500).json({ message: 'We could not update that account. Try again. If the problem stays, write to support and say what happened.' });
    }
};

// DELETE /api/admin/users/:id
// Removes the account and the work that belongs to it, because a job whose
// employer no longer exists would be unrunnable and unmoderatable.
const deleteUser = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(404).json({ message: 'User not found' });
        }

        if (id === req.user.id) {
            return res.status(400).json({ message: 'You cannot delete your own admin account' });
        }

        const user = await User.findById(id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        if (user.role === 'admin') {
            return res.status(400).json({ message: 'Ask support to remove another admin account' });
        }

        const jobs = await Job.find({ employer: user._id }).select('_id');
        const jobIds = jobs.map((job) => job._id);

        await Promise.all([
            Application.deleteMany({ $or: [{ job: { $in: jobIds } }, { seeker: user._id }] }),
            Job.deleteMany({ _id: { $in: jobIds } }),
            Review.deleteMany({ $or: [{ author: user._id }, { subject: user._id }] }),
            Report.deleteMany({ target_id: user._id }),
            User.deleteOne({ _id: user._id }),
        ]);

        res.status(200).json({ message: 'Account removed' });
    } catch (error) {
        console.error('[admin] Could not remove the account:', error.message);
        res.status(500).json({ message: 'We could not remove that account. Try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  JOB MODERATION
// ========================================
// GET /api/admin/jobs?status=open&moderation=live&q=waiter
const getJobs = async (req, res) => {
    try {
        const { status, moderation, q } = req.query;
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = 25;

        const filter = {};
        if (status && ['open', 'closed'].includes(String(status))) filter.status = status;
        if (moderation && ['live', 'removed'].includes(String(moderation))) filter.moderation = moderation;
        if (q && String(q).trim()) {
            const term = new RegExp(String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [{ title: term }, { location: term }, { category: term }];
        }

        const [jobs, total] = await Promise.all([
            Job.find(filter)
                .populate('employer', 'name email verified suspended')
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
            Job.countDocuments(filter),
        ]);

        const shaped = await Promise.all(
            jobs.map(async (job) => ({
                ...toJobJSON(job, await Application.countDocuments({ job: job._id })),
                employer_name: job.employer?.name || 'Unknown business',
                employer_email: job.employer?.email || '',
                employer_verified: Boolean(job.employer?.verified),
                employer_suspended: Boolean(job.employer?.suspended),
            }))
        );

        res.status(200).json({ jobs: shaped, total, page, pages: Math.ceil(total / limit) });
    } catch (error) {
        console.error('[admin] Could not load the jobs:', error.message);
        res.status(500).json({ message: 'We could not load the jobs right now. Check your connection and try again.' });
    }
};

// PATCH /api/admin/jobs/:id/moderate  { moderation: 'live' | 'removed', note }
const moderateJob = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(404).json({ message: 'Job not found' });
        }

        const { moderation, note } = req.body || {};

        if (!['live', 'removed'].includes(moderation)) {
            return res.status(400).json({ message: 'Moderation must be live or removed' });
        }

        const job = await Job.findById(id);
        if (!job) return res.status(404).json({ message: 'Job not found' });

        job.moderation = moderation;
        job.moderation_note = String(note || '').slice(0, 300);
        await job.save();

        res.status(200).json({ message: 'Job updated', job: toJobJSON(job) });
    } catch (error) {
        console.error('[admin] Could not moderate the job:', error.message);
        res.status(500).json({ message: 'We could not update that job. Try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  REPORT MANAGEMENT
// ========================================
// GET /api/admin/reports?status=open
const getReports = async (req, res) => {
    try {
        const { status } = req.query;
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = 25;

        const filter = {};
        if (status && ['open', 'resolved', 'dismissed'].includes(String(status))) {
            filter.status = status;
        }

        const [reports, total] = await Promise.all([
            Report.find(filter)
                .populate('reporter', 'name email')
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
            Report.countDocuments(filter),
        ]);

        // Attach what was reported so the admin does not have to hunt for it.
        const shaped = await Promise.all(
            reports.map(async (report) => {
                let target = null;
                if (report.target_type === 'job') {
                    const job = await Job.findById(report.target_id).select('title location employer');
                    if (job) {
                        target = {
                            kind: 'job',
                            label: job.title,
                            extra: job.location || '',
                            moderation: job.moderation,
                        };
                    }
                } else {
                    const user = await User.findById(report.target_id).select('name role email suspended');
                    if (user) {
                        target = {
                            kind: 'user',
                            label: user.name,
                            extra: `${user.role} · ${user.email}`,
                            suspended: user.suspended,
                        };
                    }
                }

                return {
                    id: report._id.toString(),
                    target_type: report.target_type,
                    target_id: report.target_id.toString(),
                    target,
                    reason: report.reason,
                    details: report.details,
                    status: report.status,
                    resolution_note: report.resolution_note,
                    reporter_name: report.reporter?.name || 'Unknown',
                    reporter_email: report.reporter?.email || '',
                    created_at: report.createdAt,
                };
            })
        );

        res.status(200).json({ reports: shaped, total, page, pages: Math.ceil(total / limit) });
    } catch (error) {
        console.error('[admin] Could not load the reports:', error.message);
        res.status(500).json({ message: 'We could not load the reports right now. Check your connection and try again.' });
    }
};

// PATCH /api/admin/reports/:id  { status: 'resolved' | 'dismissed', note }
const updateReport = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(404).json({ message: 'Report not found' });
        }

        const { status, note } = req.body || {};

        if (!['open', 'resolved', 'dismissed'].includes(status)) {
            return res.status(400).json({ message: 'Unknown report status' });
        }

        const report = await Report.findById(id);
        if (!report) return res.status(404).json({ message: 'Report not found' });

        report.status = status;
        report.resolution_note = String(note || '').slice(0, 300);
        report.handled_by = status === 'open' ? null : req.user.id;
        report.handled_at = status === 'open' ? null : new Date();
        await report.save();

        res.status(200).json({ message: 'Report updated', status: report.status });
    } catch (error) {
        console.error('[admin] Could not update the report:', error.message);
        res.status(500).json({ message: 'We could not update that report. Try again. If the problem stays, write to support and say what happened.' });
    }
};

module.exports = {
    getStats,
    getUsers,
    updateUser,
    deleteUser,
    getJobs,
    moderateJob,
    getReports,
    updateReport,
};
