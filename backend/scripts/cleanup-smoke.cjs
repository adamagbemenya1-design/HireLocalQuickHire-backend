// One-off cleanup for records left behind by an interrupted smoke run.
// Every smoke account's email starts with "smoke", and every application it
// made carries the same prefix, so nothing belonging to a real person matches.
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

    const users = await User.find({ email: /^smoke/i }).select('_id');
    const userIds = users.map((u) => u._id);

    const jobs = await Job.find({
        $or: [{ employer: { $in: userIds } }, { title: /^smoke/i }],
    }).select('_id');
    const jobIds = jobs.map((j) => j._id);

    const emailApp = await Application.find({ $or: [{ email: /^smoke/i }, { name: /^smoke/i }] }).select('_id');

    const results = await Promise.all([
        Application.deleteMany({
            $or: [
                { _id: { $in: emailApp.map((a) => a._id) } },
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
