// Import Express to create our routes
const express = require('express');

const router = express.Router();

// Import the public board functions
const {
    getPublicJobs,
    getPublicHired,
    getPublicWorkers,
    getPublicWorker,
} = require('../controllers/publicController');

const { getWorkerReviews } = require('../controllers/applicationController');

// No protect / employerOnly here: these routes are for visitors.
// "I need work" reads jobs and hires; "I need a worker" reads workers.

// GET /api/public/jobs  -> every open role on the board
router.get('/jobs', getPublicJobs);

// GET /api/public/hired -> people who were hired or completed work
router.get('/hired', getPublicHired);

// GET /api/public/workers -> available workers, filterable by skill and area
router.get('/workers', getPublicWorkers);

// GET /api/public/workers/:id -> one worker's profile
router.get('/workers/:id', getPublicWorker);

// GET /api/public/workers/:id/reviews -> reviews about one worker
router.get('/workers/:id/reviews', getWorkerReviews);

module.exports = router;
