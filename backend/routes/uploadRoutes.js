// Import Express to create our routes
const express = require('express');
const multer = require('multer');

const router = express.Router();

const { uploadAvatar } = require('../controllers/uploadController');
const protect = require('../middleware/auth');

// The file is held in memory: it is validated, forwarded to Cloudinary and
// dropped. Nothing is ever written to this server's disk.
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 2 * 1024 * 1024, // 2 MB
        files: 1,
    },
});

// Multer reports its own failures (too large, too many files) as an error,
// not a response. Turning them into the API's JSON shape keeps the frontend
// able to show a sentence instead of "Unexpected field".
const handleUploadError = (err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({ message: 'That photo is larger than 2 MB' });
        }
        return res.status(400).json({ message: 'Send exactly one image file in the "image" field' });
    }
    return next(err);
};

// POST /api/uploads/avatar
router.post('/avatar', protect, upload.single('image'), handleUploadError, uploadAvatar);

module.exports = router;
