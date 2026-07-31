'use strict';

const fs = require('fs-extra');
const path = require('path');
const crypto = require('crypto');
const util = require('util');
const exec = util.promisify(require('child_process').exec);
const { getSignatures, writeSignatures, onSuccess, onError } = require('./utils');
const { buildsURL } = require('./config');

async function getBuildSignature(modulePath) {
	const { stdout: head } = await exec('git rev-parse HEAD', { cwd: modulePath });
	let hash = head.trim();
	let { stdout: status } = await exec('git status --porcelain', { cwd: modulePath });
	if (!status.trim()) {
		return { hash, dirty: false };
	}

	let { stdout: diff } = await exec(
		'git diff --binary HEAD -- .',
		{ cwd: modulePath, maxBuffer: 50 * 1024 * 1024 }
	);
	let digest = crypto
		.createHash('sha256')
		.update(status)
		.update(diff)
		.digest('hex')
		.slice(0, 16);
	return { hash: `${hash}-dirty-${digest}`, dirty: true };
}

async function isUpstreamCheckout(modulePath) {
	try {
		const { stdout: origin } = await exec('git remote get-url origin', { cwd: modulePath });
		return /github\.com(?::|\/)zotero\/reader(?:\.git)?$/.test(origin.trim());
	}
	catch (e) {
		return false;
	}
}

async function getReader(signatures) {
	const t1 = Date.now();

	const modulePath = path.join(__dirname, '..', 'reader');
	
	const { hash, dirty } = await getBuildSignature(modulePath);
	const usePrebuiltBuild = !dirty && await isUpstreamCheckout(modulePath);
	
	if (!('reader' in signatures) || signatures['reader'].hash !== hash) {
		const targetDir = path.join(__dirname, '..', 'build', 'resource', 'reader');
		try {
			if (!usePrebuiltBuild) {
				throw new Error('reader is a local or fork checkout; building locally');
			}
			const filename = hash + '.zip';
			const tmpDir = path.join(__dirname, '..', 'tmp', 'builds', 'reader');
			const url = buildsURL + 'reader/' + filename;

			await fs.remove(targetDir);
			await fs.ensureDir(targetDir);
			await fs.ensureDir(tmpDir);

			await exec(
				`cd ${tmpDir}`
				+ ` && (test -f ${filename} || curl -f ${url} -o ${filename})`
				+ ` && unzip ${filename} zotero/* -d ${targetDir}`
				+ ` && mv ${path.join(targetDir, 'zotero', '*')} ${targetDir}`
			);

			await fs.remove(path.join(targetDir, 'zotero'));
		}
		catch (e) {
			if (usePrebuiltBuild && !e.message?.includes('The requested URL returned error: 403')) {
				console.error(e);
			}
			if (!await fs.pathExists(path.join(modulePath, 'node_modules'))) {
				await exec('npm ci', { cwd: modulePath });
			}
			await exec('npm run build:zotero', { cwd: modulePath });
			if (!fs.pathExists(path.join(modulePath, 'build', 'zotero', 'pdf', 'build', 'pdf.mjs'))) {
				throw new Error('pdf.js build failed to produce output');
			}
			await fs.copy(path.join(modulePath, 'build', 'zotero'), targetDir);
		}
		signatures['reader'] = { hash };
	}
	
	const t2 = Date.now();

	return {
		action: 'reader',
		count: 1,
		totalCount: 1,
		processingTime: t2 - t1
	};
}

module.exports = getReader;

if (require.main === module) {
	(async () => {
		try {
			const signatures = await getSignatures();
			onSuccess(await getReader(signatures));
			await writeSignatures(signatures);
		}
		catch (err) {
			process.exitCode = 1;
			global.isError = true;
			onError(err);
		}
	})();
}
