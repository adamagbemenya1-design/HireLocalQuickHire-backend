// Import the models this controller works with
const mongoose = require('mongoose');
const Job = require('../models/job');
const Application = require('../models/application');
const User = require('../models/user');

const { CATEGORIES } = require('../models/job');
const { signToken } = require('./authController');
const {
    toJobJSON,
    toJobDetail,
    toApplicationJSON,
    toUserJSON,
} = require('../utils/serialize');

const cache = require('../utils/cache');
const { readPage, pageMeta } = require('../utils/pagination');
const { sendNewApplicationEmail, appUrl } = require('../services/mailer');

// A job is only visible to the public while it is open AND not taken down
// by moderation. Kept as one predicate so the board, the job page and the
// apply endpoints can never disagree.
const PUBLIC_JOB_FILTER = { status: 'open', moderation: 'live' };

// Find one job and its employer. Used by the job page and the apply routes
// so the "does this job exist / is it still open" checks live in one place.
const findJobWithEmployer = async (id, filter = {}) => {
    if (!mongoose.isValidObjectId(id)) return null;

    // The employer's email is loaded so a new applicant can be announced by
    // mail. It is never put in a response: toJobDetail exposes only the name.
    return Job.findOne({ _id: id, ...filter }).populate(
        'employer',
        'name email verified rating_avg review_count'
    );
};

// Turn whatever the form sent into the fields a job accepts by reference.
// `undefined` means "leave it alone"; anything else is trimmed and checked.
const readJobFields = (body) => {
    const fields = {};

    if (body.title !== undefined) fields.title = String(body.title).trim();

    if (body.location !== undefined) fields.location = String(body.location).trim();
    if (body.job_type !== undefined) fields.job_type = String(body.job_type).trim() || 'Full-time';
    if (body.pay !== undefined) fields.pay = String(body.pay).trim();
    if (body.description !== undefined) fields.description = String(body.description).trim();
    if (body.start_date !== undefined) fields.start_date = String(body.start_date).trim();
    if (body.shift !== undefined) fields.shift = String(body.shift).trim();

    if (body.category !== undefined) {
        if (!CATEGORIES.includes(body.category)) return { error: 'Pick a valid job category' };
        fields.category = body.category;
    }

    if (body.headcount !== undefined) {
        const number = Number(body.headcount);
        if (!Number.isInteger(number) || number < 1 || number > 100) {
            return { error: 'How many people do you need? Enter 1 to 100.' };
        }
        fields.headcount = number;
    }

    return { fields };
};

// ========================================
//  EMPLOYER: MY JOBS
// ========================================
// GET /api/jobs
const getMyJobs = async (req, res) => {
    try {
        const { page, limit, skip } = readPage(req.query, { defaultLimit: 20, maxLimit: 50 });

        const filter = { employer: req.user.id };

        const [jobs, total] = await Promise.all([
            Job.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
            Job.countDocuments(filter),
        ]);

        // One group-by for every applicant count, instead of one query per
        // job. Ten jobs used to mean eleven database round trips.
        const counts = jobs.length
            ? await Application.aggregate([
                  { $match: { job: { $in: jobs.map((job) => job._id) } } },
                  { $group: { _id: '$job', n: { $sum: 1 } } },
              ])
            : [];

        const byJob = new Map(counts.map((row) => [String(row._id), row.n]));

        res.status(200).json({
            jobs: jobs.map((job) => toJobJSON(job, byJob.get(String(job._id)) || 0)),
            ...pageMeta(page, limit, total),
        });
    } catch (error) {
        console.error('[api] Could not load your jobs:', error.message);
        res.status(500).json({ message: 'We could not load your jobs right now. Check your connection and try again.' });
    }
};

