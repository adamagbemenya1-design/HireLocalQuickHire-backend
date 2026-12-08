// Import Express to create our routes
const express = require('express');

const router = express.Router();

const { createReport } = require('../controllers/reportController');

// Import the guard: reporting needs an account, which is also the cheapest
// way to keep the queue free of anonymous spam.
const protect = require('../middleware/auth');

// POST /api/reports -> flag a job or an account for an admin to look at
router.post('/', protect, createReport);

module.exports = router;
