// Pure title-normalization fixtures; no authenticated Westlaw page required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../translators/Westlaw.js'), 'utf8');
const context = vm.createContext({});
vm.runInContext(source.slice(source.indexOf('\n}', 0) + 2), context);
const cases = [
	['N.C. Forest Products v. U.S.', 'N.C. Forest Products v. U.S.'],
	['In re J.M.', 'In re J.M.'],
	['R.J. Reynolds v. E.I. du Pont', 'R.J. Reynolds v. E.I. du Pont'],
	['John D. Smith v. J.W. Hancock', 'John D. Smith v. J.W. Hancock'],
	['F.B.I. v. Jones', 'FBI v. Jones'],
	['N.L.R.B. v. Jones', 'NLRB v. Jones'],
	['N.C.App. v. ABC', 'N.C.App. v. ABC'],
	['(F.B.I.) v. N.C.', '(FBI) v. N.C.'],
	['', '']
];
for (const [input, expected] of cases) {
	assert.equal(context.wlCompactInitialisms(input), expected, input);
}
console.log(`Passed ${cases.length} Westlaw initialism fixtures.`);