// ========================================
//  EMPLOYER: POST A JOB / REQUEST
// ========================================
// POST /api/jobs
const createJob = async (req, res) => {
    try {
        const { fields, error } = readJobFields(req.body || {});

        if (error) return res.status(400).json({ message: error });

        if (!fields.title) {
            return res.status(400).json({ message: 'Please give the job a title' });
        }

        const job = await Job.create({
            title: fields.title,
            location: fields.location || '',
            job_type: fields.job_type || 'Full-time',
            category: fields.category || 'Other',
            pay: fields.pay || '',
            description: fields.description || '',
            start_date: fields.start_date || '',
            shift: fields.shift || '',
            headcount: fields.headcount || 1,
            employer: req.user.id,
        });

        // The public board keeps a short cached answer; drop it now.
        cache.clear('public:');

        res.status(201).json({ job: toJobJSON(job, 0) });
    } catch (error) {
        console.error('[api] Could not create the job:', error.message);
        res.status(500).json({ message: 'We could not create the job. Check the details and try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  EMPLOYER: EDIT / CLOSE A JOB
// ========================================
// PATCH /api/jobs/:id
// The employer filter in findOne is the ownership check: a job belonging
// to someone else is simply not found.
const updateJob = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(404).json({ message: 'Job not found' });
        }

        const { status } = req.body || {};

        if (status && !['open', 'closed'].includes(status)) {
            return res.status(400).json({ message: 'Status must be open or closed' });
        }

        const { fields, error } = readJobFields(req.body || {});
        if (error) return res.status(400).json({ message: error });
        if (fields.title !== undefined && !fields.title) {
            return res.status(400).json({ message: 'Please give the job a title' });
        }

        const job = await Job.findOne({ _id: id, employer: req.user.id });

        if (!job) {
            return res.status(404).json({ message: 'Job not found' });
        }

        // An employer may reopen a job, but not a job an admin removed.
        if (job.moderation === 'removed' && status === 'open') {
            return res.status(403).json({
                message: 'This job was taken down by an administrator and cannot be reopened. Contact support.',
            });
        }

        Object.assign(job, fields);
        if (status) job.status = status;
        await job.save();

        cache.clear('public:');

        const applicant_count = await Application.countDocuments({ job: job._id });

        res.status(200).json({ job: toJobJSON(job, applicant_count) });
    } catch (error) {
        console.error('[api] Could not update the job:', error.message);
        res.status(500).json({ message: 'We could not update the job. Check the details and try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  EMPLOYER: APPLICANTS FOR ONE JOB
// ========================================
// GET /api/jobs/:id/applications
const getJobApplications = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(404).json({ message: 'Job not found' });
        }

        const job = await Job.findOne({ _id: id, employer: req.user.id });

        if (!job) {
            return res.status(404).json({ message: 'Job not found' });
        }

        const { page, limit, skip } = readPage(req.query, { defaultLimit: 20, maxLimit: 50 });

        const [applications, total] = await Promise.all([
            Application.find({ job: job._id })
                .populate('seeker', 'name avatar_url rating_avg review_count')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),
            Application.countDocuments({ job: job._id }),
        ]);

        const shaped = applications.map((application) => ({
            ...toApplicationJSON(application),
            // A worker's reputation is the reason to pick them, so the
            // pipeline shows it next to their name.
            seeker_avatar: application.seeker?.avatar_url || '',
            seeker_rating: application.seeker?.rating_avg || 0,
            seeker_reviews: application.seeker?.review_count || 0,
        }));

        res.status(200).json({ applications: shaped, ...pageMeta(page, limit, total) });
    } catch (error) {
        console.error('[api] Could not load the applicants:', error.message);
        res.status(500).json({ message: 'We could not load the applicants right now. Check your connection and try again.' });
    }
};

// ========================================
//  PUBLIC: ONE JOB
// ========================================
// GET /api/jobs/:id
const getJob = async (req, res) => {
    try {
        const job = await findJobWithEmployer(req.params.id, { moderation: 'live' });

        if (!job) {
            return res.status(404).json({ message: 'Job not found' });
        }

        res.status(200).json({ job: toJobDetail(job) });
    } catch (error) {
        res.status(500).json({ message: 'We could not load that job right now. Check your connection and try again.' });
    }
};

// ========================================
//  PUBLIC: APPLY FROM THE JOB PAGE
// ========================================
// POST /api/jobs/:id/applications
// optionalAuth has already set req.user when a seeker happens to be signed in.
const applyToJob = async (req, res) => {
    try {
        const job = await findJobWithEmployer(req.params.id, PUBLIC_JOB_FILTER);

        if (!job) {
            // A removed or closed job is indistinguishable from a missing one
            // for a visitor, which is the correct answer for both.
            return res.status(404).json({ message: 'This role is no longer available' });
        }

        if (req.user && req.user.role === 'employer') {
            return res.status(403).json({ message: 'Employer accounts cannot apply for roles' });
        }

        const body = req.body || {};

        // Trim and cap every field, so a long paste cannot fill the database
        // and the employer reads a predictable line.
        const name = String(body.name || '').trim().slice(0, 80);
        const phone = String(body.phone || '').trim().slice(0, 30);
        const location = String(body.location || '').trim().slice(0, 80);
        const experience = String(body.experience || '').trim().slice(0, 120);
        const message = String(body.message || '').trim().slice(0, 1000);
        const email = String(body.email || '').trim().toLowerCase().slice(0, 254);

        if (!name) {
            return res.status(400).json({ message: 'Please add your full name' });
        }

        if (!phone) {
            return res.status(400).json({ message: 'Please add a phone number they can reach you on' });
        }

        if (!location) {
            return res.status(400).json({ message: 'Please add the area you live in' });
        }

        // An email is optional, but a typo in one is not worth a bounce.
        const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
        if (email && !EMAIL_PATTERN.test(email)) {
            return res.status(400).json({ message: 'Check the email address, it looks incomplete' });
        }

        const seekerId = req.user ? req.user.id : undefined;

        // Without an account there is no unique index to lean on, so the same
        // person tapping twice would send two applications. The number is the
        // only identity a guest gives us, so match on it.
        if (!seekerId) {
            const samePerson = await Application.findOne({ job: job._id, phone });
            if (samePerson) {
                return res.status(409).json({
                    message: 'You have already applied to this role from this number',
                });
            }
        }

        const application = await Application.create({
            job: job._id,
            // the account comes from the checked token, never from the body
            seeker: seekerId,
            name,
            phone,
            email,
            location,
            experience,
            message,
        });

        // Tell the business. Sent in the background so a slow mail provider
        // never delays the applicant's confirmation on screen.
        if (job.employer?.email) {
            sendNewApplicationEmail({
                to: job.employer.email,
                business: job.employer.name,
                jobTitle: job.title,
                applicant: name,
                link: `${appUrl()}/dashboard`,
            }).catch(() => {});
        }

        res.status(201).json({ application: toApplicationJSON(application) });
    } catch (error) {
        // The unique index catches a signed-in seeker submitting twice.
        if (error.code === 11000) {
            return res.status(409).json({ message: 'You have already applied to this role' });
        }
        console.error('[api] Could not save the application:', error.message);
        res.status(500).json({ message: 'We could not send your application. Check your connection and try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  SEEKER: ONE-TAP APPLY
// ========================================
// POST /api/jobs/:id/apply
// Only a location is posted: the name, email and phone are read from the
// account that owns the token, so a seeker can only ever apply as themselves.
const applyAsMe = async (req, res) => {
    try {
        const job = await findJobWithEmployer(req.params.id, PUBLIC_JOB_FILTER);

        if (!job) {
            return res.status(404).json({ message: 'This role is no longer available' });
        }

        const me = await User.findById(req.user.id).select('name email phone');

        if (!me) {
            return res.status(401).json({
                message: 'That account no longer exists. Please log in again.',
            });
        }

        const { location, phone } = req.body || {};

        // The area saved on the profile is the fallback, so a worker who
        // filled in their profile can genuinely apply in one tap.
        const area = (location && String(location).trim()) || me.area || '';

        if (!area) {
            return res.status(400).json({ message: 'Add the area you would be travelling from.' });
        }

        // The number the business will call: the one saved on the account
        // first, and a number typed on this application as the fallback.
        const number = phone && String(phone).trim() ? String(phone).trim() : me.phone || '';

        if (!number) {
            return res.status(400).json({ message: 'Add a phone number so the business can call you.' });
        }

        const alreadyApplied = await Application.findOne({ job: job._id, seeker: me._id });

        if (alreadyApplied) {
            return res.status(409).json({ message: 'You have already applied to this role' });
        }

        const application = await Application.create({
            job: job._id,
            seeker: me._id,
            name: me.name,
            email: me.email,
            phone: number,
            location: area,
        });

        // A seeker who typed their number on their first application keeps it
        // on the account, so the next one-tap apply already carries it.
        // updateOne is used so the stored password hash is never touched.
        if (!me.phone && number) {
            await User.updateOne({ _id: me._id }, { $set: { phone: number } });
        }

        if (job.employer?.email) {
            sendNewApplicationEmail({
                to: job.employer.email,
                business: job.employer.name,
                jobTitle: job.title,
                applicant: me.name,
                link: `${appUrl()}/dashboard`,
            }).catch(() => {});
        }

        res.status(201).json({ application: toApplicationJSON(application) });
    } catch (error) {
        // The unique { job, seeker } index is the real duplicate check: two
        // taps that raced past findOne both land here, and the second is a 409.
        if (error.code === 11000) {
            return res.status(409).json({ message: 'You have already applied to this role' });
        }
        console.error('[api] Could not save the application:', error.message);
        res.status(500).json({ message: 'We could not send your application. Check your connection and try again. If the problem stays, write to support and say what happened.' });
    }
};

/* A guest posts a one-off job without an account: name and phone only.
   Long-term roles (Full-time / Contract) are refused here so that the
   signup wall stays in front of them. A guest employer account is created
   on the spot and the caller is signed in with the returned token, so the
   normal dashboard works for managing applicants and offers. */
const QUICK_JOB_TYPES = ['One-off shift', 'Casual', 'Part-time'];

const createQuickJob = async (req, res) => {
    try {
        const { fields, error } = readJobFields(req.body || {});

        if (error) return res.status(400).json({ message: error });

        if (!fields.title) {
            return res.status(400).json({ message: 'Please give the job a title' });
        }

        const jobType = fields.job_type || 'One-off shift';
        if (!QUICK_JOB_TYPES.includes(jobType)) {
            return res.status(400).json({
                message:
                    'Quick hire is for one-off, casual or part-time roles. Sign up to post a long-term role.',
            });
        }

        const hirerName = String(req.body?.hirer_name || '').trim();
        const hirerPhone = String(req.body?.hirer_phone || '').trim();

        if (!hirerName) return res.status(400).json({ message: 'Please add your name' });
        if (!hirerPhone) {
            return res.status(400).json({ message: 'Please add a phone number so applicants can reach you' });
        }

        // Reuse a guest account for the same phone so repeat quick posts do
        // not scatter accounts.
        let employer = await User.findOne({ phone: hirerPhone, is_guest: true });
        if (!employer) {
            const safePhone = hirerPhone.replace(/[^0-9]/g, '') || String(Date.now());
            employer = await User.create({
                name: hirerName,
                email: `guest-${safePhone}-${Date.now()}@hirelocal.guest`,
                role: 'employer',
                is_guest: true,
                phone: hirerPhone,
            });
        } else {
            employer.name = hirerName;
            await employer.save();
        }

        const job = await Job.create({
            title: fields.title,
            location: fields.location || '',
            job_type: jobType,
            category: fields.category || 'Other',
            pay: fields.pay || '',
            description: fields.description || '',
            start_date: fields.start_date || '',
            shift: fields.shift || '',
            headcount: fields.headcount || 1,
            employer: employer._id,
        });

        cache.clear('public:');

        res.status(201).json({
            job: toJobJSON(job, 0),
            token: signToken(employer),
            user: toUserJSON(employer),
        });
    } catch (error) {
        console.error('[api] Could not create the quick job:', error.message);
        res.status(500).json({ message: 'We could not create the job. Check the details and try again. If the problem stays, write to support and say what happened.' });
    }
};

module.exports = {
    getMyJobs,
    createJob,
    createQuickJob,
    updateJob,
    getJobApplications,
    getJob,
    applyToJob,
    applyAsMe,
};
