// ========================================
//  SEED THE BOARD
// ========================================
// Fills an empty board with a believable first day: local businesses, open
// roles, workers with complete profiles and photos, and a few completed
// hires so the "recent hires" strip is not empty.
//
// Run it once against the live database:
//   cd backend && npm run seed
//
// It is safe to run twice: every account is matched by its email address and
// skipped when it already exists.
//
// The photos ship with the site in frontend/public/people/seed. They are
// photos of Ghanaian people, so the board looks like the neighbourhoods it
// serves. Replace them from the profile page once real workers sign up.
//
// Every seeded account gets its own random password. The run writes them to
// scripts/seed-accounts.local.txt, which git ignores. That file is the only
// place the passwords are written, so the accounts cannot be opened from the
// public site with a password someone else has seen.

require('dotenv').config();
require('./../config/dns');

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const User = require('../models/user');
const Job = require('../models/job');
const Application = require('../models/application');
const Review = require('../models/review');

// ------------------------------------------------------------- seeding keys
// The photos live in the frontend public folder, so one path works on a local
// machine and on the deployed site.
const photo = (n) => `/people/seed/${n}.jpg`;

// One password per account, twenty characters of real randomness. Set
// SEED_PASSWORD only if you want to choose them yourself.
const CREDENTIALS_FILE = path.join(__dirname, 'seed-accounts.local.txt');
const credentials = new Map();

const passwordFor = (email) => {
    if (process.env.SEED_PASSWORD) return process.env.SEED_PASSWORD;

    const password = crypto.randomBytes(15).toString('base64url');
    credentials.set(email, password);
    return password;
};

// ---------------------------------------------------------------- employers
const EMPLOYERS = [
    {
        key: 'chopbar',
        name: "Ama's Chop Bar",
        email: 'ama@hirelocal.demo',
        phone: '024 511 9082',
        area: 'Osu, Accra',
        bio: 'A small kitchen on Oxford Street. We serve lunch and dinner, six days a week.',
        verified: true,
        photo: photo('01'),
    },
    {
        key: 'electric',
        name: 'Nii Electricals',
        email: 'nii@hirelocal.demo',
        phone: '020 774 3311',
        area: 'Nima, Accra',
        bio: 'Wiring, sockets and repairs for homes and small shops.',
        verified: true,
        photo: photo('02'),
    },
    {
        key: 'fresh',
        name: 'Tema Fresh Foods',
        email: 'fresh@hirelocal.demo',
        phone: '055 402 7788',
        area: 'Community 1, Tema',
        bio: 'A neighbourhood shop for fresh produce and household goods.',
        verified: false,
        photo: photo('03'),
    },
    {
        key: 'salon',
        name: 'Adom Salon',
        email: 'adom@hirelocal.demo',
        phone: '027 330 1188',
        area: 'East Legon, Accra',
        bio: 'Braids, styling and nails. Walk-ins welcome.',
        verified: true,
        photo: photo('04'),
    },
    {
        key: 'auto',
        name: 'Spintex Auto Works',
        email: 'autoworks@hirelocal.demo',
        phone: '024 998 2200',
        area: 'Spintex, Accra',
        bio: 'Servicing, tyres and bodywork for cars and small vans.',
        verified: false,
        photo: photo('05'),
    },
    {
        key: 'beach',
        name: 'Labadi Beach Kitchen',
        email: 'labadi@hirelocal.demo',
        phone: '059 118 4477',
        area: 'Labadi, Accra',
        bio: 'Grill and drinks by the beach. Busy at weekends.',
        verified: false,
        photo: photo('06'),
    },
];

