// Bridge query-string's require() to the ESM-only decoder used in the browser.
module.exports = require('decode-uri-component-esm').default;
