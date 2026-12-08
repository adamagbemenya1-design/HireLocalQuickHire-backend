// ============================================
//  JOB SEEKER ONLY GUARD
// ============================================
// protect (middleware/auth.js) checks the token and puts the decoded
// payload on req.user. This guard runs after protect and keeps employer
// accounts out of the seeker screens: an employer posts roles, they do
// not apply for them. The rule lives here, on the server, not only in React.

const seekerOnly = (req, res, next) => {
    const role = req.user && req.user.role;

    if (role !== 'jobseeker') {
        return res.status(403).json({
            message: 'Only job seeker accounts can do that'
        });
    }

    next();
};

module.exports = seekerOnly;
