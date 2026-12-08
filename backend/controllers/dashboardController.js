// Import the models this controller counts
const Job = require('../models/job');
const Application = require('../models/application');

// GET /api/dashboard/summary
// The four numbers above the job list on the employer dashboard
const getSummary = async (req, res) => {
    try {
        // Only this employer's jobs count towards their numbers
        const jobs = await Job.find({ employer: req.user.id }).select('_id status');
        const jobIds = jobs.map((job) => job._id);

        const applications = await Application.countDocuments({ job: { $in: jobIds } });
        const newApplications = await Application.countDocuments({
            job: { $in: jobIds },
            status: 'new',
        });

        res.status(200).json({
            summary: {
                jobs: jobs.length,
                openJobs: jobs.filter((job) => job.status === 'open').length,
                applications,
                newApplications,
            },
        });
    } catch (error) {
        console.error('[api] Could not load your dashboard summary:', error.message);
        res.status(500).json({ message: 'Could not load your dashboard summary' });
    }
};

module.exports = { getSummary };
