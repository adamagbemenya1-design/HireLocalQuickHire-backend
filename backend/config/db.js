const mongoose = require('mongoose');

// Returns true or false instead of killing the process, so the API can
// stay up and answer with a readable reason when the database is down.
const connectDB = async () => {
    try {
        // Fail in seconds instead of hanging for ~30s when Atlas is unreachable
        await mongoose.connect(process.env.MONGO_URI, {
            serverSelectionTimeoutMS: 8000,
            connectTimeoutMS: 8000
        });

        console.log('MongoDB connected successfully');
        return true;
    } catch (error) {
        console.error('MongoDB connection failed:', error.message);
        return false;
    }
};

module.exports = connectDB; 