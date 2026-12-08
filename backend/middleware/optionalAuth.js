// ============================================
//  OPTIONAL LOGIN
// ============================================
// Some routes work for visitors and for signed-in users alike: the public
// job page lets anyone apply without an account, but if a job seeker is
// logged in we want to know who they are so the application is linked to
// their account. This reads the token when it is there and never blocks.

const jwt = require('jsonwebtoken');

const optionalAuth = (req, res, next) => {
    const header = req.headers.authorization || '';

    const token = header.startsWith('Bearer ') ? header.slice(7) : null;

    if (token) {
        try {
            req.user = jwt.verify(token, process.env.JWT_SECRET);
        } catch (error) {
            // A fake or expired token is simply treated as "not signed in"
        }
    }

    next();
};

module.exports = optionalAuth;
