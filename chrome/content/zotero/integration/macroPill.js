/*
    Inline citation-macro entry pill (see macroPill.xhtml).

    The window is pre-created hidden (parked off-screen) by
    Zotero.Integration.MacroPill and shown at the Word caret on demand. It talks
    back to the controller through the io object passed as a window argument:
    io.onLoad(api), io.onCommit(text, terminator), io.onCancel().
*/

/* exported CitateMacroPill */
var CitateMacroPill = {
	io: null,
	_shown: false,

	onLoad() {
		this.io = window.arguments && window.arguments[0];
		if (this.io && this.io.wrappedJSObject) {
			this.io = this.io.wrappedJSObject;
		}
		// Park off-screen until shown
		window.moveTo(-32000, -32000);
		let input = document.getElementById('input');
		input.addEventListener('keydown', ev => this.onKeyDown(ev));
		// Clicking or tabbing away abandons the entry
		window.addEventListener('deactivate', () => this.onDeactivate());
		this.log("window loaded" + (this.io ? "" : " (no io argument!)"));
		if (this.io && this.io.onLoad) {
			this.io.onLoad(this);
		}
	},

	log(msg) {
		try {
			if (this.io && this.io.onLog) {
				this.io.onLog(msg);
			}
		}
		catch (_e) {}
	},

	// x/y are physical screen pixels (from Word); convert to CSS pixels
	showAt(x, y) {
		this._shown = true;
		let ratio = window.devicePixelRatio || 1;
		let cssX = Math.round(x / ratio);
		let cssY = Math.round(y / ratio);
		this.log(`showing at device (${x}, ${y}) -> css (${cssX}, ${cssY}), ratio ${ratio}`);
		window.moveTo(cssX, cssY);
		window.focus();
		document.getElementById('input').focus();
	},

	// Keystrokes buffered by the Word template before this window took focus,
	// forwarded as an array of character codes
	appendCodes(codes) {
		let input = document.getElementById('input');
		for (let i = 0; i < codes.length; i++) {
			let code = codes[i];
			if (code == 8) {
				input.value = input.value.slice(0, -1);
			}
			else if (code == 27) {
				return this.cancel();
			}
			else if (code == 13) {
				return this.commit('enter');
			}
			else if (code == 32) {
				return this.commit('space');
			}
			else if (code > 32) {
				input.value += String.fromCharCode(code);
			}
		}
		return undefined;
	},

	onKeyDown(ev) {
		let input = document.getElementById('input');
		if (ev.key == 'Enter') {
			ev.preventDefault();
			this.commit('enter');
		}
		else if (ev.key == ' ') {
			ev.preventDefault();
			this.commit('space');
		}
		else if (ev.key == 'Escape') {
			ev.preventDefault();
			this.cancel();
		}
		// A second backslash as the first character inserts a literal backslash
		else if (ev.key == '\\' && !input.value) {
			ev.preventDefault();
			this.commit('literal');
		}
	},

	commit(terminator) {
		if (!this._shown) {
			return;
		}
		let text = document.getElementById('input').value.trim();
		if (terminator != 'literal' && !text) {
			this.cancel();
			return;
		}
		this._shown = false;
		if (this.io && this.io.onCommit) {
			this.io.onCommit(text, terminator);
		}
		window.close();
	},

	cancel() {
		if (!this._shown) {
			return;
		}
		this._shown = false;
		if (this.io && this.io.onCancel) {
			this.io.onCancel();
		}
		window.close();
	},

	onDeactivate() {
		if (this._shown) {
			this.cancel();
		}
	}
};

// Wired here rather than via an inline body onload attribute, which does not
// reliably fire in chrome HTML documents (see progressBar.js)
window.addEventListener('DOMContentLoaded', () => CitateMacroPill.onLoad());
