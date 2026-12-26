'use strict';
const { isObjectIdString } = require('./validate');

// Pasang di router: ID yang bentuknya bukan ObjectId langsung ditolak 400 (bukan error 500 dari Mongoose).
function validateIdParams(router, names) {
    for (const name of names) {
        router.param(name, (req, res, next, value) => {
            if (!isObjectIdString(value)) return res.status(400).json({ error: 'ID tidak valid.' });
            next();
        });
    }
}

module.exports = { validateIdParams };
