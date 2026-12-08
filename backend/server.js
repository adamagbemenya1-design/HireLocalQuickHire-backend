require('dotenv').config();

// Resolve the mongodb+srv TXT record over HTTPS before mongoose connects.
// Must be required before anything that connects to MongoDB.
require('./config/dns');

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

const connectDB = require('./config/db');

const app = express();

// ------------------------------------------------------------
//  Security headers
//
//  This is a JSON API, so helmet's defaults are enough: no MIME
//  sniffing, no framing, no referrer leakage.
// ------------------------------------------------------------
app.use(helmet());

// Behind a host's proxy the caller's address arrives in X-Forwarded-For.
// Only trust it when the deployment says so, otherwise a caller could
// invent an address and slip past the rate limit below.
if (process.env.TRUST_PROXY === '1') {
    app.set('trust proxy', 1);
}

// ------------------------------------------------------------
//  CORS
//
//  Who may call this API from a browser. FRONTEND_ORIGIN holds one
//  origin, or several separated by commas, e.g.
//  FRONTEND_ORIGIN=https://hirelocal.vercel.app
//
//  A request without an Origin header (curl, the Vite dev proxy,
//  server to server) is always allowed. An origin that is not on
//  the list simply gets no CORS header back, so the browser blocks
//  it - we never answer with a crash.
// ------------------------------------------------------------
const allowedOrigins = (process.env.FRONTEND_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);

app.use(
    cors({
        origin(origin, callback) {
            if (!origin) return callback(null, true);
            return callback(null, allowedOrigins.includes(origin.replace(/\/$/, '')));
        },
    })
);

// Allow the server to receive JSON data (a job post is small)
app.use(express.json({ limit: '100kb' }));

// Express 5 leaves req.body undefined when a request carried no JSON body.
// Handing the controllers an empty object turns that into the readable 400
// their own checks produce, instead of a 500 from a destructuring error.
app.use((req, res, next) => {
    if (req.body === undefined) req.body = {};
    next();
});

// A body that is too large or is not valid JSON is the caller's mistake, so
// answer with the same JSON shape as the rest of the API rather than an HTML
// error page the frontend cannot read.
app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ message: 'That request is too large.' });
    }
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ message: 'The request body was not valid JSON.' });
    }
    return next(err);
});

// ------------------------------------------------------------
//  Rate limiting
//
//  A loose cap on the whole API, and a tight one on the account
//  endpoints, where a password could otherwise be guessed quickly.
//  Both can be overridden with env vars when tuning or testing.
// ------------------------------------------------------------
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.API_RATE_LIMIT_MAX) || 600,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'Too many requests. Please slow down and try again shortly.' },
});

// The tight cap lives in middleware/authLimiter.js and is applied per route
// inside authRoutes: only signup and login may spend it. Mounting it on the
// whole router also counted GET /auth/me, which the browser calls on every
// page load, so ordinary browsing could lock a person out of logging in.

// ------------------------------------------------------------
//  One-line request log
//
//  Method, path, status and duration for API calls. This is what
//  makes a deploy triageable without guessing: a 503 shows up here
//  with the path that produced it. Never logs headers or bodies.
// ------------------------------------------------------------
app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
        if (!req.originalUrl.startsWith('/api')) return;
        console.log(
            `[api] ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - started}ms`
        );
    });
    next();
});

// Import the routes
const authRoutes = require('./routes/authRoutes');
const jobRoutes = require('./routes/jobRoutes');
const applicationRoutes = require('./routes/applicationRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const myRoutes = require('./routes/myRoutes');
const publicRoutes = require('./routes/publicRoutes');
const adminRoutes = require('./routes/adminRoutes');
const reportRoutes = require('./routes/reportRoutes');
const uploadRoutes = require('./routes/uploadRoutes');

// Every API call counts towards the loose limit
app.use('/api', apiLimiter);

// ------------------------------------------------------------
//  Health check
//
//  For the host's uptime monitor. It answers whether the process
//  is up AND whether the database is reachable, which is the only
//  question worth asking of this API. `/` stays human-readable.
// ------------------------------------------------------------
app.get('/api/health', (req, res) => {
    const dbConnected = mongoose.connection.readyState === 1;
    res.status(dbConnected ? 200 : 503).json({
        ok: dbConnected,
        db: dbConnected ? 'connected' : 'disconnected',
        uptime_seconds: Math.round(process.uptime()),
        env: process.env.NODE_ENV || 'development',
    });
});

// ------------------------------------------------------------
//  Database gate
//
//  readyState 1 means connected. If it is anything else we answer
//  503 with a readable reason instead of letting a controller
//  crash with "Cannot read properties of undefined".
// ------------------------------------------------------------
app.use('/api', (req, res, next) => {
    if (mongoose.connection.readyState !== 1) {
        return res.status(503).json({
            message:
                'The backend is running but cannot reach the database. Allow this computer in MongoDB Atlas (Network Access) and make sure the cluster is not paused.',
        });
    }
    next();
});

// Connect the authentication routes to our server. The per-route limiter on
// signup and login is applied inside authRoutes.
app.use('/api/auth', authRoutes);

// Employer dashboard routes
app.use('/api/jobs', jobRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/dashboard', dashboardRoutes);

// The signed-in seeker's own applications and offers
app.use('/api/my', myRoutes);

// Public board: open roles, recent hires and available workers
app.use('/api/public', publicRoutes);

// Photos
app.use('/api/uploads', uploadRoutes);

// Reporting a job or an account
app.use('/api/reports', reportRoutes);

// Administration (protect + adminOnly inside)
app.use('/api/admin', adminRoutes);

// Home route
app.get('/', (req, res) => {
    res.send('HireLocal Backend is working!');
});

// A route that does not exist is a JSON 404, not Express's HTML page.
app.use((req, res) => {
    res.status(404).json({ message: 'That endpoint does not exist' });
});

// Any error a controller forgot to catch still answers in the API's shape.
// The real reason stays in the log, never in the response.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    console.error('[api] unhandled error:', err.message);
    res.status(500).json({ message: 'Something went wrong on our side' });
});

let server;

const startServer = async () => {
    const connected = await connectDB();

    const PORT = process.env.PORT || 5000;

    server = app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);

        if (!connected) {
            console.log('--------------------------------------------------');
            console.log('DATABASE OFFLINE: login and signup will answer 503');
            console.log('until MongoDB Atlas accepts connections from');
            console.log('this computer. Atlas -> Network Access -> add IP.');
            console.log('Retrying every 20 seconds...');
            console.log('--------------------------------------------------');
        }
    });

    // Keep trying so the API heals itself once Atlas allows us in
    if (!connected) {
        setInterval(async () => {
            if (mongoose.connection.readyState === 0) {
                const ok = await connectDB();
                if (ok) console.log('Database connection recovered');
            }
        }, 20000);
    }
};

// Hosts send SIGTERM on a restart or deploy. Finish in-flight requests,
// then close the database cleanly instead of dropping both at once.
const shutdown = async (signal) => {
    console.log(`${signal} received: closing the server`);
    if (server) {
        server.close(async () => {
            await mongoose.connection.close();
            process.exit(0);
        });
        // Do not hang forever if a connection refuses to close.
        setTimeout(() => process.exit(0), 10000).unref();
    } else {
        process.exit(0);
    }
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

startServer();
