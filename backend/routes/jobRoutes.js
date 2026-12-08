// Import Express to create our routes
const express = require('express');

const router = express.Router();

// Import the job functions
const {
    getMyJobs,
    createJob,
    createQuickJob,
    updateJob,
    getJobApplications,
    getJob,
    applyToJob,
    applyAsMe,
} = require('../controllers/jobController');

// Import the guards
const protect = require('../middleware/auth');
const employerOnly = require('../middleware/employerOnly');
const seekerOnly = require('../middleware/seekerOnly');
const optionalAuth = require('../middleware/optionalAuth');
const quickHireLimiter = require('../middleware/quickHireLimiter');

// ------------------------------------------------------------
//  Public job page
//
//  The link to a job is shared with people who have not signed
//  up yet, so the role itself is readable without a token.
//  Applying here does not need an account either: the form on
//  the page asks for a name and phone number.
// ------------------------------------------------------------
router.get('/:id', getJob);

// POST /api/jobs/:id/applications -> apply from the public job page
// optionalAuth links the application to a seeker account when one is
// signed in, and lets the request through when nobody is.
router.post('/:id/applications', optionalAuth, applyToJob);

// POST /api/jobs/:id/apply -> one-tap apply from the seeker screen.
// The seeker id comes from the token, so nobody can apply as someone else.
router.post('/:id/apply', protect, seekerOnly, applyAsMe);

// ------------------------------------------------------------
//  Employer dashboard: signed in, employer account only
// ------------------------------------------------------------

// GET  /api/jobs               -> my jobs
router.get('/', protect, employerOnly, getMyJobs);

// POST /api/jobs/quick         -> post a one-off job without an account
// (guest employer created on the spot). Must be registered before /:id.
router.post('/quick', quickHireLimiter, createQuickJob);

// POST /api/jobs               -> post a new job (signed-in employer)
router.post('/', protect, employerOnly, createJob);

// PATCH /api/jobs/:id          -> close or reopen a job
router.patch('/:id', protect, employerOnly, updateJob);

// GET  /api/jobs/:id/applications -> applicants for one of my jobs
router.get('/:id/applications', protect, employerOnly, getJobApplications);

module.exports = router;
