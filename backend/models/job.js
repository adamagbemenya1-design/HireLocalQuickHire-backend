// Import mongoose to create and manage the Job model
const mongoose = require('mongoose');

// ========================================
//  1. CREATE THE JOB SCHEMA
// ========================================
// A job is a role or a single shift an employer posts. The field names
// match what src/pages/Dashboard.jsx sends.

// The trades a request can be filed under. Free text would scatter the
// board ("waiter", "Waiter", "waitress"), and "find a worker" filters on
// this value, so it is a fixed list.
const CATEGORIES = [
    'Waiter / Waitress',
    'Cook / Kitchen',
    'Cleaner',
    'Driver',
    'Security',
    'Sales / Shop assistant',
    'Cashier',
    'Loader / Labourer',
    'Event staff',
    // The trades: a carpenter, mason or electrician posts a job here too, and
    // the board is not only cafes and shops.
    'Carpenter',
    'Mason / Bricklayer',
    'Electrician',
    'Plumber',
    'Painter',
    'Welder / Metalwork',
    'Mechanic',
    'AC / Fridge technician',
    'Tiler',
    'Tailor / Seamstress',
    'Barber / Hairdresser',
    'Gardener',
    'Handyman / Repairs',
    'Other',
];

const jobSchema = new mongoose.Schema(
    {
        title: {
            type: String,
            required: true,
            trim: true,
        },
        location: {
            type: String,
            default: '',
            trim: true,
        },
        job_type: {
            type: String,
            default: 'Full-time',
        },
        category: {
            type: String,
            enum: CATEGORIES,
            default: 'Other',
        },
        pay: {
            type: String,
            default: '',
        },
        description: {
            type: String,
            default: '',
        },

        // A short-term request names its day and shift, e.g. "Saturday"
        // and "6pm – 11pm". Kept as text because that is how the people
        // posting them actually describe the work.
        start_date: {
            type: String,
            default: '',
        },
        shift: {
            type: String,
            default: '',
        },
        headcount: {
            type: Number,
            default: 1,
            min: 1,
            max: 100,
        },

        // "open" means the public link still accepts applicants
        status: {
            type: String,
            enum: ['open', 'closed'],
            default: 'open',
        },

        // Moderation: a job publishes immediately ("live") so the product
        // stays instant, and an admin can take it down ("removed") after a
        // report. Removed jobs disappear from the public board but stay in
        // the employer's dashboard with the reason.
        moderation: {
            type: String,
            enum: ['live', 'removed'],
            default: 'live',
        },
        moderation_note: {
            type: String,
            default: '',
        },

        // Which employer owns this job. Every dashboard query filters on
        // this field, so one employer can never see another's jobs.
        employer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
    },
    {
        timestamps: true, // adds createdAt and updatedAt automatically
    }
);

// Read paths: a dashboard list, the public board, and admin moderation.
jobSchema.index({ employer: 1, createdAt: -1 });
jobSchema.index({ status: 1, createdAt: -1 });
jobSchema.index({ moderation: 1, status: 1 });

// Full-text search for the board and the share page, so a search for
// "carpenter osu" reads an index instead of scanning every job.
jobSchema.index(
    { title: 'text', description: 'text', location: 'text', category: 'text' },
    { weights: { title: 6, category: 3, location: 2, description: 1 }, name: 'job_text' }
);

module.exports = mongoose.model('Job', jobSchema);
module.exports.CATEGORIES = CATEGORIES;
