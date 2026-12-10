// Import mongoose to create and manage MongoDB models
const mongoose = require('mongoose');

// Import bcryptjs to securely hash and compare passwords
const bcrypt = require('bcryptjs');

// ========================================
//  1. CREATE THE USER SCHEMA
// ========================================
// One account per person or business. An employer account holds the
// business name; a jobseeker account also holds the profile an employer
// reads when browsing available workers (skills, area, availability).

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        // `lowercase` normalises the value on every save, and the controller
        // lowercases before every lookup. Without both, Ama@X.com and
        // ama@x.com become two accounts and one of them cannot log in.
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        // The number an employer calls when they want to talk to a job
        // seeker. It is asked for once at signup, and one-tap applications
        // copy it across so every application carries a reachable number.
        phone: {
            type: String,
            default: '',
            trim: true,
        },

        // A guest employer posts a one-off job without signing up: there is
        // no password to check, so the field is optional for them. Setting a
        // password later (from the profile page) flips is_guest to false and
        // turns the account into a normal one.
        password: {
            type: String,
            required: function () {
                // A guest (or any account without a password yet) does not
                // need one; everyone else must have one. Checking both the
                // flag and the field keeps older documents working.
                const isGuest = this.is_guest || !this.password;
                return !isGuest;
            },
            minlength: 6,
        },

        // True for accounts created on the spot by a quick hire. They can
        // manage their jobs with the token they received, and claim the
        // account by setting a password.
        is_guest: {
            type: Boolean,
            default: false,
        },

        // Define the type of user account
        role: {
            type: String,
            enum: ['jobseeker', 'employer', 'admin'],
            default: 'jobseeker',
        },

        // ---------------------------------------------------------------
        //  Worker profile (jobseeker accounts)
        //  "Find a worker" searches these fields, so they are indexed below.
        // ---------------------------------------------------------------
        skills: {
            type: [String],
            default: [],
        },

        // Preferred working area, e.g. "Osu, Accra". Kept separate from the
        // area typed on an application so the profile survives across jobs.
        area: {
            type: String,
            default: '',
            trim: true,
        },

        // Free-text availability, e.g. ["Weekends", "Evenings"].
        availability: {
            type: [String],
            default: [],
        },

        bio: {
            type: String,
            default: '',
        },

        // Cloudinary URL, set by POST /api/uploads/avatar.
        avatar_url: {
            type: String,
            default: '',
        },

        // ---------------------------------------------------------------
        //  Trust and moderation
        // ---------------------------------------------------------------
        // Set by an admin after checking a business. Shown as a badge.
        verified: {
            type: Boolean,
            default: false,
        },

        // A suspended account can log in but every protected call answers
        // 403, which lets an admin stop abuse without destroying data.
        suspended: {
            type: Boolean,
            default: false,
        },

        // Recalculated from completed-work reviews, never typed by a user.
        rating_avg: {
            type: Number,
            default: 0,
        },
        review_count: {
            type: Number,
            default: 0,
        },

        // ---------------------------------------------------------------
        //  Password reset
        //  Only the hash of the token is stored, so a copy of the database
        //  cannot be used to reset anyone's password. `select: false` keeps
        //  both fields out of every normal query.
        // ---------------------------------------------------------------
        reset_token_hash: {
            type: String,
            default: null,
            select: false,
        },
        reset_expires_at: {
            type: Date,
            default: null,
            select: false,
        },
    },
    {
        timestamps: true, // adds createdAt and updatedAt
    }
);

// Search indexes used by GET /api/public/workers and the admin user list.
userSchema.index({ role: 1, suspended: 1 });
userSchema.index({ skills: 1 });
userSchema.index({ area: 1 });

// Full-text search over a worker's name, area, bio and skills, used by
// GET /api/public/workers?q=. MongoDB allows one text index per collection.
userSchema.index(
    { name: 'text', area: 'text', bio: 'text', skills: 'text' },
    { weights: { name: 5, skills: 4, area: 2, bio: 1 }, name: 'worker_text' }
);

// ========================================
//  2. HASH THE PASSWORD BEFORE SAVING
// ========================================
// Runs automatically before a user is saved. If the password has not
// changed there is no need to hash it again.
userSchema.pre('save', async function (next) {
    if (!this.isModified('password')) return;

    this.password = await bcrypt.hash(this.password, 10);
});

// ========================================
//  3. COMPARE PASSWORDS DURING LOGIN
// ========================================
userSchema.methods.comparePassword = async function (enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

// ========================================
//  4. CREATE AND EXPORT THE USER MODEL
// ========================================
module.exports = mongoose.model('User', userSchema);
