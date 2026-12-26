'use strict';
// Stub ringan untuk dependency berat (express, mongoose, dll) supaya modul Medi bisa di-load & dicek
// tanpa database / tanpa npm install. Hanya dipakai di test.
const Module = require('module');

const cache = {};
const memo = (name, make) => () => (cache[name] = cache[name] || make());

function recorder() {
    const r = { routes: [], params: [], uses: [] };
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
        r[m] = (path, ...handlers) => { r.routes.push({ method: m.toUpperCase(), path, handlers }); return r; };
    }
    r.use = (...a) => { r.uses.push(a); return r; };
    r.param = (name, fn) => { r.params.push({ name, fn }); return r; };
    r.set = () => r; r.disable = () => r; r.listen = () => r;
    return r;
}

const STUBS = {
    express: memo('express', () => {
        const express = () => recorder();
        express.json = () => function json() {};
        express.static = () => function serveStatic() {};
        express.Router = () => recorder();
        return express;
    }),
    mongoose: memo('mongoose', () => {
        class Schema { constructor(def) { this.def = def; } index() {} pre() {} }
        Schema.Types = { ObjectId: 'ObjectId', Mixed: 'Mixed' };
        return { Schema, model: (name) => ({ modelName: name }), connect: async () => {}, disconnect: async () => {}, set() {} };
    }),
    bcrypt: memo('bcrypt', () => ({
        hashSync: () => '$2b$10$stub', hash: async () => '$2b$10$stub', compare: async () => false
    })),
    'express-rate-limit': memo('rl', () => (opts) => Object.assign(function rateLimiter() {}, { opts })),
    multer: memo('multer', () => {
        const multer = () => ({ single: () => function multerSingle() {}, fields: () => function multerFields() {} });
        multer.MulterError = class MulterError extends Error {};
        return multer;
    }),
    cloudinary: memo('cloudinary', () => ({ v2: { config() {} } })),
    'multer-storage-cloudinary': memo('msc', () => ({ CloudinaryStorage: class {} })),
    'socket.io': memo('sio', () => ({ Server: class {} })),
    dotenv: memo('dotenv', () => ({ config() {} }))
};

const origLoad = Module._load;
Module._load = function (request, ...rest) {
    if (STUBS[request]) return STUBS[request]();
    return origLoad.call(this, request, ...rest);
};

module.exports = { recorder };
