const { uploadImage, isConfigured } = require('../services/cloudinary');
const { toUserJSON } = require('../utils/serialize');

// Only these may be uploaded. Anything else is refused before a byte leaves
// the server, which is what "invalid file uploads" means in practice.
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

// ========================================
//  POST /api/uploads/avatar
// ========================================
// multipart/form-data, one file field named "image".
// The file is held in memory by multer (never written to disk), validated,
// then sent to Cloudinary. The returned URL is saved on the account.
const uploadAvatar = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: 'Choose a photo to upload' });
        }

        if (!ALLOWED_TYPES.includes(req.file.mimetype)) {
            return res.status(400).json({ message: 'Use a JPG, PNG or WebP image' });
        }

        if (req.file.size > MAX_BYTES) {
            return res.status(413).json({ message: 'That photo is larger than 2 MB' });
        }

        // A file that claims to be an image but is not: check the magic
        // bytes, since the browser-supplied Content-Type can lie.
        const head = req.file.buffer.subarray(0, 12);
        const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
        const isPng =
            head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
        const isWebp =
            head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP';

        if (!isJpeg && !isPng && !isWebp) {
            return res.status(400).json({ message: 'That file is not a real image' });
        }

        // Only now, once the file itself is known to be valid, say whether
        // the image host is configured. Checking first would report a bad
        // upload as a server problem and hide the real mistake.
        if (!isConfigured()) {
            // The person gets a sentence they can act on. The operator gets
            // the real reason, in the server log where it belongs.
            console.warn(
                '[upload] refused: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET are not set'
            );
            return res.status(503).json({
                message:
                    'Photo uploads are not switched on yet. Try again later, or write to support and say what happened.',
            });
        }

        const url = await uploadImage(req.file.buffer, req.file.mimetype);

        // save() so the schema pre-save hook and validation still apply;
        // the password is not touched because it was not modified.
        req.account.avatar_url = url;
        await req.account.save();

        res.status(201).json({ message: 'Photo updated', avatar_url: url, user: toUserJSON(req.account) });
    } catch (error) {
        if (error.code === 'CLOUDINARY_NOT_CONFIGURED') {
            return res.status(503).json({
                message: 'Photo uploads are not switched on yet. Try again later, or write to support and say what happened.',
            });
        }
        if (error.code === 'UPLOAD_FAILED') {
            return res.status(502).json({ message: 'We could not save that photo. Try a different photo, or write to support and say what happened.' });
        }
        console.error('[api] Avatar upload failed:', error.message);
        res.status(500).json({ message: 'We could not upload that photo. Check your photo and try again. If the problem stays, write to support and say what happened.' });
    }
};

module.exports = { uploadAvatar, ALLOWED_TYPES, MAX_BYTES };
