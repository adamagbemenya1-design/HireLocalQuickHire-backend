// Import mongoose to create and manage the Report model
const mongoose = require('mongoose');

// ========================================
//  REPORTS
// ========================================
// A signed-in user can flag a job or another account. Reports land in the
// admin console, where they are resolved or dismissed. They are never
// deleted by the reporter, so an admin always has the history.

const reportSchema = new mongoose.Schema(
    {
        reporter: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },

        // What is being reported. `target_id` points at a Job or a User.
        target_type: {
            type: String,
            enum: ['job', 'user'],
            required: true,
        },
        target_id: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
        },

        // A short fixed reason plus whatever the reporter typed.
        reason: {
            type: String,
            enum: [
                'Scam or fraud',
                'Asking for money',
                'Offensive content',
                'Fake job',
                'Harassment',
                'Something else',
            ],
            required: true,
        },
        details: {
            type: String,
            default: '',
            maxlength: 1000,
        },

        status: {
            type: String,
            enum: ['open', 'resolved', 'dismissed'],
            default: 'open',
        },
        resolution_note: {
            type: String,
            default: '',
        },
        handled_by: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        handled_at: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

// The admin list is "open reports, newest first".
reportSchema.index({ status: 1, createdAt: -1 });
// Stops one person flooding the queue about the same target: the same
// account can report a given job or user only once, whatever the reason.
reportSchema.index({ reporter: 1, target_type: 1, target_id: 1 }, { unique: true });

module.exports = mongoose.model('Report', reportSchema);
