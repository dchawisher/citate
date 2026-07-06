Citate build scripts
================================

2xize: Add 2x image rules to CSS files

xpi: Build distributable Firefox XPIs from the [Citate core](https://github.com/dchawisher/citate).

Note: citeproc.js (chrome/content/zotero/xpcom/citeproc.js) is a hard fork with
extensive Citate-local changes (structured locators, legal section formatting,
position fallbacks, performance work). Never replace it wholesale from upstream
citeproc-js; port upstream changes by hand if ever needed.