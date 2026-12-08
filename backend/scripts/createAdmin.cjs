// ========================================
//  CREATE AN ADMIN ACCOUNT
// ========================================
// Admin accounts cannot be created through the public signup form (that
// would be an obvious hole). This script is the only way in, and it runs
// on the operator's machine or in the host's shell.
//
// Usage (from backend/):
//   node scripts/createAdmin.cjs you@example.com "a long password" "Your Name"
//
// or set ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME in the environment.
//
// It is safe to run twice: an existing address is promoted and its password
// reset instead of creating a second account.

require('dotenv').config();
require('../config/dns');

const mongoose = require('mongoose');
const User = require('../models/user');

const email = (process.argv[2] || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = process.argv[3] || process.env.ADMIN_PASSWORD || '';
const name = (process.argv[4] || process.env.ADMIN_NAME || 'HireLocal Admin').trim();

async function main() {
    if (!process.env.MONGO_URI) {
        console.error('MONGO_URI is missing. Put it in backend/.env first.');
        process.exit(1);
    }
    if (!email || !password) {
        console.error('Usage: node scripts/createAdmin.cjs <email> <password> [name]');
        process.exit(1);
    }
    if (password.length < 12) {
        console.error('Use at least 12 characters for an admin password.');
        process.exit(1);
    }

    await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
    });

    const existing = await User.findOne({ email });

    if (existing) {
        existing.role = 'admin';
        existing.suspended = false;
        existing.password = password; // hashed by the model's pre-save hook
        existing.name = name || existing.name;
        await existing.save();
        console.log(`Promoted ${email} to admin and reset the password.`);
    } else {
        await User.create({ name, email, password, role: 'admin' });
        console.log(`Created admin ${email}.`);
    }

    await mongoose.connection.close();
}

main().catch(async (error) => {
    console.error('Could not create the admin:', error.message);
    await mongoose.connection.close().catch(() => {});
    process.exit(1);
});