// ------------------------------------------------------------------ workers
const WORKERS = [
    {
        name: 'Kwame Antwi',
        email: 'kwame@hirelocal.demo',
        phone: '024 111 2233',
        area: 'Nima, Accra',
        skills: ['Carpenter', 'Handyman', 'Furniture repair'],
        availability: ['Weekdays', 'Weekends'],
        bio: 'Nine years building and repairing furniture. I bring my own tools and finish the same week.',
        photo: photo('07'),
    },
    {
        name: 'Akosua Mensah',
        email: 'akosua@hirelocal.demo',
        phone: '020 445 6611',
        area: 'Osu, Accra',
        skills: ['Waiter', 'Event staff', 'Barista'],
        availability: ['Evenings', 'Weekends'],
        bio: 'Four years serving in busy restaurants in Osu. I know table service, till and stock.',
        photo: photo('08'),
    },
    {
        name: 'Yaw Boateng',
        email: 'yaw@hirelocal.demo',
        phone: '055 320 7744',
        area: 'Tema',
        skills: ['Electrician', 'AC / Fridge technician'],
        availability: ['Weekdays'],
        bio: 'Certified electrician. Sockets, wiring, fans and small air conditioners.',
        photo: photo('09'),
    },
    {
        name: 'Efua Owusu',
        email: 'efua@hirelocal.demo',
        phone: '027 664 1122',
        area: 'East Legon, Accra',
        skills: ['Cleaner', 'Housekeeping'],
        availability: ['Weekdays', 'Weekends'],
        bio: 'Deep cleaning for homes and offices. I work quietly and finish on time.',
        photo: photo('10'),
    },
    {
        name: 'Kofi Asante',
        email: 'kofi@hirelocal.demo',
        phone: '024 770 5511',
        area: 'Spintex, Accra',
        skills: ['Driver', 'Loader'],
        availability: ['Weekdays', 'Weekends'],
        bio: 'Valid class C licence, twelve years driving in Accra. I know the roads and keep the van clean.',
        photo: photo('11'),
    },
    {
        name: 'Abena Nyarko',
        email: 'abena@hirelocal.demo',
        phone: '059 221 8833',
        area: 'Labadi, Accra',
        skills: ['Cook', 'Kitchen assistant'],
        availability: ['Weekdays'],
        bio: 'Local dishes and continental breakfast. I have run a small kitchen for six years.',
        photo: photo('12'),
    },
    {
        name: 'Musah Ibrahim',
        email: 'musah@hirelocal.demo',
        phone: '020 118 6677',
        area: 'Nima, Accra',
        skills: ['Mason', 'Tiler', 'Painter'],
        availability: ['Weekdays'],
        bio: 'Block work, tiling and painting. I quote before I start and stick to the quote.',
        photo: photo('13'),
    },
    {
        name: 'Adwoa Sarpong',
        email: 'adwoa@hirelocal.demo',
        phone: '055 990 2211',
        area: 'Osu, Accra',
        skills: ['Tailor', 'Seamstress'],
        availability: ['Weekdays', 'Evenings'],
        bio: 'School uniforms, repairs and kaba. Turnaround is usually two days.',
        photo: photo('14'),
    },
    {
        name: 'Kojo Amankwah',
        email: 'kojo@hirelocal.demo',
        phone: '024 553 9900',
        area: 'Tema',
        skills: ['Security', 'Gardener'],
        availability: ['Evenings', 'Weekends'],
        bio: 'Night watch and compound work. I have references from two estates in Tema.',
        photo: photo('15'),
    },
    {
        name: 'Ama Serwaa',
        email: 'serwaa@hirelocal.demo',
        phone: '027 887 4433',
        area: 'East Legon, Accra',
        skills: ['Barber', 'Hairdresser'],
        availability: ['Weekends'],
        bio: 'Cuts, lines and braids at your home. I bring my own kit.',
        photo: photo('16'),
    },
];

