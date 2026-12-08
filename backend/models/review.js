// Import mongoose to create and manage the Review model
const mongoose = require('mongoose');

// ========================================
//  REVIEWS
// ========================================
// After a job is marked "completed", each side may review the other once.
// A review is always tied to one application, which is what stops someone
// from leaving five reviews for the same piece of work.

const reviewSchema = new mongoose.Schema(
    {
        // The engagement being reviewed
        application: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Application',
            required: true,
        },
        job: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Job',
            required: true,
        },

        // Who wrote it and who it is about
        author: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        subject: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },

        // "employer" reviewed a worker, "seeker" reviewed a business
        author_role: {
            type: String,
            enum: ['employer', 'seeker'],
            required: true,
        },

        rating: {
            type: Number,
            required: true,
            min: 1,
            max: 5,
        },
        comment: {
            type: String,
            default: '',
            maxlength: 500,
        },
    },
    {
        timestamps: true,
    }
);

// One review per person per engagement.
reviewSchema.index({ application: 1, author: 1 }, { unique: true });
// Reading "reviews about this worker", newest first.
reviewSchema.index({ subject: 1, createdAt: -1 });

module.exports = mongoose.model('Review', reviewSchema);
