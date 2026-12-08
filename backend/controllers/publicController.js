// Import the models this controller reads from
const mongoose = require('mongoose');
const Job = require('../models/job');
const Application = require('../models/application');
const User = require('../models/user');
const Review = require('../models/review');

const { toJobDetail, toPublicWorker, toReviewJSON } = require('../utils/serialize');

// These endpoints are the public board: no token, no filters.
// They return only what a visitor may see - never emails, phones or
// applicant messages - so the home page can stay fully public.

// ========================================
//  OPEN ROLES
// ========================================
// GET /api/public/jobs
const getPublicJobs = async (req, res) => {
    try {
        const jobs = await Job.find({ status: 'open', moderation: 'live' })
            .populate('employer', 'name verified rating_avg review_count')
            .sort({ createdAt: -1 })
            .limit(24);

        res.status(200).json({ jobs: jobs.map(toJobDetail) });
    } catch (error) {
        console.error('[api] Could not load the open roles:', error.message);
        res.status(500).json({ message: 'Could not load the open roles' });
    }
};

// ========================================
//  RECENT HIRES
// ========================================
// GET /api/public/hired
// "completed" counts too: a finished engagement is the strongest proof the
// platform works, and the strip should keep showing it.
const getPublicHired = async (req, res) => {
    try {
        const applications = await Application.find({ status: { $in: ['hired', 'completed'] } })
            .populate({
                path: 'job',
                select: 'title employer',
                populate: { path: 'employer', select: 'name' },
            })
            .sort({ updatedAt: -1 })
            .limit(24);

        const hired = applications.map((application) => ({
            id: application._id.toString(),
            name: application.name,
            title: application.job?.title || 'New role',
            business_name: application.job?.employer?.name || '',
            status: application.status,
            created_at: application.completed_at || application.hired_at || application.updatedAt,
        }));

        res.status(200).json({ hired });
    } catch (error) {
        console.error('[api] Could not load the recent hires:', error.message);
        res.status(500).json({ message: 'Could not load the recent hires' });
    }
};

// Escape a user-supplied search term before it reaches a regular expression,
// so a stray "(" cannot turn into a broken query.
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ========================================
//  AVAILABLE WORKERS
// ========================================
// GET /api/public/workers?skill=waiter&area=osu&q=ama
// The "I need a worker" side of the product. Only accounts that chose to
// publish a profile come back, and only with public fields.
const getPublicWorkers = async (req, res) => {
    try {
        const { skill, area, q } = req.query;

        const filter = { role: 'jobseeker', suspended: { $ne: true } };

        if (skill && String(skill).trim()) {
            // Case-insensitive partial match on any skill in the list.
            filter.skills = new RegExp(escapeRegex(String(skill).trim()), 'i');
        }

        if (area && String(area).trim()) {
            filter.area = new RegExp(escapeRegex(String(area).trim()), 'i');
        }

        if (q && String(q).trim()) {
            const term = new RegExp(escapeRegex(String(q).trim()), 'i');
            filter.$or = [{ name: term }, { bio: term }, { skills: term }];
        }

        const workers = await User.find(filter)
            .select('name area skills availability bio avatar_url rating_avg review_count createdAt')
            .sort({ rating_avg: -1, createdAt: -1 })
            .limit(30);

        res.status(200).json({ workers: workers.map(toPublicWorker) });
    } catch (error) {
        console.error('[api] Could not load the workers:', error.message);
        res.status(500).json({ message: 'Could not load the workers' });
    }
};

// ========================================
//  ONE WORKER PROFILE
// ========================================
// GET /api/public/workers/:id
const getPublicWorker = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(404).json({ message: 'Worker not found' });
        }

        const worker = await User.findOne({
            _id: req.params.id,
            role: 'jobseeker',
            suspended: { $ne: true },
        }).select(
            'name area skills availability bio avatar_url rating_avg review_count createdAt'
        );

        if (!worker) {
            return res.status(404).json({ message: 'Worker not found' });
        }

        const reviews = await Review.find({ subject: worker._id })
            .populate('author', 'name')
            .sort({ createdAt: -1 })
            .limit(10);

        res.status(200).json({
            worker: toPublicWorker(worker),
            reviews: reviews.map(toReviewJSON),
        });
    } catch (error) {
        console.error('[api] Could not load that worker:', error.message);
        res.status(500).json({ message: 'Could not load that worker' });
    }
};

module.exports = {
    getPublicJobs,
    getPublicHired,
    getPublicWorkers,
    getPublicWorker,
};