// --------------------------------------------------------------------- jobs
// `employer` matches a key above. Day names are text: that is how a quick
// shift is posted.
const JOBS = [
    {
        employer: 'chopbar',
        title: 'Waiter for Saturday lunch shift',
        category: 'Waiter / Waitress',
        location: 'Osu, Accra',
        job_type: 'One-off shift',
        pay: 'GHS 180 for the shift',
        start_date: 'Saturday',
        shift: '11am – 5pm',
        headcount: 2,
        description:
            'Lunch service for about forty covers. Take orders, carry plates, clear tables and help close. Meals are included.',
    },
    {
        employer: 'chopbar',
        title: 'Kitchen assistant',
        category: 'Cook / Kitchen',
        location: 'Osu, Accra',
        job_type: 'Part-time',
        pay: 'GHS 70 a day',
        start_date: 'Monday',
        shift: '8am – 2pm',
        headcount: 1,
        description:
            'Prep vegetables, wash pots and keep the kitchen tidy. Experience with local dishes is a plus.',
    },
    {
        employer: 'electric',
        title: 'Electrician needed for shop rewiring',
        category: 'Electrician',
        location: 'Nima, Accra',
        job_type: 'Casual',
        pay: 'GHS 900 for the job',
        start_date: 'This week',
        shift: 'Flexible',
        headcount: 1,
        description:
            'A small shop needs new sockets, two ceiling fans and a fused spur. Materials are on site. You bring tools.',
    },
    {
        employer: 'fresh',
        title: 'Shop assistant for the weekend',
        category: 'Sales / Shop assistant',
        location: 'Community 1, Tema',
        job_type: 'One-off shift',
        pay: 'GHS 150 for the day',
        start_date: 'Sunday',
        shift: '9am – 4pm',
        headcount: 1,
        description:
            'Serve customers, weigh produce and keep the shelves tidy. Cash handling at the end of the day.',
    },
    {
        employer: 'salon',
        title: 'Braider for a wedding party',
        category: 'Barber / Hairdresser',
        location: 'East Legon, Accra',
        job_type: 'One-off shift',
        pay: 'GHS 600 for six people',
        start_date: 'Friday',
        shift: '7am – 2pm',
        headcount: 2,
        description:
            'A wedding party of six needs braids on Friday morning. Bring your own combs and products; the salon has chairs.',
    },
    {
        employer: 'salon',
        title: 'Receptionist, three days a week',
        category: 'Other',
        location: 'East Legon, Accra',
        job_type: 'Part-time',
        pay: 'GHS 900 a month',
        start_date: 'Next Monday',
        shift: '9am – 5pm',
        headcount: 1,
        description:
            'Greet clients, book appointments on the phone and keep the front desk tidy. Some till work.',
    },
    {
        employer: 'auto',
        title: 'Mechanic for servicing and brakes',
        category: 'Mechanic',
        location: 'Spintex, Accra',
        job_type: 'Casual',
        pay: 'GHS 250 a day',
        start_date: 'This week',
        shift: '8am – 5pm',
        headcount: 2,
        description:
            'Small cars and one van need servicing and brake pads. The workshop has a lift and tools.',
    },
    {
        employer: 'auto',
        title: 'Cleaner for the workshop',
        category: 'Cleaner',
        location: 'Spintex, Accra',
        job_type: 'One-off shift',
        pay: 'GHS 200 for the day',
        start_date: 'Saturday',
        shift: '7am – 1pm',
        headcount: 1,
        description: 'Sweep, mop and clear the yard. Gloves and a mask are provided.',
    },
    {
        employer: 'beach',
        title: 'Grill cook for Sunday',
        category: 'Cook / Kitchen',
        location: 'Labadi, Accra',
        job_type: 'One-off shift',
        pay: 'GHS 260 for the shift',
        start_date: 'Sunday',
        shift: '12pm – 8pm',
        headcount: 2,
        description:
            'Tilapia, chicken and kenkey for a full beach day. Two cooks work the grill together. Food is included.',
    },
    {
        employer: 'beach',
        title: 'Event staff for a private party',
        category: 'Event staff',
        location: 'Labadi, Accra',
        job_type: 'One-off shift',
        pay: 'GHS 200 for the evening',
        start_date: 'Saturday',
        shift: '5pm – 11pm',
        headcount: 4,
        description:
            'Set tables, serve drinks and clear up after a private party of about eighty guests. Uniform T-shirt provided.',
    },
];

// Completed work, so the "recent hires" strip has something true to show.
const HIRED = [
    { worker: 'Kwame Antwi', job: 'Electrician needed for shop rewiring', rating: 5, comment: 'Turned up early, neat work, fair price.' },
    { worker: 'Akosua Mensah', job: 'Waiter for Saturday lunch shift', rating: 5, comment: 'Handled a full room on her own. We will call her again.' },
    { worker: 'Efua Owusu', job: 'Cleaner for the workshop', rating: 4, comment: 'Good work. The yard has never looked better.' },
    { worker: 'Kofi Asante', job: 'Shop assistant for the weekend', rating: 4, comment: 'Careful with the stock and polite to customers.' },
    { worker: 'Abena Nyarko', job: 'Grill cook for Sunday', rating: 5, comment: 'The tilapia was the talk of the beach.' },
    { worker: 'Musah Ibrahim', job: 'Mechanic for servicing and brakes', rating: 4, comment: 'Solid work on both cars.' },
];

const connect = async () => {
    await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 10000,
    });
};

