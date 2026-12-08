// ========================================
//  AUTH RATE LIMIT
// ========================================
// A tight cap on the endpoints where a password can be guessed: signup and
// login only.
//
// It used to be mounted on all of /api/auth, which also covers GET /auth/me —
// the call the web app makes on every page load. Browsing twenty pages in
// fifteen minutes then exhausted the budget and the next real login answered
// "Too many attempts", which looked exactly like a wrong password. The
// endpoints that read a session get the ordinary API limit instead.

const { rateLimit } = require('express-rate-limit');

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.AUTH_RATE_LIMIT_MAX) || 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again in 15 minutes.' },
});

module.exports = authLimiter;
