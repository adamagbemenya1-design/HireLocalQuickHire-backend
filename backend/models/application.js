// Import mongoose to create and manage the Application model
const mongoose = require('mongoose');

// ========================================
//  1. CREATE THE APPLICATION SCHEMA
// ========================================
// One document per person applying to one job.
//
// The status field is the whole hiring journey:
//
//   new -> shortlisted -> contacted -> offer_sent -> offer_accepted
//                                                     -> hired -> completed
//                    \-> rejected        offer_declined -/
//
// "offer" holds the terms an employer sends; the worker accepts or
// declines them. Only the employer can confirm the hire, and only after
// the worker accepted.

const APPLICATION_STATUSES = [
    'new',
    'shortlisted',
    'contacted',
    'offer_sent',
    'offer_accepted',
    'offer_declined',
    'hired',
    'completed',
    'rejected',
];

// The stages an employer may set directly with PATCH /applications/:id.
// The offer stages are deliberately excluded: they only happen through the
// offer endpoints, so a hire cannot skip the worker's consent.
const EMPLOYER_SETTABLE = ['new', 'shortlisted', 'contacted', 'rejected'];

const applicationSchema = new mongoose.Schema(
    {
        // The job being applied for
        job: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Job',
            required: true,
        },

        // The job seeker account, when they were signed in while applying
        seeker: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },

        name: {
            type: String,
            required: true,
            trim: true,
        },
        email: {
            type: String,
            default: '',
            lowercase: true,
            trim: true,
        },
        phone: {
            type: String,
            default: '',
            trim: true,
        },
        location: {
            type: String,
            default: '',
            trim: true,
        },
        experience: {
            type: String,
            default: '',
        },
        message: {
            type: String,
            default: '',
        },

        status: {
            type: String,
            enum: APPLICATION_STATUSES,
            default: 'new',
        },

        // The hiring offer: terms the employer sends, then the worker's
        // answer. Kept on the application so both sides see the same record.
        offer: {
            pay: { type: String, default: '' },
            start_date: { type: String, default: '' },
            note: { type: String, default: '' },
            sent_at: { type: Date, default: null },
            responded_at: { type: Date, default: null },
        },

        // Set when the employer confirms the hire / marks the work done.
        hired_at: { type: Date, default: null },
        completed_at: { type: Date, default: null },

        // True once the employer left a review for this engagement, so the
        // dashboard can stop asking.
        employer_reviewed: { type: Boolean, default: false },
        seeker_reviewed: { type: Boolean, default: false },
    },
    {
        timestamps: true,
    }
);

// ---------------------------------------------------------------
//  Indexes
// ---------------------------------------------------------------
// One person may apply to a job only once. The partial filter keeps this
// working for public applications, which have no `seeker` account.
// This makes the database the authority, so two fast taps produce a 409
// instead of two applications.
applicationSchema.index(
    { job: 1, seeker: 1 },
    { unique: true, partialFilterExpression: { seeker: { $exists: true } } }
);

applicationSchema.index({ job: 1, createdAt: -1 }); // applicant list
applicationSchema.index({ seeker: 1, createdAt: -1 }); // "my applications"
applicationSchema.index({ status: 1, updatedAt: -1 }); // public hired strip
applicationSchema.index({ seeker: 1, status: 1 }); // "my offers"

module.exports = mongoose.model('Application', applicationSchema);
module.exports.APPLICATION_STATUSES = APPLICATION_STATUSES;
module.exports.EMPLOYER_SETTABLE = EMPLOYER_SETTABLE;
