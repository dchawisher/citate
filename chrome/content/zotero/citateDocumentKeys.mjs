// Registry of per-domain URL canonicalizers used for deduplication.
//
// A canonicalizer maps a URL to a stable document key when the URL structure
// is known well enough that "same key" means "same document". Auto-merge and
// snapshot supersession only act on registry matches; URLs from unvetted
// domains never produce a key and are therefore never auto-merged.

const WESTLAW_FULL_TEXT_RE = /\/Document\/([^/?#]+)\/View\/FullText\.html/i;

const CANONICALIZERS = [
	{
		id: 'westlaw',
		test: hostname => /westlaw/i.test(hostname),
		key(parsedURL) {
			let match = parsedURL.pathname.match(WESTLAW_FULL_TEXT_RE);
			return match ? `westlaw:document:${match[1].toLowerCase()}` : "";
		},
		cleanURL(parsedURL) {
			let match = parsedURL.pathname.match(WESTLAW_FULL_TEXT_RE);
			if (!match) {
				return "";
			}
			return `${parsedURL.protocol}//${parsedURL.host}${match[0]}`;
		},
		// SQL LIKE pattern matching candidate url field values for a key,
		// verified afterwards by re-deriving the key from each row's URL
		likePattern(key) {
			let guid = key.replace(/^westlaw:document:/, '');
			return `%/Document/${guid}/View/FullText.html%`;
		}
	}
];

function getCanonicalizer(url) {
	let parsedURL = parseURL(url);
	if (!parsedURL) {
		return false;
	}
	let canonicalizer = CANONICALIZERS.find(c => c.test(parsedURL.hostname));
	return canonicalizer ? { canonicalizer, parsedURL } : false;
}

/**
 * Stable document key for a URL, or "" when the URL's domain isn't in the
 * registry or the URL doesn't identify a single document on that domain.
 */
export function getDocumentKey(url) {
	let match = getCanonicalizer(url);
	return match ? match.canonicalizer.key(match.parsedURL) : "";
}

/**
 * Canonical form of a document URL, for display/storage. Returns the input
 * unchanged when no canonicalizer applies.
 */
export function cleanDocumentURL(url) {
	let match = getCanonicalizer(url);
	if (!match) {
		return url || "";
	}
	return match.canonicalizer.cleanURL(match.parsedURL) || url || "";
}

/**
 * SQL LIKE pattern for finding candidate items by url field value for a key.
 * Candidates must be verified by re-deriving the key from each row's URL.
 */
export function getDocumentKeyLikePattern(key) {
	let prefix = key.split(':')[0];
	let canonicalizer = CANONICALIZERS.find(c => c.id == prefix);
	return canonicalizer ? canonicalizer.likePattern(key) : "";
}

/**
 * Loose URL normalization for surfacing candidates in the Duplicate Items
 * view. Unlike document keys, a normalized-URL match is only a hint that two
 * items may be duplicates — merging stays manual. Returns "" for URLs that
 * are too generic to be meaningful (bare hosts with no path or query).
 */
export function getComparableURL(url) {
	let key = getDocumentKey(url);
	if (key) {
		return key;
	}

	let parsedURL = parseURL(url);
	if (!parsedURL || !/^https?:$/.test(parsedURL.protocol)) {
		return "";
	}

	let params = new URLSearchParams(parsedURL.search);
	for (let name of [...params.keys()]) {
		if (/^(utm_|fbclid|gclid|msclkid|mc_cid|mc_eid|ref_|__)/i.test(name)) {
			params.delete(name);
		}
	}
	let query = params.toString();

	let host = parsedURL.host.toLowerCase().replace(/^www\./, '');
	let path = parsedURL.pathname.replace(/\/+$/, '');

	// A bare host tells us nothing about the document
	if (!path && !query) {
		return "";
	}

	return `url:${host}${path}${query ? '?' + query : ''}`;
}

function parseURL(url) {
	if (!url || typeof url != 'string') {
		return false;
	}
	try {
		return new URL(url.trim());
	}
	catch (e) {
		return false;
	}
}
