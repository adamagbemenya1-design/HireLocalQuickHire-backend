// ========================================
//  FORGOT-PASSWORD LIMIT, PER ADDRESS
// ========================================
// The ordinary limiters count requests by caller address. A reset email is
// different: one person on one connection can still ask for a hundred links
// to the same inbox, which floods that person and burns the mail allowance.
//
// This counts by the address in the form, whatever the caller's IP is.
//
// It runs for every address, registered or not, so a 429 never tells anyone
// that an account exists.
//
// Tune it with:
//   RESET_EMAIL_LIMIT_MAX=3        sends allowed per address per window
//   RESET_EMAIL_WINDOW_MINUTES=15  window length

const cache = require('../utils/cache');
const mail = require('../services/mailer');

const WINDOW_MINUTES = Math.max(1, Number(process.env.RESET_EMAIL_WINDOW_MINUTES) || 15);
const WINDOW_MS = WINDOW_MINUTES * 60 * 1000;
const MAX_PER_ADDRESS = Math.max(1, Number(process.env.RESET_EMAIL_LIMIT_MAX) || 3);

const forgotPasswordLimiter = (req, res, next) => {
    // With email off the controller answers 503 with the real reason. A 429
    // here would hide it and blame the person for something they did not do.
    if (!mail.isConfigured()) return next();

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    // Nothing to key on. The controller checks the shape and sends nothing.
    if (!email) return next();

    const key = `reset:${email.slice(0, 254)}`;

    // A sliding window: every attempt restarts the clock, so someone who keeps
    // trying does not free themselves by waiting out a fixed one.
    const count = (cache.get(key)?.count || 0) + 1;
    cache.set(key, { count }, WINDOW_MS);

    if (count > MAX_PER_ADDRESS) {
        console.warn('[auth] reset email limit reached for one address');
        res.set('Retry-After', String(WINDOW_MINUTES * 60));
        return res.status(429).json({
            message: `A reset link was already sent to this address. Check the spam folder, and wait ${WINDOW_MINUTES} minutes before you ask again.`,
        });
    }

    next();
};

module.exports = forgotPasswordLimiter;
