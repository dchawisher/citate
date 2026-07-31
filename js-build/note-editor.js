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
		return /github\.com(?::|\/)zotero\/note-editor(?:\.git)?$/.test(origin.trim());
	}
	catch (e) {
		return false;
	}
}

async function getZoteroNoteEditor(signatures) {
	const t1 = Date.now();

	const modulePath = path.join(__dirname, '..', 'note-editor');

	const { hash, dirty } = await getBuildSignature(modulePath);
	const usePrebuiltBuild = !dirty && await isUpstreamCheckout(modulePath);

	if (!('note-editor' in signatures) || signatures['note-editor'].hash !== hash) {
		const targetDir = path.join(__dirname, '..', 'build', 'resource', 'note-editor');
		try {
			if (!usePrebuiltBuild) {
				throw new Error('note-editor is a local or fork checkout; building locally');
			}
			const filename = hash + '.zip';
			const tmpDir = path.join(__dirname, '..', 'tmp', 'builds', 'note-editor');
			const url = buildsURL + 'note-editor/' + filename;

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
			if (usePrebuiltBuild) {
				console.error(e);
			}
			if (!await fs.pathExists(path.join(modulePath, 'node_modules'))) {
				await exec('npm ci', { cwd: modulePath });
			}
			await exec('npm run build', { cwd: modulePath });
			await fs.copy(path.join(modulePath, 'build', 'zotero'), targetDir);
		}
		signatures['note-editor'] = { hash };
	}
	
	const t2 = Date.now();

	return {
		action: 'note-editor',
		count: 1,
		totalCount: 1,
		processingTime: t2 - t1
	};
}

module.exports = getZoteroNoteEditor;

if (require.main === module) {
	(async () => {
		try {
			const signatures = await getSignatures();
			onSuccess(await getZoteroNoteEditor(signatures));
			await writeSignatures(signatures);
		}
		catch (err) {
			process.exitCode = 1;
			global.isError = true;
			onError(err);
		}
	})();
}
