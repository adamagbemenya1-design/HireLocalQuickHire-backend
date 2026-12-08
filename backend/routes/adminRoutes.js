// Import Express to create our routes
const express = require('express');

const router = express.Router();

const {
    getStats,
    getUsers,
    updateUser,
    deleteUser,
    getJobs,
    moderateJob,
    getReports,
    updateReport,
} = require('../controllers/adminController');

// Import the guards: signed in, then admin only
const protect = require('../middleware/auth');
const adminOnly = require('../middleware/adminOnly');

// Every route in this file sits behind both guards.
router.use(protect, adminOnly);

// Overview
router.get('/stats', getStats);

// User management + employer verification
router.get('/users', getUsers);
router.patch('/users/:id', updateUser);
router.delete('/users/:id', deleteUser);

// Job moderation
router.get('/jobs', getJobs);
router.patch('/jobs/:id/moderate', moderateJob);

// Reports
router.get('/reports', getReports);
router.patch('/reports/:id', updateReport);

module.exports = router;
