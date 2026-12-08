// ========================================
//  CLOUDINARY UPLOAD
// ========================================
// No SDK: Cloudinary's upload endpoint is a signed multipart POST, and Node
// already has fetch, FormData and crypto. Fewer dependencies to audit.
//
// Required environment variables (backend/.env):
//   CLOUDINARY_CLOUD_NAME
//   CLOUDINARY_API_KEY
//   CLOUDINARY_API_SECRET
//
// Until all three are set, uploads answer 503 with a message naming them -
// the rest of the app keeps working. That is deliberate: we never pretend
// an integration is configured when it is not.

const crypto = require('crypto');

const isConfigured = () =>
    Boolean(
        process.env.CLOUDINARY_CLOUD_NAME &&
            process.env.CLOUDINARY_API_KEY &&
            process.env.CLOUDINARY_API_SECRET
    );

// Uploads an image buffer and returns the secure URL.
const uploadImage = async (buffer, mimetype, folder = 'hirelocal/avatars') => {
    if (!isConfigured()) {
        const error = new Error('CLOUDINARY_NOT_CONFIGURED');
        error.code = 'CLOUDINARY_NOT_CONFIGURED';
        throw error;
    }

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    const timestamp = Math.floor(Date.now() / 1000);

    // Cloudinary signs the exact parameters that are sent, plus the secret.
    // The parameters must be in the same order in both places.
    const signature = crypto
        .createHash('sha1')
        .update(`folder=${folder}&timestamp=${timestamp}${apiSecret}`)
        .digest('hex');

    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mimetype }), 'upload');
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('signature', signature);

    const response = await fetch(
        `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        { method: 'POST', body: form }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        // Cloudinary's message is safe to log; it never contains the secret.
        console.error('[cloudinary] upload failed:', data.error?.message || response.status);
        const error = new Error('UPLOAD_FAILED');
        error.code = 'UPLOAD_FAILED';
        throw error;
    }

    return data.secure_url;
};

module.exports = { uploadImage, isConfigured };
