// Import jsonwebtoken so we can check the token the frontend sends back
const jwt = require('jsonwebtoken');

const User = require('../models/user');

// ============================================
//  SIGNED-IN GUARD
// ============================================
// Any route that needs a signed-in user goes through this function first.
// The frontend sends:  Authorization: Bearer <token>
//
// The token only carries the account id. The role, suspension flag and
// verification badge are read from the database on every request, so an
// admin changing a role or suspending an account takes effect immediately
// instead of waiting for the token to expire.

const protect = async (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;

    if (!token) {
        return res.status(401).json({ message: 'Please log in first' });
    }

    let decoded;
    try {
        // jwt.verify throws when the token is fake or past its 7 day expiry
        decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
        return res.status(401).json({
            message: 'Your session has expired. Please log in again.',
        });
    }

    try {
        const user = await User.findById(decoded.id).select(
            'name email phone role skills area availability bio avatar_url verified suspended rating_avg review_count createdAt'
        );

        if (!user) {
            return res.status(401).json({ message: 'That account no longer exists' });
        }

        if (user.suspended) {
            return res.status(403).json({
                message: 'This account has been suspended. Contact support if you think that is a mistake.',
            });
        }

        // Everything downstream reads req.user.id and req.user.role.
        req.user = {
            id: user._id.toString(),
            role: user.role,
            name: user.name,
            email: user.email,
            verified: Boolean(user.verified),
        };
        req.account = user;
        next();
    } catch (error) {
        console.error('[auth] could not load the account:', error.message);
        return res.status(500).json({ message: 'We could not check your account right now. Check your connection and try again.' });
    }
};

module.exports = protect;
