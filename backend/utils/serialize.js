// ========================================
//  RESPONSE SHAPING
// ========================================
// Mongoose documents carry `_id` and `__v`, and the React pages read `id`.
// Every controller converts through these helpers so the browser always
// sees the same shape, and so a password hash, an applicant's phone or an
// employer's email can never leak by accident.

// The account as its owner may see it.
const toUserJSON = (user) => ({
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    role: user.role,
    skills: user.skills || [],
    area: user.area || '',
    availability: user.availability || [],
    bio: user.bio || '',
    avatar_url: user.avatar_url || '',
    verified: Boolean(user.verified),
    is_guest: Boolean(user.is_guest) || !user.password,
    rating_avg: user.rating_avg || 0,
    review_count: user.review_count || 0,
    created_at: user.createdAt,
});

// A worker as anyone may see them: no email, no phone. Contact happens
// through an application, which the worker chooses to answer.
const toPublicWorker = (user) => ({
    id: user._id.toString(),
    name: user.name,
    area: user.area || '',
    skills: user.skills || [],
    availability: user.availability || [],
    bio: user.bio || '',
    avatar_url: user.avatar_url || '',
    rating_avg: Math.round((user.rating_avg || 0) * 10) / 10,
    review_count: user.review_count || 0,
    created_at: user.createdAt,
});

// A job in the employer's own dashboard.
const toJobJSON = (job, applicant_count = 0) => ({
    id: job._id.toString(),
    title: job.title,
    location: job.location,
    job_type: job.job_type,
    category: job.category,
    pay: job.pay,
    description: job.description,
    start_date: job.start_date || '',
    shift: job.shift || '',
    headcount: job.headcount || 1,
    status: job.status,
    moderation: job.moderation,
    moderation_note: job.moderation_note || '',
    applicant_count,
    created_at: job.createdAt,
});

// A job on the public board or job page: the role plus the business
// name, and nothing about the people who applied.
const toJobDetail = (job) => ({
    id: job._id.toString(),
    title: job.title,
    location: job.location,
    job_type: job.job_type,
    category: job.category,
    pay: job.pay,
    description: job.description,
    start_date: job.start_date || '',
    shift: job.shift || '',
    headcount: job.headcount || 1,
    status: job.status,
    business_name: job.employer?.name || 'A local business',
    business_verified: Boolean(job.employer?.verified),
    business_rating: Math.round((job.employer?.rating_avg || 0) * 10) / 10,
    business_reviews: job.employer?.review_count || 0,
    created_at: job.createdAt,
});

// Mongoose gives an ObjectId, but a populated path gives a whole document.
// Both must become a plain id string in the response.
const refId = (value) => {
    if (!value) return null;
    if (value._id) return value._id.toString();
    return value.toString();
};

// One application, as the employer sees it in the pipeline.
const toApplicationJSON = (application) => ({
    id: application._id.toString(),
    job_id: refId(application.job),
    seeker_id: refId(application.seeker),
    name: application.name,
    email: application.email,
    phone: application.phone,
    location: application.location,
    experience: application.experience,
    message: application.message,
    status: application.status,
    offer: application.offer
        ? {
              pay: application.offer.pay || '',
              start_date: application.offer.start_date || '',
              note: application.offer.note || '',
              sent_at: application.offer.sent_at,
              responded_at: application.offer.responded_at,
          }
        : null,
    hired_at: application.hired_at,
    completed_at: application.completed_at,
    employer_reviewed: Boolean(application.employer_reviewed),
    seeker_reviewed: Boolean(application.seeker_reviewed),
    created_at: application.createdAt,
    updated_at: application.updatedAt,
});

const toReviewJSON = (review) => ({
    id: review._id.toString(),
    rating: review.rating,
    comment: review.comment,
    author_role: review.author_role,
    author_name: review.author?.name || 'Someone',
    created_at: review.createdAt,
});

module.exports = {
    toUserJSON,
    toPublicWorker,
    toJobJSON,
    toJobDetail,
    toApplicationJSON,
    toReviewJSON,
};