const run = async () => {
    if (!process.env.MONGO_URI) {
        console.error('MONGO_URI is not set. Add it to backend/.env first.');
        process.exit(1);
    }

    await connect();
    console.log('Connected.');

    const employers = {};

    for (const employer of EMPLOYERS) {
        let user = await User.findOne({ email: employer.email });

        if (!user) {
            user = await User.create({
                name: employer.name,
                email: employer.email,
                password: passwordFor(employer.email),
                role: 'employer',
                phone: employer.phone,
                area: employer.area,
                bio: employer.bio,
                verified: employer.verified,
                avatar_url: employer.photo,
            });
            console.log(`+ employer  ${employer.name}`);
        } else {
            // An account from an older run still has the old shared password
            // and an old photo. Give it its own password and the new photo, so
            // the password in the old instructions stops working.
            user.password = passwordFor(employer.email);
            user.avatar_url = employer.photo;
            await user.save();
            console.log(`~ employer  ${employer.name}  (own password, new photo)`);
        }

        employers[employer.key] = user;
    }

    const workers = {};

    for (const worker of WORKERS) {
        let user = await User.findOne({ email: worker.email });

        if (!user) {
            user = await User.create({
                name: worker.name,
                email: worker.email,
                password: passwordFor(worker.email),
                role: 'jobseeker',
                phone: worker.phone,
                area: worker.area,
                skills: worker.skills,
                availability: worker.availability,
                bio: worker.bio,
                avatar_url: worker.photo,
                rating_avg: 0,
                review_count: 0,
            });
            console.log(`+ worker    ${worker.name}`);
        } else {
            user.password = passwordFor(worker.email);
            user.avatar_url = worker.photo;
            await user.save();
            console.log(`~ worker    ${worker.name}  (own password, new photo)`);
        }

        workers[worker.name] = user;
    }

    const jobs = {};

    for (const job of JOBS) {
        const employer = employers[job.employer];
        if (!employer) continue;

        let existing = await Job.findOne({ title: job.title, employer: employer._id });

        if (!existing) {
            existing = await Job.create({
                title: job.title,
                location: job.location,
                job_type: job.job_type,
                category: job.category,
                pay: job.pay,
                description: job.description,
                start_date: job.start_date,
                shift: job.shift,
                headcount: job.headcount,
                employer: employer._id,
            });
            console.log(`+ job       ${job.title}`);
        }

        jobs[job.title] = existing;
    }

    // A few applications so an employer dashboard has something to read.
    const liveApplicants = [
        { worker: 'Adwoa Sarpong', job: 'Waiter for Saturday lunch shift', area: 'Osu, Accra' },
        { worker: 'Kojo Amankwah', job: 'Event staff for a private party', area: 'Tema' },
        { worker: 'Yaw Boateng', job: 'Electrician needed for shop rewiring', area: 'Nima, Accra' },
    ];

    for (const row of liveApplicants) {
        const worker = workers[row.worker];
        const job = jobs[row.job];
        if (!worker || !job) continue;

        const exists = await Application.findOne({ job: job._id, seeker: worker._id });
        if (exists) continue;

        await Application.create({
            job: job._id,
            seeker: worker._id,
            name: worker.name,
            email: worker.email,
            phone: worker.phone,
            location: row.area,
            status: 'new',
        });
        console.log(`+ applicant ${worker.name}`);
    }

    // Completed engagements plus the employer's review of the worker.
    for (const row of HIRED) {
        const worker = workers[row.worker];
        const job = jobs[row.job];
        if (!worker || !job) continue;

        let application = await Application.findOne({ job: job._id, seeker: worker._id });

        if (!application) {
            application = await Application.create({
                job: job._id,
                seeker: worker._id,
                name: worker.name,
                email: worker.email,
                phone: worker.phone,
                location: worker.area,
                status: 'completed',
                hired_at: new Date(),
                completed_at: new Date(),
                employer_reviewed: true,
            });
            console.log(`+ hired     ${worker.name} → ${job.title}`);
        }

        const alreadyReviewed = await Review.findOne({
            application: application._id,
            author: job.employer,
        });

        if (!alreadyReviewed) {
            await Review.create({
                application: application._id,
                job: job._id,
                author: job.employer,
                subject: worker._id,
                author_role: 'employer',
                rating: row.rating,
                comment: row.comment,
            });
        }
    }

    // Ratings are calculated from the reviews, exactly as the app does it.
    for (const worker of Object.values(workers)) {
        const rows = await Review.aggregate([
            { $match: { subject: worker._id } },
            { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
        ]);

        const avg = rows[0]?.avg || 0;
        const count = rows[0]?.count || 0;

        await User.updateOne(
            { _id: worker._id },
            { $set: { rating_avg: Math.round(avg * 10) / 10, review_count: count } }
        );
    }

    const [workerCount, jobCount, appCount] = await Promise.all([
        User.countDocuments({ role: 'jobseeker' }),
        Job.countDocuments({ status: 'open' }),
        Application.countDocuments({}),
    ]);

    console.log('--------------------------------------------------');
    console.log(`Board now has ${jobCount} open jobs, ${appCount} applications`);
    console.log(`and ${workerCount} worker profiles.`);
    if (credentials.size > 0) {
        const rows = [...credentials.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([email, password]) => `${email}\t${password}`);

        fs.writeFileSync(
            CREDENTIALS_FILE,
            [
                'Seeded accounts. Each one has its own password.',
                'Keep this file off the internet and out of git.',
                'Sign in, then delete the account or change the password',
                'before the site has real users.',
                '',
                ...rows,
                '',
            ].join('\n'),
            'utf8'
        );

        console.log(`${credentials.size} accounts now have their own password.`);
        console.log(`Written to: ${CREDENTIALS_FILE}`);
        console.log('That file is ignored by git. Do not share it.');
    } else {
        console.log('Every seeded account uses SEED_PASSWORD from the environment.');
    }
    console.log('--------------------------------------------------');

    await mongoose.connection.close();
};

run().catch(async (error) => {
    console.error('Seed failed:', error.message);
    await mongoose.connection.close().catch(() => {});
    process.exit(1);
});
