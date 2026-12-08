// Import the User model so we can create and find users
const User = require('../models/user');

// Import JWT so we can generate login tokens
const jwt = require('jsonwebtoken');

// Import the shared response shape
const { toUserJSON } = require('../utils/serialize');

// A plain address check: something before the @, a dot, and two or more
// characters after it. Deliberately simple - a stricter regex rejects valid
// addresses more often than it helps.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Sign the token that keeps a user signed in for a week.
const signToken = (user) =>
    jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, {
        expiresIn: '7d',
    });

// Turn a comma-separated or array field into a clean list of short strings.
// Used for skills and availability, which come from chip inputs.
const toList = (value, max = 12) => {
    if (Array.isArray(value)) {
        return value
            .map((item) => String(item).trim())
            .filter(Boolean)
            .slice(0, max);
    }
    if (typeof value === 'string') {
        return value
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
            .slice(0, max);
    }
    return [];
};

// ========================================
//  REGISTER
// ========================================
const registerUser = async (req, res) => {
    try {
        const { name, email, password, role, phone, skills, area, availability } = req.body;

        // Trim text so " ama@mail.com " and a name with stray spaces do not
        // create a second, confusing account.
        const cleanName = typeof name === 'string' ? name.trim() : '';
        // Lowercasing here is half the fix for duplicate accounts; the
        // schema lowercases too, so an old record is normalised on save.
        const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

        if (!cleanName || !cleanEmail || !password || !role) {
            return res.status(400).json({ message: 'Please provide all required fields' });
        }

        if (!EMAIL_PATTERN.test(cleanEmail)) {
            return res.status(400).json({ message: 'Enter a valid email address' });
        }

        if (typeof password !== 'string' || password.length < 6) {
            return res.status(400).json({ message: 'Your password needs at least 6 characters' });
        }

        // bcrypt only looks at the first 72 bytes, so anything longer would be
        // silently cut short and a login could match the wrong password
        if (password.length > 72) {
            return res.status(400).json({ message: 'Your password can be at most 72 characters' });
        }

        // Only jobseekers and employers can register publicly. Admin accounts
        // are created by an operator running backend/scripts/createAdmin.cjs.
        if (!['jobseeker', 'employer'].includes(role)) {
            return res.status(400).json({ message: 'Invalid account type' });
        }

        const existingUser = await User.findOne({ email: cleanEmail });

        if (existingUser) {
            return res.status(400).json({ message: 'An account with this email already exists' });
        }

        const user = await User.create({
            name: cleanName,
            email: cleanEmail,
            password,
            role,
            phone: typeof phone === 'string' && phone.trim() ? phone.trim() : '',
            // A worker can start their profile at signup; both fields are
            // optional and can be filled in later from the profile screen.
            skills: role === 'jobseeker' ? toList(skills) : [],
            area: typeof area === 'string' ? area.trim() : '',
            availability: role === 'jobseeker' ? toList(availability) : [],
        });

        res.status(201).json({
            message: 'Account created successfully',
            token: signToken(user),
            user: toUserJSON(user),
        });
    } catch (error) {
        // A duplicate key here means two requests raced past the check above.
        if (error.code === 11000) {
            return res.status(400).json({ message: 'An account with this email already exists' });
        }
        console.error('[auth] registration failed:', error.message);
        res.status(500).json({ message: 'Registration failed' });
    }
};

// ========================================
//  LOGIN
// ========================================
const loginUser = async (req, res) => {
    try {
        const { email, password } = req.body;

        const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

        if (!cleanEmail || !password) {
            return res.status(400).json({ message: 'Please enter your email and password' });
        }

        const user = await User.findOne({ email: cleanEmail });

        // The same message for both causes, so the endpoint cannot be used
        // to discover which addresses have accounts.
        if (!user) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        const passwordIsCorrect =
            typeof password === 'string' && (await user.comparePassword(password));

        if (!passwordIsCorrect) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        // A suspended account may sign in but can do nothing: every
        // protected call answers 403 in middleware/auth.js.
        if (user.suspended) {
            return res.status(403).json({
                message: 'This account has been suspended. Contact support if you think that is a mistake.',
            });
        }

        res.status(200).json({
            message: 'Login successful',
            token: signToken(user),
            user: toUserJSON(user),
        });
    } catch (error) {
        console.error('[auth] login failed:', error.message);
        res.status(500).json({ message: 'Login failed' });
    }
};

