// ========================================
//  END-TO-END API SMOKE TEST
// ========================================
// Exercises the whole hiring journey plus the admin and security rules
// against a running API and the real database. Every record it creates is
// tagged with a run id and deleted at the end, so the board is left clean.
//
// Usage (from backend/, with a server listening on the port):
//   SMOKE_BASE=http://127.0.0.1:5099 node scripts/api-smoke.cjs
//
// Exit code is 0 only when every check passed.

require('dotenv').config();
require('../config/dns');

const mongoose = require('mongoose');
const User = require('../models/user');
const Job = require('../models/job');
const Application = require('../models/application');
const Review = require('../models/review');
const Report = require('../models/report');

const BASE = (process.env.SMOKE_BASE || 'http://127.0.0.1:5099').replace(/\/$/, '');
const RUN = `smoke${Date.now()}`;

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
    if (condition) {
        passed += 1;
        console.log(`  ok   ${name}`);
    } else {
        failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
        console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
    }
}

// A tiny valid PNG (1x1 transparent), used to prove the upload path
// validates real image bytes rather than trusting the filename.
const PNG_1PX = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
);

async function call(path, { method = 'GET', token, body, raw, form } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (form) {
        payload = form;
    } else if (raw !== undefined) {
        headers['Content-Type'] = 'application/octet-stream';
        payload = raw;
    } else if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
    }
    const res = await fetch(BASE + path, { method, headers, body: payload });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
}

