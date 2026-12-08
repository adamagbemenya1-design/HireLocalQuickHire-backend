// Import Express to create our routes
const express = require('express');

const router = express.Router();

// Import the seeker's own data
const { getMyApplications, getMyOffers } = require('../controllers/applicationController');

// Import the guards: signed in, then job seeker only
const protect = require('../middleware/auth');
const seekerOnly = require('../middleware/seekerOnly');

// GET /api/my/applications -> the applications I sent, never anyone else's
router.get('/applications', protect, seekerOnly, getMyApplications);

// GET /api/my/offers -> offers waiting for my answer, plus the answered ones
router.get('/offers', protect, seekerOnly, getMyOffers);

module.exports = router;