// ========================================
//  WHO AM I
// ========================================
// protect has already loaded the account onto req.account.
const getMe = async (req, res) => {
    res.status(200).json({ user: toUserJSON(req.account) });
};

// ========================================
//  UPDATE MY PROFILE
// ========================================
// PATCH /api/auth/me
// A worker edits skills, area, availability and bio; either role may change
// their display name, phone or photo. Email, password, role, verified and
// suspended are deliberately not editable here.
const updateMe = async (req, res) => {
    try {
        const { name, phone, area, bio, skills, availability, avatar_url, email, password } = req.body;
        const user = req.account;

        if (name !== undefined) {
            const clean = String(name).trim();
            if (!clean) return res.status(400).json({ message: 'Your name cannot be empty' });
            if (clean.length > 80) return res.status(400).json({ message: 'That name is too long' });
            user.name = clean;
        }

        if (phone !== undefined) {
            const clean = String(phone).trim();
            if (clean.length > 30) return res.status(400).json({ message: 'That number is too long' });
            user.phone = clean;
        }

        if (area !== undefined) {
            const clean = String(area).trim();
            if (clean.length > 80) return res.status(400).json({ message: 'That area is too long' });
            user.area = clean;
        }

        if (bio !== undefined) {
            const clean = String(bio).trim();
            if (clean.length > 500) return res.status(400).json({ message: 'Keep your summary under 500 characters' });
            user.bio = clean;
        }

        if (skills !== undefined && user.role === 'jobseeker') {
            user.skills = toList(skills);
        }

        if (availability !== undefined && user.role === 'jobseeker') {
            user.availability = toList(availability, 7);
        }

        // Only accept a URL this API produced. Anything else could point a
        // browser at an arbitrary host.
        if (avatar_url !== undefined) {
            const clean = String(avatar_url).trim();
            const ours = /^https:\/\/res\.cloudinary\.com\//.test(clean) || clean === '';
            if (!ours) {
                return res.status(400).json({ message: 'That photo address is not allowed' });
            }
            user.avatar_url = clean;
        }

        // A guest employer can turn the throwaway account into a real one by
        // setting an email and a password here. Capture the guest flag first,
        // because setting a password flips it and would skip the email block.
        // A guest is an account with no password yet. Checking the password
        // (not a stored flag) keeps this working even if the flag was never
        // persisted on an older document.
        const wasGuest = Boolean(user.is_guest) || !user.password;

        if (password !== undefined && wasGuest) {
            if (typeof password !== 'string' || password.length < 6) {
                return res.status(400).json({ message: 'Your password needs at least 6 characters' });
            }
            if (password.length > 72) {
                return res.status(400).json({ message: 'Your password can be at most 72 characters' });
            }
            user.password = password;
            user.is_guest = false;
        }

        if (email !== undefined && wasGuest) {

            const clean = typeof email === 'string' ? email.trim().toLowerCase() : '';
            if (!EMAIL_PATTERN.test(clean)) {
                return res.status(400).json({ message: 'Enter a valid email address' });
            }
            const existing = await User.findOne({ email: clean, _id: { $ne: user._id } });
            if (existing) {
                return res.status(400).json({ message: 'That email is already in use' });
            }
            user.email = clean;
        }

        await user.save();

        res.status(200).json({ message: 'Profile saved', user: toUserJSON(user) });
    } catch (error) {
        console.error('[auth] could not save the profile:', error.message);
        res.status(500).json({ message: 'Could not save your profile' });
    }
};

// ========================================
//  LOGOUT
// ========================================
// JWTs are stateless: logging out means the client throws its token away.
const logoutUser = (req, res) => {
    res.status(200).json({ message: 'Logged out' });
};

module.exports = {
    registerUser,
    loginUser,
    getMe,
    updateMe,
    logoutUser,
    signToken,
};
