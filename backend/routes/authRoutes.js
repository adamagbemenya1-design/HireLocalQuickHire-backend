// Import Express to create our routes
const express = require('express');

// Create an Express router
const router = express.Router();

// Import the registration, login, profile and logout functions
const {
    registerUser,
    loginUser,
    getMe,
    updateMe,
    forgotPassword,
    resetPassword,
    logoutUser,
} = require('../controllers/authController');

// Import the token guard used by the signed-in routes
const protect = require('../middleware/auth');

// Only the routes that accept a password are rate limited tightly
const authLimiter = require('../middleware/authLimiter');

// A second, tighter cap for reset links, counted by the address in the form
const forgotPasswordLimiter = require('../middleware/forgotPasswordLimiter');

// Route for creating a new account
// URL: POST /api/auth/register
router.post('/register', authLimiter, registerUser);

// Same thing under the name the frontend calls it by
// URL: POST /api/auth/signup
router.post('/signup', authLimiter, registerUser);

// Route for logging into an existing account
// URL: POST /api/auth/login
router.post('/login', authLimiter, loginUser);

// A forgotten password: the same answer for every address, and an email
// with a one-hour link when the account exists.
// URL: POST /api/auth/forgot-password
router.post('/forgot-password', authLimiter, forgotPasswordLimiter, forgotPassword);

// Set a new password with the token from that email.
// URL: POST /api/auth/reset-password
router.post('/reset-password', authLimiter, resetPassword);

// Who am I? The frontend calls this on every page load
// URL: GET /api/auth/me
router.get('/me', protect, getMe);

// Edit the profile: name, phone, area, skills, availability, bio
// URL: PATCH /api/auth/me
router.patch('/me', protect, updateMe);

// Route for logging out
// URL: POST /api/auth/logout
router.post('/logout', logoutUser);

// Export the router so server.js can use it
module.exports = router;
