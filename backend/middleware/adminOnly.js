// ============================================
//  ADMIN-ONLY GUARD
// ============================================
// Runs after protect (middleware/auth.js). Every /api/admin route sits
// behind this, so the admin console is unreachable with an employer or
// jobseeker token even if someone guesses a URL.

const adminOnly = (req, res, next) => {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Admin access only' });
    }

    next();
};

module.exports = adminOnly;
