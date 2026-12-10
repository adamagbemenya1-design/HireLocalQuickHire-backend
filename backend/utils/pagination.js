// ========================================
//  PAGINATION
// ========================================
// Every list in the API is paged. Without this a busy employer's applicant
// list or the public board would grow without limit and the database would
// return more rows than the page can use.

const readPage = (query = {}, { defaultLimit = 20, maxLimit = 50 } = {}) => {
    const rawPage = Number.parseInt(query.page, 10);
    const rawLimit = Number.parseInt(query.limit, 10);

    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;

    return { page, limit, skip: (page - 1) * limit };
};

const pageMeta = (page, limit, total) => ({
    page,
    limit,
    total,
    has_more: page * limit < total,
});

module.exports = { readPage, pageMeta };
