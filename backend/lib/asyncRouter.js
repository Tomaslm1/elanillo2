const express = require('express');

/**
 * Express 4 no captura errores de handlers async: si una promesa se
 * rechaza (ej: la BD se cae), la request queda colgada. Este Router envuelve
 * cada handler para mandar el error a next(), y así lo atiende el manejador
 * de errores central de server.js.
 */
function wrap(fn) {
  if (typeof fn !== 'function' || fn.length === 4) return fn; // middlewares de error se dejan igual
  return function wrapped(req, res, next) {
    try {
      const result = fn(req, res, next);
      if (result && typeof result.catch === 'function') result.catch(next);
    } catch (err) {
      next(err);
    }
  };
}

function asyncRouter() {
  const router = express.Router();
  for (const method of ['get', 'post', 'put', 'patch', 'delete', 'use']) {
    const original = router[method].bind(router);
    router[method] = (...args) => original(...args.map(wrap));
  }
  return router;
}

module.exports = { asyncRouter, wrap };
