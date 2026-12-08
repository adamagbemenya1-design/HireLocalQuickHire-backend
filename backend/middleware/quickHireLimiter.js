// ========================================
//  QUICK HIRE RATE LIMIT
// ========================================
// Anonymous quick hiring creates a guest employer on the spot, so it must
// not be spammable. A tighter cap than the ordinary API limit, applied per
// route on POST /api/jobs/quick. Visitors who hit it get a readable 429
// instead of a generic "Too many requests".

const { rateLimit } = require('express-rate-limit');

const quickHireLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.QUICK_HIRE_RATE_LIMIT_MAX) || 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
        message: "You've posted several quick jobs recently. Please try again in 15 minutes.",
    },
});

module.exports = quickHireLimiter;
