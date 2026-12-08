// Import Express to create our routes
const express = require('express');

const router = express.Router();

// Import the hiring-lifecycle functions
const {
    updateApplicationStatus,
    sendOffer,
    respondToOffer,
    confirmHire,
    completeEngagement,
    reviewEngagement,
} = require('../controllers/applicationController');

// Import the guards
const protect = require('../middleware/auth');
const employerOnly = require('../middleware/employerOnly');
const seekerOnly = require('../middleware/seekerOnly');

// ------------------------------------------------------------
//  Employer moves an applicant through the pipeline
//  shortlist / reject / back to new / mark as contacted
// ------------------------------------------------------------
router.patch('/:id', protect, employerOnly, updateApplicationStatus);

// ------------------------------------------------------------
//  Hiring: offer -> accept/decline -> confirm -> complete
// ------------------------------------------------------------
// Employer sends the terms
router.post('/:id/offer', protect, employerOnly, sendOffer);

// Worker accepts or declines. Only the account on the application can.
router.post('/:id/offer/respond', protect, seekerOnly, respondToOffer);

// Employer confirms the hire (only after the worker accepted)
router.post('/:id/confirm', protect, employerOnly, confirmHire);

// Employer marks the work finished
router.post('/:id/complete', protect, employerOnly, completeEngagement);

// Either side reviews the other, once, after completion
router.post('/:id/review', protect, reviewEngagement);

module.exports = router;
