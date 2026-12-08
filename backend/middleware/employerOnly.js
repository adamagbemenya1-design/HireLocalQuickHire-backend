// ============================================
//  EMPLOYER-ONLY GUARD
// ============================================
// protect (middleware/auth.js) checks the token and puts the decoded
// payload on req.user, e.g. { id, role }. This second guard runs after
// protect and stops job seekers from posting or editing jobs, so the
// restriction exists on the server and not only in the React screens.

const employerOnly = (req, res, next) => {
    const role = req.user && req.user.role;

    if (role !== 'employer' && role !== 'admin') {
        return res.status(403).json({
            message: 'Only employer accounts can do that'
        });
    }

    next();
};

module.exports = employerOnly;
