// Import the models this controller reads from
const mongoose = require('mongoose');
const Job = require('../models/job');
const Application = require('../models/application');
const User = require('../models/user');
const Review = require('../models/review');

const { toJobDetail, toPublicWorker, toReviewJSON } = require('../utils/serialize');

const cache = require('../utils/cache');
const { readPage, pageMeta } = require('../utils/pagination');

// How long a public answer is reused. Short enough that a newly posted job
// shows up quickly, long enough that a burst of visitors costs one query.
const PUBLIC_CACHE_MS = Math.max(0, Number(process.env.PUBLIC_CACHE_SECONDS) || 20) * 1000;

// Tell the browser and the CDN the same thing.
const cacheHeaders = (res) => {
    if (PUBLIC_CACHE_MS > 0) {
        res.set('Cache-Control', `public, max-age=${Math.floor(PUBLIC_CACHE_MS / 1000)}, stale-while-revalidate=40`);
    }
};

// These endpoints are the public board: no token, no filters.
// They return only what a visitor may see - never emails, phones or
// applicant messages - so the home page can stay fully public.

// ========================================
//  OPEN ROLES
// ========================================
// GET /api/public/jobs
const getPublicJobs = async (req, res) => {
    try {
        const { page, limit, skip } = readPage(req.query, { defaultLimit: 24, maxLimit: 48 });
        const q = String(req.query.q || '').trim().slice(0, 80);

        const key = `public:jobs:${page}:${limit}:${q.toLowerCase()}`;
        const cached = cache.get(key);
        if (cached) {
            cacheHeaders(res);
            return res.status(200).json(cached);
        }

        const filter = { status: 'open', moderation: 'live' };
        // A text search uses the index on the job model instead of a scan.
        if (q) filter.$text = { $search: q };

        const [jobs, total] = await Promise.all([
            Job.find(filter)
                .populate('employer', 'name verified rating_avg review_count')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),
            Job.countDocuments(filter),
        ]);

        const payload = {
            jobs: jobs.map(toJobDetail),
            ...pageMeta(page, limit, total),
        };

        cache.set(key, payload, PUBLIC_CACHE_MS);
        cacheHeaders(res);

        res.status(200).json(payload);
    } catch (error) {
        console.error('[api] Could not load the open roles:', error.message);
        res.status(500).json({ message: 'We could not load the open roles right now. Check your connection and try again.' });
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
        const { page, limit, skip } = readPage(req.query, { defaultLimit: 24, maxLimit: 48 });

        const key = `public:hired:${page}:${limit}`;
        const cached = cache.get(key);
        if (cached) {
            cacheHeaders(res);
            return res.status(200).json(cached);
        }

        const filter = { status: { $in: ['hired', 'completed'] } };

        const applications = await Application.find(filter)
            .populate({
                path: 'job',
                select: 'title employer',
                populate: { path: 'employer', select: 'name' },
            })
            .sort({ updatedAt: -1 })
            .skip(skip)
            .limit(limit);

        const total = await Application.countDocuments(filter);

        const hired = applications.map((application) => ({
            id: application._id.toString(),
            name: application.name,
            title: application.job?.title || 'New role',
            business_name: application.job?.employer?.name || '',
            status: application.status,
            created_at: application.completed_at || application.hired_at || application.updatedAt,
        }));

        const payload = { hired, ...pageMeta(page, limit, total) };

        cache.set(key, payload, PUBLIC_CACHE_MS);
        cacheHeaders(res);

        res.status(200).json(payload);
    } catch (error) {
        console.error('[api] Could not load the recent hires:', error.message);
        res.status(500).json({ message: 'We could not load the recent hires right now. Check your connection and try again.' });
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
        const { page, limit, skip } = readPage(req.query, { defaultLimit: 30, maxLimit: 60 });

        const term = (value) => String(value || '').trim().slice(0, 60);
        const skillTerm = term(skill);
        const areaTerm = term(area);
        const query = term(q);

        const key = `public:workers:${page}:${limit}:${skillTerm.toLowerCase()}:${areaTerm.toLowerCase()}:${query.toLowerCase()}`;
        const cached = cache.get(key);
        if (cached) {
            cacheHeaders(res);
            return res.status(200).json(cached);
        }

        // Every job seeker who did not hide or get suspended is shown. A
        // profile with no photo still counts: the cards draw the person's
        // initials in place of a picture, so nobody is left out of the list.
        const filter = {
            role: 'jobseeker',
            suspended: { $ne: true },
        };

        if (skillTerm) {
            // Case-insensitive partial match on any skill in the list.
            filter.skills = new RegExp(escapeRegex(skillTerm), 'i');
        }

        if (areaTerm) {
            filter.area = new RegExp(escapeRegex(areaTerm), 'i');
        }

        // The free-text box reads the text index. A short word like "osu"
        // still works because the whole word is indexed.
        if (query) {
            filter.$text = { $search: query };
        }

        const [workers, total] = await Promise.all([
            User.find(filter)
                .select('name area skills availability bio avatar_url rating_avg review_count createdAt')
                .sort({ rating_avg: -1, createdAt: -1 })
                .skip(skip)
                .limit(limit),
            User.countDocuments(filter),
        ]);

        const payload = { workers: workers.map(toPublicWorker), ...pageMeta(page, limit, total) };

        cache.set(key, payload, PUBLIC_CACHE_MS);
        cacheHeaders(res);

        res.status(200).json(payload);
    } catch (error) {
        console.error('[api] Could not load the workers:', error.message);
        res.status(500).json({ message: 'We could not load the workers right now. Check your connection and try again.' });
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
        res.status(500).json({ message: 'We could not load that worker right now. Check your connection and try again.' });
    }
};

module.exports = {
    getPublicJobs,
    getPublicHired,
    getPublicWorkers,
    getPublicWorker,
};
