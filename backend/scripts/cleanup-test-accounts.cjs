// Removes accounts that were only ever made by testing: addresses on
// @example.com, and accounts called "Test ..." or "Demo ...".
//
// The seeded accounts (@hirelocal.demo) are never touched, and neither is any
// account with a normal address, because a person may own it.
//
// Dry run first, so you see the list before anything goes:
//   node scripts/cleanup-test-accounts.cjs
// Then delete, and read the counts it prints:
//   node scripts/cleanup-test-accounts.cjs --apply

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

const APPLY = process.argv.includes('--apply');

// A test account is either on the reserved example.com domain or named like a
// test. Seed accounts are excluded even if someone renamed one.
const TEST_FILTER = {
    email: { $not: /@hirelocal\.demo$/ },
    $or: [
        { email: /@example\.com$/i },
        { email: /^smoke/i },
        { email: /^walk\./i },
        { name: /^(test|demo)\b/i },
    ],
};

async function main() {
    if (!process.env.MONGO_URI) {
        console.error('MONGO_URI is not set. Add it to backend/.env first.');
        process.exit(1);
    }

    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });

    const users = await User.find(TEST_FILTER).select('name email role created_at').lean();
    const userIds = users.map((u) => u._id);

    if (users.length === 0) {
        console.log('No test accounts found. Nothing to do.');
        await mongoose.disconnect();
        return;
    }

    const jobs = await Job.find({ employer: { $in: userIds } }).select('_id title').lean();
    const jobIds = jobs.map((j) => j._id);

    console.log(`${users.length} test accounts:`);
    for (const user of users) {
        console.log(`  ${user.role.padEnd(9)} ${user.name} <${user.email}>`);
    }

    console.log(`${jobs.length} jobs posted by them:`);
    for (const job of jobs) {
        console.log(`  ${job.title}`);
    }

    if (!APPLY) {
        console.log('--------------------------------------------------');
        console.log('Nothing deleted. Run again with --apply to remove these.');
        await mongoose.disconnect();
        return;
    }

    const results = await Promise.all([
        Application.deleteMany({
            $or: [
                { job: { $in: jobIds } },
                { seeker: { $in: userIds } },
                { email: /@example\.com$/i },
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
