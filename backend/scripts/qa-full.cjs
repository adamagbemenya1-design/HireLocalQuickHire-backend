// Full end-to-end test of the API, the way a real person would use the app.
//
// It makes two accounts, posts a job, applies as a guest and as the worker,
// walks the whole hire to a review, then tries the things that must be
// refused: another person's job, a bad password, an admin route, a non-image
// upload. It deletes every record it made at the end.
//
// Needs the API running (default http://127.0.0.1:5000):
//   node scripts/qa-full.cjs
//   QA_BASE=https://hirelocalquickhire-backend.onrender.com/api node scripts/qa-full.cjs

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
require('../config/dns');

const mongoose = require('mongoose');

const BASE = (process.env.QA_BASE || 'http://127.0.0.1:5000/api').replace(/\/$/, '');
const STAMP = Date.now().toString(36);
const MARK = `qa${STAMP}`;
const PASSWORD = 'Qa-Test-2026!';

const User = require('../models/user');
const Job = require('../models/job');
const Application = require('../models/application');
const Review = require('../models/review');
const Report = require('../models/report');

const results = [];
let failed = 0;

const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    if (!ok) failed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`);
};

const call = async (method, path, { token, body, raw } = {}) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${BASE}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });

    const text = await res.text();
    let data = null;
    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = text;
    }
    return { status: res.status, data, headers: res.headers };
};

const msg = (r) => (r.data && r.data.message) || '';

async function waitForDb() {
    for (let i = 0; i < 30; i += 1) {
        try {
            const r = await call('GET', '/health');
            if (r.status === 200 && r.data && r.data.db === 'connected') return true;
        } catch {
            // server not up yet
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    return false;
}

async function main() {
    console.log(`Testing ${BASE}\n`);

    // ---------------------------------------------------------------
    // 1. The API is up and the database answers
    // ---------------------------------------------------------------
    const up = await waitForDb();
    check('API and database are up', up, up ? '' : 'health did not report a connected database');
    if (!up) {
        console.log('\nStopped: the API could not reach the database.');
        process.exit(1);
    }

    const notFound = await call('GET', '/no-such-endpoint');
    check('Unknown API path answers a JSON 404', notFound.status === 404 && msg(notFound), String(notFound.status));

    // ---------------------------------------------------------------
    // 2. Signup refuses the wrong things
    // ---------------------------------------------------------------
    let r = await call('POST', '/auth/signup', { body: { name: '', email: '', password: '', role: '' } });
    check('Signup with empty fields is refused', r.status === 400, String(r.status));

    r = await call('POST', '/auth/signup', {
        body: { name: 'Bad Mail', email: 'not-an-email', password: PASSWORD, role: 'jobseeker' },
    });
    check('Signup with a bad email is refused', r.status === 400 && /valid email/i.test(msg(r)), msg(r));

    r = await call('POST', '/auth/signup', {
        body: { name: 'Short Pass', email: `${MARK}.short@example.com`, password: '123', role: 'jobseeker' },
    });
    check('Signup with a short password is refused', r.status === 400 && /6 characters/i.test(msg(r)), msg(r));

    r = await call('POST', '/auth/signup', {
        body: { name: 'Fake Admin', email: `${MARK}.admin@example.com`, password: PASSWORD, role: 'admin' },
    });
    check('Signup cannot create an admin account', r.status === 400, msg(r));

    // ---------------------------------------------------------------
    // 3. Two real accounts
    // ---------------------------------------------------------------
    const seekerEmail = `${MARK}.worker@example.com`;
    r = await call('POST', '/auth/signup', {
        body: {
            name: 'QA Worker',
            email: seekerEmail,
            password: PASSWORD,
            role: 'jobseeker',
            phone: '0244000001',
            area: 'Osu',
            skills: 'Waiter, Cleaner',
        },
    });
    const workerToken = r.data && r.data.token;
    check('A worker can sign up', r.status === 201 && Boolean(workerToken), msg(r) || String(r.status));
    const workerId = r.data && r.data.user ? r.data.user._id || r.data.user.id : null;

    const employerEmail = `${MARK}.boss@example.com`;
    r = await call('POST', '/auth/signup', {
        body: { name: 'QA Cafe', email: employerEmail, password: PASSWORD, role: 'employer', phone: '0244000002' },
    });
    const bossToken = r.data && r.data.token;
    check('A business can sign up', r.status === 201 && Boolean(bossToken), msg(r) || String(r.status));

    r = await call('POST', '/auth/signup', {
        body: { name: 'Second Boss', email: `${MARK}.boss2@example.com`, password: PASSWORD, role: 'employer' },
    });
    const otherBossToken = r.data && r.data.token;
    check('A second business can sign up', r.status === 201 && Boolean(otherBossToken), msg(r) || String(r.status));

    // ---------------------------------------------------------------
    // 4. Signup and login do not leak which emails exist
    // ---------------------------------------------------------------
    r = await call('POST', '/auth/signup', {
        body: { name: 'QA Worker Again', email: seekerEmail, password: PASSWORD, role: 'jobseeker' },
    });
    const takenText = msg(r);
    check('Signup on a taken email is refused', r.status === 400, takenText);
    check(
        'The taken-email message does not confirm the account',
        /could not create an account/i.test(takenText) && !/already exists/i.test(takenText),
        takenText
    );

    r = await call('POST', '/auth/login', { body: { email: seekerEmail, password: 'wrong-password' } });
    const wrongPass = { status: r.status, text: msg(r) };
    r = await call('POST', '/auth/login', { body: { email: `${MARK}.nobody@example.com`, password: PASSWORD } });
    check(
        'Wrong password and unknown email give the same answer',
        wrongPass.status === 401 && r.status === 401 && wrongPass.text === msg(r),
        `${wrongPass.status}/${r.status}`
    );

    r = await call('POST', '/auth/login', { body: { email: seekerEmail.toUpperCase(), password: PASSWORD } });
    check('Login works, and the email case does not matter', r.status === 200 && r.data.token, msg(r) || String(r.status));

    r = await call('GET', '/auth/me');
    check('A page load without a token cannot read a profile', r.status === 401, String(r.status));

    r = await call('GET', '/auth/me', { token: workerToken });
    check('The signed-in profile loads', r.status === 200 && r.data.user && r.data.user.email === seekerEmail, msg(r));

    r = await call('PATCH', '/auth/me', { token: workerToken, body: { phone: '0244000001', area: 'Osu', bio: 'QA test profile.' } });
    check('A worker can edit their profile', r.status === 200, msg(r) || String(r.status));

    // ---------------------------------------------------------------
    // 5. The employer posts a job
    // ---------------------------------------------------------------
    r = await call('POST', '/jobs', { token: bossToken, body: { title: '' } });
    check('A job with no title is refused', r.status === 400, msg(r));

    r = await call('POST', '/jobs', {
        token: bossToken,
        body: { title: 'QA Waiter', category: 'Not A Category' },
    });
    check('A job with a made-up category is refused', r.status === 400, msg(r));

    r = await call('POST', '/jobs', { token: bossToken, body: { title: 'QA Waiter', headcount: 0 } });
    check('A job for zero people is refused', r.status === 400, msg(r));

    r = await call('POST', '/jobs', { token: workerToken, body: { title: 'Worker cannot post' } });
    check('A worker account cannot post a job', r.status === 403, msg(r) || String(r.status));

    r = await call('POST', '/jobs', {
        token: bossToken,
        body: {
            title: `QA Waiter ${STAMP}`,
            location: 'Osu',
            job_type: 'Part-time',
            category: 'Waiter / Waitress',
            pay: 'GHS 120 a shift',
            description: 'Test role made by the QA run.',
            start_date: 'Tomorrow',
            headcount: 2,
        },
    });
    const jobId = r.data && r.data.job ? r.data.job._id || r.data.job.id : null;
    check('A business can post a job', r.status === 201 && Boolean(jobId), msg(r) || String(r.status));

    r = await call('GET', `/jobs/${jobId}`);
    check('The shared job page loads for a visitor', r.status === 200 && r.data.job && r.data.job.title.includes(STAMP), msg(r));

    r = await call('GET', `/jobs/${jobId}`, { token: otherBossToken });
    check('Another business can read the same public job', r.status === 200, String(r.status));

    r = await call('PATCH', `/jobs/${jobId}`, { token: otherBossToken, body: { title: 'Hijacked' } });
    check('Another business cannot edit the job', r.status === 404, msg(r) || String(r.status));

    // ---------------------------------------------------------------
    // 6. Applying
    // ---------------------------------------------------------------
    r = await call('POST', `/jobs/${jobId}/applications`, { body: { name: 'Guest Person' } });
    check('A guest application with no phone is refused', r.status === 400, msg(r));

    r = await call('POST', `/jobs/${jobId}/applications`, {
        body: { name: 'Guest Person', phone: '0244000003', location: 'Tema' },
    });
    const guestAppId = r.data && r.data.application ? r.data.application._id || r.data.application.id : null;
    check('A visitor can apply without an account', r.status === 201 && Boolean(guestAppId), msg(r) || String(r.status));

    r = await call('POST', `/jobs/${jobId}/applications`, {
        body: { name: 'Guest Person', phone: '0244000003', location: 'Tema' },
    });
    check('The same guest cannot apply twice', r.status === 409, msg(r));

    r = await call('POST', `/jobs/${jobId}/apply`, { token: workerToken, body: { location: 'Osu' } });
    const workerAppId = r.data && r.data.application ? r.data.application._id || r.data.application.id : null;
    check('A signed-in worker applies in one tap', r.status === 201 && Boolean(workerAppId), msg(r) || String(r.status));

    r = await call('POST', `/jobs/${jobId}/apply`, { token: workerToken, body: { location: 'Osu' } });
    check('The same worker cannot apply twice', r.status === 409, msg(r));

    r = await call('POST', `/jobs/${jobId}/apply`, { token: bossToken, body: {} });
    check('An employer cannot apply to a job', r.status === 403, msg(r) || String(r.status));

    r = await call('GET', `/jobs/${jobId}/applications`, { token: bossToken });
    const applicantCount = r.data && r.data.applications ? r.data.applications.length : -1;
    check('The business sees both applicants', r.status === 200 && applicantCount === 2, `count ${applicantCount}`);

    r = await call('GET', `/jobs/${jobId}/applications`, { token: otherBossToken });
    check('Another business cannot see the applicants', r.status === 404 || r.status === 403, String(r.status));

    r = await call('GET', '/my/applications', { token: workerToken });
    check('The worker sees their own application', r.status === 200 && Array.isArray(r.data.applications), msg(r));

    r = await call('GET', '/my/applications', { token: bossToken });
    check('An employer cannot read the worker list', r.status === 403, String(r.status));

    // ---------------------------------------------------------------
    // 7. The whole hire, from shortlist to review
    // ---------------------------------------------------------------
    r = await call('PATCH', `/applications/${workerAppId}`, { token: bossToken, body: { status: 'hired' } });
    check('A made-up application status is refused', r.status === 400, msg(r));

    r = await call('PATCH', `/applications/${workerAppId}`, { token: otherBossToken, body: { status: 'shortlisted' } });
    check('Another business cannot move the applicant', r.status === 404, msg(r));

    r = await call('PATCH', `/applications/${workerAppId}`, { token: bossToken, body: { status: 'shortlisted' } });
    check('The business can shortlist an applicant', r.status === 200, msg(r) || String(r.status));

    r = await call('POST', `/applications/${workerAppId}/confirm`, { token: bossToken });
    check('A hire cannot be confirmed before an offer', r.status === 409, msg(r));

    r = await call('POST', `/applications/${workerAppId}/offer`, { token: bossToken, body: { pay: '', start_date: 'Friday' } });
    check('An offer with no pay is refused', r.status === 400, msg(r));

    r = await call('POST', `/applications/${workerAppId}/offer`, {
        token: otherBossToken,
        body: { pay: 'GHS 100' },
    });
    check('Another business cannot send the offer', r.status === 404, msg(r) || String(r.status));

    r = await call('POST', `/applications/${workerAppId}/offer`, {
        token: bossToken,
        body: { pay: 'GHS 120 a shift', start_date: 'Friday', note: 'Come at 9.' },
    });
    check('The business can send an offer', r.status === 200, msg(r) || String(r.status));

    r = await call('GET', '/my/offers', { token: workerToken });
    const offerCount = r.data && r.data.offers ? r.data.offers.length : -1;
    check('The worker sees the offer waiting', r.status === 200 && offerCount === 1, `count ${offerCount}`);

    r = await call('POST', `/applications/${workerAppId}/offer/respond`, { token: bossToken, body: { accept: true } });
    check('An employer cannot answer the offer for the worker', r.status === 404 || r.status === 403, String(r.status));

    r = await call('POST', `/applications/${workerAppId}/offer/respond`, { token: workerToken, body: { accept: true } });
    check('The worker can accept the offer', r.status === 200, msg(r) || String(r.status));

    r = await call('POST', `/applications/${workerAppId}/confirm`, { token: bossToken });
    check('The business can confirm the hire', r.status === 200, msg(r) || String(r.status));

    r = await call('POST', `/applications/${workerAppId}/complete`, { token: otherBossToken });
    check('Another business cannot mark it complete', r.status === 404, msg(r));

    r = await call('POST', `/applications/${workerAppId}/complete`, { token: bossToken });
    check('The business can mark the work complete', r.status === 200, msg(r) || String(r.status));

    r = await call('POST', `/applications/${workerAppId}/review`, { token: bossToken, body: { rating: 9 } });
    check('A rating above 5 is refused', r.status === 400, msg(r));

    r = await call('POST', `/applications/${workerAppId}/review`, {
        token: bossToken,
        body: { rating: 5, comment: 'QA review, good worker.' },
    });
    check('The business can review the worker', r.status === 201, msg(r) || String(r.status));

    r = await call('POST', `/applications/${workerAppId}/review`, {
        token: bossToken,
        body: { rating: 4, comment: 'Second try.' },
    });
    check('The business cannot review the same hire twice', r.status === 409, msg(r));

    r = await call('POST', `/applications/${workerAppId}/review`, {
        token: workerToken,
        body: { rating: 4, comment: 'QA review of the business.' },
    });
    check('The worker can review the business', r.status === 201, msg(r) || String(r.status));

    r = await call('POST', `/applications/${guestAppId}/review`, { token: bossToken, body: { rating: 3 } });
    // not completed yet, so the completion check answers first - still no rating
    check('A guest application cannot be rated', r.status === 409, msg(r));

    // ---------------------------------------------------------------
    // 8. The public board after the hire
    // ---------------------------------------------------------------
    r = await call('GET', '/public/workers?limit=200&page=1');
    const limitUsed = r.data && r.data.limit;
    check('The worker list caps how many it returns', r.status === 200 && limitUsed <= 60, `limit ${limitUsed}`);
    check(
        'Every worker on the board has a photo',
        r.status === 200 && r.data.workers.every((w) => Boolean(w.avatar_url)),
        `${r.data && r.data.workers ? r.data.workers.filter((w) => !w.avatar_url).length : '?'} without a photo`
    );

    r = await call('GET', `/public/workers/${workerId}/reviews`);
    check('Public reviews load for a worker', r.status === 200 && Array.isArray(r.data.reviews), msg(r) || String(r.status));

    if (workerId) {
        r = await call('GET', `/public/workers/${workerId}`);
        check('The public worker profile loads', r.status === 200, msg(r) || String(r.status));
    }

    r = await call('GET', '/public/jobs?limit=200');
    check('The job board caps its page size', r.status === 200 && r.data.limit <= 60, `limit ${r.data && r.data.limit}`);

    r = await call('GET', '/public/hired');
    check('The recent hires list loads', r.status === 200, msg(r) || String(r.status));

    // ---------------------------------------------------------------
    // 9. Reports, moderation, admin door
    // ---------------------------------------------------------------
    r = await call('POST', '/reports', { body: { target_type: 'job', target_id: jobId, reason: 'Fake job' } });
    check('A report needs an account', r.status === 401, String(r.status));

    r = await call('POST', '/reports', {
        token: workerToken,
        body: { target_type: 'job', target_id: jobId, reason: 'Fake job', details: 'QA report.' },
    });
    check('A signed-in person can report a job', r.status === 201 || r.status === 200, msg(r) || String(r.status));

    r = await call('POST', '/reports', {
        token: workerToken,
        body: { target_type: 'user', target_id: workerId, reason: 'Fake job' },
    });
    check('A person cannot report their own account', r.status === 400, msg(r));

    r = await call('GET', '/admin/stats', { token: bossToken });
    check('A normal account cannot open the admin console', r.status === 403, msg(r) || String(r.status));
    r = await call('GET', '/admin/stats');
    check('The admin console needs a token', r.status === 401, String(r.status));

    // ---------------------------------------------------------------
    // 10. Password reset and photo upload, with both services off
    // ---------------------------------------------------------------
    r = await call('POST', '/auth/forgot-password', { body: { email: seekerEmail } });
    if (r.status === 503) {
        check('Forgot-password says plainly that email is off', /not set up|not switched on|email/i.test(msg(r)), msg(r));
    } else {
        check('Forgot-password answers without saying who has an account', r.status === 200, String(r.status));
    }

    r = await call('POST', '/auth/reset-password', { body: { token: 'made-up-token', password: PASSWORD } });
    check('A made-up reset token is refused', r.status === 400, msg(r) || String(r.status));

    const form = new FormData();
    form.append('image', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0, 1, 2, 3])], { type: 'image/jpeg' }), 'photo.jpg');
    let uploadRes = await fetch(`${BASE}/uploads/avatar`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${workerToken}` },
        body: form,
    });
    let uploadText = await uploadRes.text();
    check(
        'A photo upload with no image host says so',
        uploadRes.status === 201 || uploadRes.status === 503,
        `${uploadRes.status} ${uploadText.slice(0, 120)}`
    );

    const badForm = new FormData();
    badForm.append('image', new Blob([Buffer.from('this is not an image')], { type: 'image/jpeg' }), 'fake.jpg');
    uploadRes = await fetch(`${BASE}/uploads/avatar`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${workerToken}` },
        body: badForm,
    });
    uploadText = await uploadRes.text();
    check('A file that only pretends to be a photo is refused', uploadRes.status === 400, `${uploadRes.status} ${uploadText.slice(0, 120)}`);

    // ---------------------------------------------------------------
    // 11. Session reads do not spend the login budget
    // ---------------------------------------------------------------
    let meOk = 0;
    for (let i = 0; i < 25; i += 1) {
        r = await call('GET', '/auth/me', { token: workerToken });
        if (r.status === 200) meOk += 1;
        else break;
    }
    check('25 page loads do not lock the person out of login', meOk === 25, `${meOk}/25 answered`);

    r = await call('POST', '/auth/login', { body: { email: seekerEmail, password: PASSWORD } });
    check('Login still works after 25 page loads', r.status === 200, String(r.status));

    // ---------------------------------------------------------------
    // 12. Clean up every record this run made
    // ---------------------------------------------------------------
    const pattern = new RegExp(`^${MARK}\\.`, 'i');
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });

    const users = await User.find({ email: pattern }).select('_id').lean();
    const userIds = users.map((u) => u._id);
    const jobs = await Job.find({ employer: { $in: userIds } }).select('_id').lean();
    const jobIds = jobs.map((j) => j._id);

    await Application.deleteMany({ $or: [{ job: { $in: jobIds } }, { seeker: { $in: userIds } }] });
    await Review.deleteMany({ $or: [{ author: { $in: userIds } }, { subject: { $in: userIds } }, { job: { $in: jobIds } }] });
    await Report.deleteMany({ $or: [{ reporter: { $in: userIds } }, { target_id: { $in: [...userIds, ...jobIds] } }] });
    await Job.deleteMany({ _id: { $in: jobIds } });
    const removed = await User.deleteMany({ _id: { $in: userIds } });
    await mongoose.connection.close();
    check('The test data is removed again', removed.deletedCount === 3, `${removed.deletedCount} accounts`);

    // ---------------------------------------------------------------
    const passed = results.length - failed;
    console.log(`\n${passed}/${results.length} checks passed.`);
    if (failed) {
        console.log('Failed:');
        for (const item of results.filter((x) => !x.ok)) console.log(`  - ${item.name}  ${item.detail}`);
        process.exitCode = 1;
    }
}

main().catch(async (error) => {
    console.error('The QA run stopped:', error.message);
    try {
        await mongoose.connection.close();
    } catch {
        // ignore
    }
    process.exit(1);
});
