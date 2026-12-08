// Import Express to create our routes
const express = require('express');

const router = express.Router();

// Import the function that counts jobs and applicants
const { getSummary } = require('../controllers/dashboardController');

// Import the guards: signed in, then employer only
const protect = require('../middleware/auth');
const employerOnly = require('../middleware/employerOnly');

// GET /api/dashboard/summary -> the four numbers on the dashboard
router.get('/summary', protect, employerOnly, getSummary);

module.exports = router;
