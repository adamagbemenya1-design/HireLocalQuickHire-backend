// Removes the records created by the browser walkthrough (accounts tagged
// walk.*, plus the applications and report made against the shift one of them
// posted). Every walkthrough address starts with "walk.", and the job is
// matched through its employer, so nothing belonging to a real person matches.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
// Same SRV/TXT helper the server loads: some networks cannot resolve the
// Atlas TXT record over plain DNS, and mongoose needs it to connect.
require('../config/dns');

const mongoose = require('mongoose');
const User = require('../models/user');
const Job = require('../models/job');
const Application = require('../models/application');
const Review = require('../models/review');
const Report = require('../models/report');

async function main() {
    await mongoose.connect(process.env.MONGO_URI);

    const users = await User.find({ email: /^walk\./i }).select('_id');
    const userIds = users.map((u) => u._id);

    const jobs = await Job.find({ employer: { $in: userIds } }).select('_id');
    const jobIds = jobs.map((j) => j._id);

    // the visitor who applied without an account, matched by the phone number
    // typed into the public apply form
    const visitorApps = await Application.find({ phone: '0244000111' }).select('_id');

    const results = await Promise.all([
        Application.deleteMany({
            $or: [
                { _id: { $in: visitorApps.map((a) => a._id) } },
                { job: { $in: jobIds } },
                { seeker: { $in: userIds } },
            ],
        }),
        Review.deleteMany({
            $or: [
                { author: { $in: userIds } },
                { subject: { $in: userIds } },
                { job: { $in: jobIds } },
            ],
        }),
        Report.deleteMany({
            $or: [
                { reporter: { $in: userIds } },
                { target_id: { $in: [...userIds, ...jobIds] } },
            ],
        }),
        Job.deleteMany({ _id: { $in: jobIds } }),
        User.deleteMany({ _id: { $in: userIds } }),
    ]);

    const [apps, reviews, reports, jobCount, userCount] = results.map((r) => r.deletedCount);
    console.log(
        `removed ${userCount} users, ${jobCount} jobs, ${apps} applications, ${reviews} reviews, ${reports} reports`
    );

    await mongoose.disconnect();
}

main().catch((error) => {
    console.error('cleanup failed:', error.message);
    process.exit(1);
});
