// Import the models this controller works with
const mongoose = require('mongoose');
const Job = require('../models/job');
const Application = require('../models/application');
const User = require('../models/user');
const Review = require('../models/review');

const { EMPLOYER_SETTABLE } = require('../models/application');
const { toApplicationJSON, toReviewJSON } = require('../utils/serialize');

const cache = require('../utils/cache');
const { readPage, pageMeta } = require('../utils/pagination');
const { sendOfferEmail, appUrl } = require('../services/mailer');

// Load one application and the job that owns it. Every route below needs
// both: the job says who the employer is, the application says who applied.
const loadApplication = async (id) => {
    if (!mongoose.isValidObjectId(id)) return null;

    const application = await Application.findById(id).populate('job');

    if (!application || !application.job) return null;

    return application;
};

// Recalculate a person's public rating from the reviews written about them.
// Called after every new review; cheap at this scale and always consistent.
const refreshRating = async (userId) => {
    const rows = await Review.aggregate([
        { $match: { subject: new mongoose.Types.ObjectId(userId) } },
        { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]);

    const avg = rows[0]?.avg || 0;
    const count = rows[0]?.count || 0;

    await User.updateOne(
        { _id: userId },
        { $set: { rating_avg: Math.round(avg * 10) / 10, review_count: count } }
    );
};

// ========================================
//  EMPLOYER: MOVE AN APPLICANT
// ========================================
// PATCH /api/applications/:id  { status }
const updateApplicationStatus = async (req, res) => {
    try {
        const { status } = req.body || {};

        if (!EMPLOYER_SETTABLE.includes(status)) {
            return res.status(400).json({
                message:
                    'Status must be one of ' +
                    EMPLOYER_SETTABLE.join(', ') +
                    '. Sending an offer, hiring and completing use their own buttons.',
            });
        }

        const application = await loadApplication(req.params.id);

        if (!application) {
            return res.status(404).json({ message: 'Application not found' });
        }

        // Ownership: the job must belong to the caller.
        if (application.job.employer.toString() !== req.user.id) {
            return res.status(404).json({ message: 'Application not found' });
        }

        application.status = status;
        await application.save();

        res.status(200).json({ application: toApplicationJSON(application) });
    } catch (error) {
        console.error('[api] Could not update the applicant:', error.message);
        res.status(500).json({ message: 'We could not update that applicant. Try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  EMPLOYER: SEND A HIRING OFFER
// ========================================
// POST /api/applications/:id/offer  { pay, start_date, note }
const sendOffer = async (req, res) => {
    try {
        const application = await loadApplication(req.params.id);

        if (!application) {
            return res.status(404).json({ message: 'Application not found' });
        }

        if (application.job.employer.toString() !== req.user.id) {
            return res.status(404).json({ message: 'Application not found' });
        }

        if (!['new', 'shortlisted', 'contacted', 'offer_declined'].includes(application.status)) {
            return res.status(409).json({
                message: `You cannot send an offer while this application is "${application.status}".`,
            });
        }

        const { pay, start_date, note } = req.body || {};

        const cleanPay = pay === undefined ? application.job.pay : String(pay).trim();
        if (!cleanPay) {
            return res.status(400).json({ message: 'Say what you will pay for the work' });
        }
        if (cleanPay.length > 80) {
            return res.status(400).json({ message: 'Keep the pay description shorter' });
        }

        application.offer = {
            pay: cleanPay,
            start_date: String(start_date || '').trim().slice(0, 80),
            note: String(note || '').trim().slice(0, 500),
            sent_at: new Date(),
            responded_at: null,
        };
        application.status = 'offer_sent';

        await application.save();

        // Tell the worker an offer is waiting. A guest applicant has no
        // account, so the address on the application is the one we use.
        let seekerEmail = application.email || '';
        if (!seekerEmail && application.seeker) {
            const seeker = await User.findById(application.seeker).select('email');
            seekerEmail = seeker?.email || '';
        }

        // The job's employer is an id here, not a document: load the name
        // that the email says "who sent this".
        const employer = await User.findById(application.job.employer).select('name');

        if (seekerEmail) {
            sendOfferEmail({
                to: seekerEmail,
                name: application.name,
                business: employer?.name || 'The business',
                jobTitle: application.job.title,
                pay: application.offer.pay,
                startDate: application.offer.start_date,
                note: application.offer.note,
                link: `${appUrl()}/find-work`,
            }).catch(() => {});
        }

        res.status(200).json({ message: 'Offer sent', application: toApplicationJSON(application) });
    } catch (error) {
        console.error('[api] Could not send the offer:', error.message);
        res.status(500).json({ message: 'We could not send the offer. Try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  WORKER: ACCEPT OR DECLINE AN OFFER
// ========================================
// POST /api/applications/:id/offer/respond  { accept: true | false }
const respondToOffer = async (req, res) => {
    try {
        const application = await loadApplication(req.params.id);

        if (!application) {
            return res.status(404).json({ message: 'Application not found' });
        }

        // The application must be THIS seeker's, from the token.
        if (!application.seeker || application.seeker.toString() !== req.user.id) {
            return res.status(404).json({ message: 'Offer not found' });
        }

        if (application.status !== 'offer_sent') {
            return res.status(409).json({ message: 'There is no offer waiting for your answer.' });
        }

        const accept = req.body?.accept === true;

        application.status = accept ? 'offer_accepted' : 'offer_declined';
        application.offer.responded_at = new Date();

        await application.save();

        res.status(200).json({
            message: accept ? 'Offer accepted' : 'Offer declined',
            application: toApplicationJSON(application),
        });
    } catch (error) {
        console.error('[api] Could not answer the offer:', error.message);
        res.status(500).json({ message: 'We could not answer the offer. Try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  EMPLOYER: CONFIRM THE HIRE
// ========================================
// POST /api/applications/:id/confirm
// Only after the worker accepted: that is the point of the offer.
const confirmHire = async (req, res) => {
    try {
        const application = await loadApplication(req.params.id);

        if (!application) {
            return res.status(404).json({ message: 'Application not found' });
        }

        if (application.job.employer.toString() !== req.user.id) {
            return res.status(404).json({ message: 'Application not found' });
        }

        if (application.status !== 'offer_accepted') {
            return res.status(409).json({
                message: 'The worker has to accept your offer before you confirm the hire.',
            });
        }

        application.status = 'hired';
        application.hired_at = new Date();
        await application.save();

        cache.clear('public:');

        res.status(200).json({ message: 'Hire confirmed', application: toApplicationJSON(application) });
    } catch (error) {
        console.error('[api] Could not confirm the hire:', error.message);
        res.status(500).json({ message: 'We could not confirm the hire. Try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  EMPLOYER: MARK THE WORK DONE
// ========================================
// POST /api/applications/:id/complete
const completeEngagement = async (req, res) => {
    try {
        const application = await loadApplication(req.params.id);

        if (!application) {
            return res.status(404).json({ message: 'Application not found' });
        }

        if (application.job.employer.toString() !== req.user.id) {
            return res.status(404).json({ message: 'Application not found' });
        }

        if (application.status !== 'hired') {
            return res.status(409).json({ message: 'Only a confirmed hire can be marked complete.' });
        }

        application.status = 'completed';
        application.completed_at = new Date();
        await application.save();

        cache.clear('public:');

        res.status(200).json({ message: 'Marked as complete', application: toApplicationJSON(application) });
    } catch (error) {
        console.error('[api] Could not complete the engagement:', error.message);
        res.status(500).json({ message: 'We could not finish that step. Try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  BOTH SIDES: REVIEW COMPLETED WORK
// ========================================
// POST /api/applications/:id/review  { rating, comment }
// The employer rates the worker; the worker rates the business.
const reviewEngagement = async (req, res) => {
    try {
        const application = await loadApplication(req.params.id);

        if (!application) {
            return res.status(404).json({ message: 'Application not found' });
        }

        const isEmployer = application.job.employer.toString() === req.user.id;
        const isSeeker = application.seeker && application.seeker.toString() === req.user.id;

        if (!isEmployer && !isSeeker) {
            return res.status(404).json({ message: 'Application not found' });
        }

        if (application.status !== 'completed') {
            return res.status(409).json({ message: 'You can review once the work is marked complete.' });
        }

        const rating = Number(req.body?.rating);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            return res.status(400).json({ message: 'Choose a rating from 1 to 5 stars' });
        }

        const comment = String(req.body?.comment || '').trim();
        if (comment.length > 500) {
            return res.status(400).json({ message: 'Keep your review under 500 characters' });
        }

        // Who is being reviewed, and who is doing the reviewing.
        let subject;
        if (isEmployer) {
            if (!application.seeker) {
                return res.status(400).json({
                    message:
                        'This person applied without an account, so there is no profile to rate.',
                });
            }
            subject = application.seeker;
        } else {
            subject = application.job.employer;
        }

        const review = await Review.create({
            application: application._id,
            job: application.job._id,
            author: req.user.id,
            subject,
            author_role: isEmployer ? 'employer' : 'seeker',
            rating,
            comment,
        });

        application[isEmployer ? 'employer_reviewed' : 'seeker_reviewed'] = true;
        await application.save();

        await refreshRating(subject);

        await review.populate('author', 'name');

        res.status(201).json({ review: toReviewJSON(review) });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: 'You have already reviewed this engagement' });
        }
        console.error('[api] Could not save the review:', error.message);
        res.status(500).json({ message: 'We could not save your review. Try again. If the problem stays, write to support and say what happened.' });
    }
};

// ========================================
//  WORKER: MY APPLICATIONS
// ========================================
// GET /api/my/applications
// `seeker` is always taken from the token, so this can only return your own.
const getMyApplications = async (req, res) => {
    try {
        const { page, limit, skip } = readPage(req.query, { defaultLimit: 30, maxLimit: 50 });

        const filter = { seeker: req.user.id };

        const [applications, total] = await Promise.all([
            Application.find(filter)
                .populate({
                    path: 'job',
                    select: 'title location job_type pay status employer',
                    populate: { path: 'employer', select: 'name verified' },
                })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),
            Application.countDocuments(filter),
        ]);

        const mine = applications.map((application) => ({
            ...toApplicationJSON(application),
            job_id: application.job ? application.job._id.toString() : null,
            title: application.job ? application.job.title : 'Role no longer listed',
            business_name:
                application.job && application.job.employer
                    ? application.job.employer.name
                    : '',
            business_verified: Boolean(application.job?.employer?.verified),
            location: application.job ? application.job.location : '',
            job_type: application.job ? application.job.job_type : '',
            pay: application.job ? application.job.pay : '',
            job_status: application.job ? application.job.status : 'closed',
        }));

        res.status(200).json({ applications: mine, ...pageMeta(page, limit, total) });
    } catch (error) {
        console.error('[api] Could not load your applications:', error.message);
        res.status(500).json({ message: 'We could not load your applications right now. Check your connection and try again.' });
    }
};

// ========================================
//  WORKER: OFFERS WAITING FOR AN ANSWER
// ========================================
// GET /api/my/offers
const getMyOffers = async (req, res) => {
    try {
        const { page, limit, skip } = readPage(req.query, { defaultLimit: 30, maxLimit: 50 });

        const filter = {
            seeker: req.user.id,
            status: { $in: ['offer_sent', 'offer_accepted', 'offer_declined'] },
        };

        const [applications, total] = await Promise.all([
            Application.find(filter)
                .populate({
                    path: 'job',
                    select: 'title location pay employer',
                    populate: { path: 'employer', select: 'name' },
                })
                .sort({ updatedAt: -1 })
                .skip(skip)
                .limit(limit),
            Application.countDocuments(filter),
        ]);

        const offers = applications.map((application) => ({
            ...toApplicationJSON(application),
            title: application.job?.title || 'Role no longer listed',
            business_name: application.job?.employer?.name || '',
            location: application.job?.location || '',
        }));

        res.status(200).json({ offers, ...pageMeta(page, limit, total) });
    } catch (error) {
        console.error('[api] Could not load your offers:', error.message);
        res.status(500).json({ message: 'We could not load your offers right now. Check your connection and try again.' });
    }
};

// ========================================
//  PUBLIC: REVIEWS ABOUT ONE PERSON
// ========================================
// GET /api/public/workers/:id/reviews
const getWorkerReviews = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(404).json({ message: 'Worker not found' });
        }

        const reviews = await Review.find({ subject: req.params.id })
            .populate('author', 'name')
            .sort({ createdAt: -1 })
            .limit(20);

        res.status(200).json({ reviews: reviews.map(toReviewJSON) });
    } catch (error) {
        res.status(500).json({ message: 'We could not load the reviews right now. Check your connection and try again.' });
    }
};

module.exports = {
    updateApplicationStatus,
    sendOffer,
    respondToOffer,
    confirmHire,
    completeEngagement,
    reviewEngagement,
    getMyApplications,
    getMyOffers,
    getWorkerReviews,
};