async function main() {
    console.log(`\nAPI smoke test against ${BASE}\nrun id ${RUN}\n`);

    // ---------------------------------------------------------------- health
    const health = await call('/api/health');
    check('GET /api/health is 200 and reports the database', health.status === 200 && health.data.db === 'connected', JSON.stringify(health.data));

    // ------------------------------------------------------------- accounts
    const employerEmail = `${RUN}.boss@example.com`;
    const workerEmail = `${RUN}.worker@example.com`;
    const otherEmail = `${RUN}.other@example.com`;

    const employer = await call('/api/auth/signup', {
        method: 'POST',
        body: { name: 'Smoke Chop Bar', email: employerEmail, password: 'smokepass123', role: 'employer' },
    });
    check('employer signup returns 201 + token', employer.status === 201 && Boolean(employer.data.token), JSON.stringify(employer.data));

    // Same address in a different case must be refused: one person, one account.
    const duplicate = await call('/api/auth/signup', {
        method: 'POST',
        body: { name: 'Smoke Duplicate', email: employerEmail.toUpperCase(), password: 'smokepass123', role: 'employer' },
    });
    check('uppercase duplicate email is refused with 400', duplicate.status === 400, `got ${duplicate.status}`);

    const worker = await call('/api/auth/signup', {
        method: 'POST',
        body: {
            name: 'Smoke Worker',
            email: workerEmail,
            password: 'smokepass123',
            role: 'jobseeker',
            phone: '0244000111',
            skills: ['Waiter / Waitress', 'Event staff'],
            area: 'Osu, Accra',
            availability: ['Weekends', 'Evenings'],
        },
    });
    check('worker signup returns 201 + token', worker.status === 201 && Boolean(worker.data.token), JSON.stringify(worker.data));
    check('worker profile keeps skills and area', worker.data.user?.area === 'Osu, Accra' && worker.data.user?.skills?.length === 2, JSON.stringify(worker.data.user));

    const other = await call('/api/auth/signup', {
        method: 'POST',
        body: { name: 'Smoke Other', email: otherEmail, password: 'smokepass123', role: 'jobseeker', phone: '0244000222' },
    });
    check('second worker signup returns 201', other.status === 201);

    const login = await call('/api/auth/login', {
        method: 'POST',
        body: { email: employerEmail.toUpperCase(), password: 'smokepass123' },
    });
    check('login accepts a differently-cased email', login.status === 200 && Boolean(login.data.token), `got ${login.status}`);

    const badLogin = await call('/api/auth/login', {
        method: 'POST',
        body: { email: employerEmail, password: 'wrongpassword' },
    });
    check('wrong password answers 401 with the generic message', badLogin.status === 401 && badLogin.data.message === 'Invalid email or password');

    const employerToken = employer.data.token;
    const workerToken = worker.data.token;
    const otherToken = other.data.token;
    const workerId = worker.data.user.id;

    // ------------------------------------------------------------- profiles
    const profile = await call('/api/auth/me', {
        method: 'PATCH',
        token: workerToken,
        body: { bio: 'Five years waiting tables in Accra.', availability: ['Weekends', 'Evenings', 'Mornings'] },
    });
    check('worker can update their profile', profile.status === 200 && profile.data.user.bio.startsWith('Five years'), JSON.stringify(profile.data));

    const bannedProfileField = await call('/api/auth/me', {
        method: 'PATCH',
        token: workerToken,
        body: { role: 'admin', verified: true },
    });
    check(
        'profile update ignores role and verified',
        bannedProfileField.status === 200 &&
            bannedProfileField.data.user.role === 'jobseeker' &&
            bannedProfileField.data.user.verified === false
    );

    // ------------------------------------------------------- job + apply
    const job = await call('/api/jobs', {
        method: 'POST',
        token: employerToken,
        body: {
            title: 'Two waiters for Saturday',
            location: 'Osu, Accra',
            job_type: 'Casual',
            category: 'Waiter / Waitress',
            pay: 'GHS 180 for the day',
            description: 'Evening service, 6pm to 11pm.',
            start_date: 'Saturday',
            shift: '6pm – 11pm',
            headcount: 2,
        },
    });
    check('employer can post a job with shift details', job.status === 201 && job.data.job.headcount === 2, JSON.stringify(job.data));
    const jobId = job.data.job.id;

    const badCategory = await call('/api/jobs', {
        method: 'POST',
        token: employerToken,
        body: { title: 'Nope', category: 'Astronaut' },
    });
    check('unknown category is refused with 400', badCategory.status === 400, `got ${badCategory.status}`);

    const publicJobs = await call('/api/public/jobs');
    check('public board lists the new job', publicJobs.status === 200 && publicJobs.data.jobs.some((j) => j.id === jobId));

    const workerApply = await call(`/api/jobs/${jobId}/apply`, {
        method: 'POST',
        token: workerToken,
        body: { location: 'Osu, Accra' },
    });
    check('worker one-tap apply returns 201', workerApply.status === 201, JSON.stringify(workerApply.data));

    const duplicateApply = await call(`/api/jobs/${jobId}/apply`, {
        method: 'POST',
        token: workerToken,
        body: { location: 'Osu, Accra' },
    });
    check('second apply is refused with 409', duplicateApply.status === 409, `got ${duplicateApply.status}`);

    const employerApplies = await call(`/api/jobs/${jobId}/apply`, {
        method: 'POST',
        token: employerToken,
        body: { location: 'Osu' },
    });
    check('employer is refused by the seeker guard (403)', employerApplies.status === 403, `got ${employerApplies.status}`);

    const publicApply = await call(`/api/jobs/${jobId}/applications`, {
        method: 'POST',
        body: { name: 'Walk-in Wendy', phone: '0244000333', location: 'Labadi' },
    });
    check('visitor can apply without an account (201)', publicApply.status === 201, JSON.stringify(publicApply.data));

    const missingField = await call(`/api/jobs/${jobId}/applications`, {
        method: 'POST',
        body: { name: 'No Phone' },
    });
    check('incomplete application is refused with 400', missingField.status === 400, `got ${missingField.status}`);

    const applications = await call(`/api/jobs/${jobId}/applications`, { token: employerToken });
    check('employer sees both applicants', applications.status === 200 && applications.data.applications.length === 2);
    const workerApp = applications.data.applications.find((a) => a.seeker_id === workerId);
    check('one-tap application is linked to the worker account', Boolean(workerApp), JSON.stringify(applications.data.applications));
    const walkInApp = applications.data.applications.find((a) => !a.seeker_id);

    // ------------------------------------------------------- hiring journey
    const shortlist = await call(`/api/applications/${workerApp.id}`, {
        method: 'PATCH',
        token: employerToken,
        body: { status: 'shortlisted' },
    });
    check('employer can shortlist', shortlist.status === 200 && shortlist.data.application.status === 'shortlisted');

    const seekerChangesStatus = await call(`/api/applications/${workerApp.id}`, {
        method: 'PATCH',
        token: workerToken,
        body: { status: 'hired' },
    });
    check('worker cannot change their own status (403)', seekerChangesStatus.status === 403, `got ${seekerChangesStatus.status}`);

    const skipOffer = await call(`/api/applications/${workerApp.id}/confirm`, {
        method: 'POST',
        token: employerToken,
    });
    check('hire cannot be confirmed before an accepted offer (409)', skipOffer.status === 409, `got ${skipOffer.status}`);

    const offer = await call(`/api/applications/${workerApp.id}/offer`, {
        method: 'POST',
        token: employerToken,
        body: { pay: 'GHS 180', start_date: 'Saturday 6pm', note: 'Come 30 minutes early.' },
    });
    check('employer can send a hiring offer', offer.status === 200 && offer.data.application.status === 'offer_sent', JSON.stringify(offer.data));

    const offers = await call('/api/my/offers', { token: workerToken });
    check('worker sees the offer waiting for an answer', offers.status === 200 && offers.data.offers.some((o) => o.status === 'offer_sent'));

    const otherAccepts = await call(`/api/applications/${workerApp.id}/offer/respond`, {
        method: 'POST',
        token: otherToken,
        body: { accept: true },
    });
    check('a different worker cannot answer that offer (404)', otherAccepts.status === 404, `got ${otherAccepts.status}`);

    // The decline path: a second worker is offered the same job and says no.
    // A declined offer must not be confirmable, and must be re-offerable.
    const declineApply = await call(`/api/jobs/${jobId}/apply`, {
        method: 'POST',
        token: otherToken,
        body: { location: 'Labadi' },
    });
    const declineAppId = declineApply.data.application?.id;
    await call(`/api/applications/${declineAppId}/offer`, {
        method: 'POST',
        token: employerToken,
        body: { pay: 'GHS 120' },
    });
    const decline = await call(`/api/applications/${declineAppId}/offer/respond`, {
        method: 'POST',
        token: otherToken,
        body: { accept: false },
    });
    check(
        'worker can decline an offer',
        decline.status === 200 && decline.data.application.status === 'offer_declined',
        `${decline.status} ${JSON.stringify(decline.data)}`
    );

    const confirmDeclined = await call(`/api/applications/${declineAppId}/confirm`, {
        method: 'POST',
        token: employerToken,
    });
    check('a declined offer cannot be confirmed as a hire (409)', confirmDeclined.status === 409, `got ${confirmDeclined.status}`);

    const reOffer = await call(`/api/applications/${declineAppId}/offer`, {
        method: 'POST',
        token: employerToken,
        body: { pay: 'GHS 150' },
    });
    check(
        'employer can offer again after a decline',
        reOffer.status === 200 && reOffer.data.application.status === 'offer_sent',
        `got ${reOffer.status}`
    );

    const accept = await call(`/api/applications/${workerApp.id}/offer/respond`, {
        method: 'POST',
        token: workerToken,
        body: { accept: true },
    });
    check('worker accepts the offer', accept.status === 200 && accept.data.application.status === 'offer_accepted');

    const confirm = await call(`/api/applications/${workerApp.id}/confirm`, {
        method: 'POST',
        token: employerToken,
    });
    check('employer confirms the hire', confirm.status === 200 && confirm.data.application.status === 'hired');

    const hiredBoard = await call('/api/public/hired');
    check('confirmed hire appears on the public board', hiredBoard.data.hired.some((h) => h.name === 'Smoke Worker'));

    const reviewTooEarly = await call(`/api/applications/${workerApp.id}/review`, {
        method: 'POST',
        token: employerToken,
        body: { rating: 5 },
    });
    check('review before completion is refused (409)', reviewTooEarly.status === 409, `got ${reviewTooEarly.status}`);

    const complete = await call(`/api/applications/${workerApp.id}/complete`, {
        method: 'POST',
        token: employerToken,
    });
    check('employer marks the work complete', complete.status === 200 && complete.data.application.status === 'completed');

    const review = await call(`/api/applications/${workerApp.id}/review`, {
        method: 'POST',
        token: employerToken,
        body: { rating: 5, comment: 'Turned up early, worked hard.' },
    });
    check('employer can review completed work', review.status === 201, JSON.stringify(review.data));

    const duplicateReview = await call(`/api/applications/${workerApp.id}/review`, {
        method: 'POST',
        token: employerToken,
        body: { rating: 4 },
    });
    check('second review by the same person is refused (409)', duplicateReview.status === 409, `got ${duplicateReview.status}`);

    const badRating = await call(`/api/applications/${workerApp.id}/review`, {
        method: 'POST',
        token: workerToken,
        body: { rating: 9 },
    });
    check('rating outside 1-5 is refused (400)', badRating.status === 400, `got ${badRating.status}`);

    const workerReviewsBusiness = await call(`/api/applications/${workerApp.id}/review`, {
        method: 'POST',
        token: workerToken,
        body: { rating: 4, comment: 'Paid on time.' },
    });
    check('worker can review the business', workerReviewsBusiness.status === 201, JSON.stringify(workerReviewsBusiness.data));

    const workerProfile = await call(`/api/public/workers/${workerId}`);
    check(
        'public worker profile shows the new rating',
        workerProfile.status === 200 && workerProfile.data.worker.rating_avg === 5 && workerProfile.data.reviews.length === 1,
        JSON.stringify(workerProfile.data.worker)
    );
    check('public worker profile hides the email', workerProfile.data.worker.email === undefined);

    const filteredWorkers = await call('/api/public/workers?skill=waiter&area=osu');
    check('worker search filters by skill and area', filteredWorkers.status === 200 && filteredWorkers.data.workers.some((w) => w.id === workerId));

    const noMatch = await call('/api/public/workers?skill=astronaut');
    check('worker search with no match returns an empty list', noMatch.status === 200 && noMatch.data.workers.length === 0);

    // -------------------------------------------------------- notifications
    const myApps = await call('/api/my/applications', { token: workerToken });
    check(
        'worker application list carries the final status',
        myApps.status === 200 && myApps.data.applications.some((a) => a.status === 'completed'),
        JSON.stringify(myApps.data)
    );

    // ------------------------------------------------------------- reports
    const report = await call('/api/reports', {
        method: 'POST',
        token: otherToken,
        body: { target_type: 'job', target_id: jobId, reason: 'Fake job', details: 'Asks for a fee.' },
    });
    check('signed-in user can report a job', report.status === 201, JSON.stringify(report.data));

    const repeatReport = await call('/api/reports', {
        method: 'POST',
        token: otherToken,
        body: { target_type: 'job', target_id: jobId, reason: 'Fake job' },
    });
    check('the same report twice is refused (409)', repeatReport.status === 409, `got ${repeatReport.status}`);

    const anonymousReport = await call('/api/reports', {
        method: 'POST',
        body: { target_type: 'job', target_id: jobId, reason: 'Fake job' },
    });
    check('anonymous report is refused (401)', anonymousReport.status === 401, `got ${anonymousReport.status}`);

    const badReportTarget = await call('/api/reports', {
        method: 'POST',
        token: otherToken,
        body: { target_type: 'job', target_id: '507f1f77bcf86cd799439011', reason: 'Fake job' },
    });
    check('report about a missing job is 404', badReportTarget.status === 404, `got ${badReportTarget.status}`);

    // ------------------------------------------------------------- uploads
    const form = new FormData();
    form.append('image', new Blob([PNG_1PX], { type: 'image/png' }), 'photo.png');
    const upload = await call('/api/uploads/avatar', {
        method: 'POST',
        token: workerToken,
        form,
    });
    check(
        'avatar upload answers 503 while Cloudinary keys are absent',
        upload.status === 503 && /CLOUDINARY_CLOUD_NAME/.test(upload.data.message || ''),
        `${upload.status} ${JSON.stringify(upload.data)}`
    );

    const notAnImage = new FormData();
    notAnImage.append('image', new Blob([Buffer.from('hello')], { type: 'text/plain' }), 'notes.txt');
    const badUpload = await call('/api/uploads/avatar', { method: 'POST', token: workerToken, form: notAnImage });
    check('non-image upload is refused (400)', badUpload.status === 400, `got ${badUpload.status}`);

    // 3 MB of real PNG bytes: multer's 2 MB cap must stop it before the
    // controller runs, and answer 413 rather than a generic 400.
    const tooBig = new FormData();
    const bigPng = Buffer.concat([PNG_1PX, Buffer.alloc(3 * 1024 * 1024, 0)]);
    tooBig.append('image', new Blob([bigPng], { type: 'image/png' }), 'huge.png');
    const oversize = await call('/api/uploads/avatar', { method: 'POST', token: workerToken, form: tooBig });
    check('an image over 2 MB is refused (413)', oversize.status === 413, `got ${oversize.status}`);

    // --------------------------------------------------------------- admin
    // Promote the third account straight in the database, which is the only
    // way an admin exists (the public signup refuses the role).
    await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
    });
    await User.updateOne({ email: otherEmail }, { $set: { role: 'admin' } });
    await mongoose.connection.close();

    const adminLogin = await call('/api/auth/login', {
        method: 'POST',
        body: { email: otherEmail, password: 'smokepass123' },
    });
    check('admin can log in', adminLogin.status === 200 && adminLogin.data.user.role === 'admin');
    const adminToken = adminLogin.data.token;

    const adminBlocked = await call('/api/admin/stats', { token: workerToken });
    check('worker is refused the admin API (403)', adminBlocked.status === 403, `got ${adminBlocked.status}`);

    const anonymousAdmin = await call('/api/admin/stats');
    check('anonymous admin call is refused (401)', anonymousAdmin.status === 401, `got ${anonymousAdmin.status}`);

    const stats = await call('/api/admin/stats', { token: adminToken });
    check(
        'admin stats are real counts',
        stats.status === 200 && stats.data.stats.employers >= 1 && stats.data.stats.applications >= 2,
        JSON.stringify(stats.data)
    );

    const adminUsers = await call(`/api/admin/users?q=${RUN}`, { token: adminToken });
    check('admin can search accounts', adminUsers.status === 200 && adminUsers.data.users.length === 3, JSON.stringify(adminUsers.data.total));

    const verify = await call(`/api/admin/users/${employer.data.user.id}`, {
        method: 'PATCH',
        token: adminToken,
        body: { verified: true },
    });
    check('admin can verify an employer', verify.status === 200 && verify.data.user.verified === true);

    const verifyWorker = await call(`/api/admin/users/${workerId}`, {
        method: 'PATCH',
        token: adminToken,
        body: { verified: true },
    });
    check('only employers can be verified (400)', verifyWorker.status === 400, `got ${verifyWorker.status}`);

    const suspend = await call(`/api/admin/users/${workerId}`, {
        method: 'PATCH',
        token: adminToken,
        body: { suspended: true },
    });
    check('admin can suspend an account', suspend.status === 200);

    const suspendedCall = await call('/api/my/applications', { token: workerToken });
    check('a suspended account is blocked immediately (403)', suspendedCall.status === 403, `got ${suspendedCall.status}`);

    await call(`/api/admin/users/${workerId}`, {
        method: 'PATCH',
        token: adminToken,
        body: { suspended: false },
    });

    const adminJobs = await call(`/api/admin/jobs?q=waiters`, { token: adminToken });
    check('admin can list jobs', adminJobs.status === 200 && adminJobs.data.jobs.some((j) => j.id === jobId));

    const remove = await call(`/api/admin/jobs/${jobId}/moderate`, {
        method: 'PATCH',
        token: adminToken,
        body: { moderation: 'removed', note: 'Reported as fake' },
    });
    check('admin can take a job down', remove.status === 200 && remove.data.job.moderation === 'removed');

    const removedPublic = await call(`/api/jobs/${jobId}`);
    check('a removed job disappears from the public page (404)', removedPublic.status === 404, `got ${removedPublic.status}`);

    const reopenRemoved = await call(`/api/jobs/${jobId}`, {
        method: 'PATCH',
        token: employerToken,
        body: { status: 'open' },
    });
    check('an employer cannot reopen a removed job (403)', reopenRemoved.status === 403, `got ${reopenRemoved.status}`);

    const restore = await call(`/api/admin/jobs/${jobId}/moderate`, {
        method: 'PATCH',
        token: adminToken,
        body: { moderation: 'live', note: 'Checked, legitimate' },
    });
    check('admin can restore a job', restore.status === 200 && restore.data.job.moderation === 'live');

    const adminReports = await call('/api/admin/reports?status=open', { token: adminToken });
    check('admin sees the open report', adminReports.status === 200 && adminReports.data.reports.some((r) => r.reason === 'Fake job'));
    const reportId = adminReports.data.reports[0]?.id;

    const resolve = await call(`/api/admin/reports/${reportId}`, {
        method: 'PATCH',
        token: adminToken,
        body: { status: 'dismissed', note: 'Job was legitimate.' },
    });
    check('admin can dismiss a report', resolve.status === 200 && resolve.data.status === 'dismissed');

    const selfDelete = await call(`/api/admin/users/${other.data.user.id}`, {
        method: 'DELETE',
        token: adminToken,
    });
    check('an admin cannot delete their own account (400)', selfDelete.status === 400, `got ${selfDelete.status}`);

    // ------------------------------------------------------ other security
    const noToken = await call('/api/jobs');
    check('employer job list without a token is 401', noToken.status === 401, `got ${noToken.status}`);

    const badToken = await call('/api/jobs', { token: 'not-a-real-token' });
    check('a forged token is 401', badToken.status === 401, `got ${badToken.status}`);

    const seekerOnEmployerRoute = await call('/api/dashboard/summary', { token: workerToken });
    check('a worker is refused the employer dashboard (403)', seekerOnEmployerRoute.status === 403, `got ${seekerOnEmployerRoute.status}`);

    const badJson = await fetch(`${BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{not json',
    });
    check('invalid JSON answers 400', badJson.status === 400, `got ${badJson.status}`);

    const missingRoute = await call('/api/nothing-here');
    check('unknown endpoint answers JSON 404', missingRoute.status === 404 && typeof missingRoute.data.message === 'string');

    // ------------------------------------------------------------ cleanup
    console.log('\nCleaning up test records...');
    await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
    });

    const users = await User.find({ email: new RegExp(`^${RUN}`) }).select('_id');
    const userIds = users.map((u) => u._id);
    const jobs = await Job.find({ employer: { $in: userIds } }).select('_id');
    const jobIds = jobs.map((j) => j._id);

    await Promise.all([
        Application.deleteMany({ $or: [{ job: { $in: jobIds } }, { seeker: { $in: userIds } }] }),
        Review.deleteMany({ $or: [{ subject: { $in: userIds } }, { author: { $in: userIds } }] }),
        Report.deleteMany({ $or: [{ reporter: { $in: userIds } }, { target_id: { $in: [...jobIds, ...userIds] } }] }),
        Job.deleteMany({ _id: { $in: jobIds } }),
        User.deleteMany({ _id: { $in: userIds } }),
    ]);

    await mongoose.connection.close();
    console.log('Cleanup done.');

    // -------------------------------------------------------------- report
    console.log(`\n${passed} checks passed, ${failures.length} failed`);
    if (failures.length) {
        failures.forEach((f) => console.log(`  - ${f}`));
        process.exit(1);
    }
}

main().catch(async (error) => {
    console.error('\nThe smoke test crashed:', error.message);
    await mongoose.connection.close().catch(() => {});
    process.exit(1);
});
