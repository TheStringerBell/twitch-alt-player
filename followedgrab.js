'use strict';

// Runs inside the hidden twitch.tv "Following / Live" frame that the player opens.
// Twitch no longer answers follow-list GQL queries sent from outside its own site,
// so we let the site load the list itself and read it from its GQL responses.
if (window.top !== window && location.search.includes('tw5followed')) {
	const elScript = document.createElement('script');
	const targetOrigin = chrome.runtime.getURL('').replace(/\/$/, '');
	elScript.textContent = `'use strict';(${(targetOrigin) => {
		const users = new Map();
		let seenFollowed = false;
		let timer = 0;
		function add(user, stream) {
			if (!user || typeof user.login != 'string' || !user.login || !stream || typeof stream.viewersCount != 'number') {
				return;
			}
			const settings = user.broadcastSettings || {};
			const game = stream.game || settings.game || {};
			users.set(user.login.toLowerCase(), {
				login: user.login,
				displayName: user.displayName || user.login,
				profileImageURL: user.profileImageURL || '',
				title: settings.title || stream.title || '',
				game: game.displayName || game.name || '',
				viewers: stream.viewersCount
			});
		}
		function walk(value, inFollowed, depth) {
			if (!value || typeof value != 'object' || depth > 12) {
				return;
			}
			if (Array.isArray(value)) {
				for (const item of value) {
					walk(item, inFollowed, depth + 1);
				}
				return;
			}
			if (typeof value.type == 'string' && /FOLLOW/i.test(value.type) && Array.isArray(value.items)) {
				seenFollowed = true;
				for (const item of value.items) {
					if (item) {
						add(item.user, item.content);
					}
				}
				return;
			}
			if (inFollowed) {
				add(value, value.stream);
			}
			for (const key of Object.keys(value)) {
				const followedKey = key === 'followedLiveUsers' || key === 'followedLiveStreams';
				if (followedKey) {
					seenFollowed = true;
				}
				walk(value[key], inFollowed || followedKey, depth + 1);
			}
		}
		function post() {
			window.parent.postMessage({
				tw5followed: true,
				users: Array.from(users.values())
			}, targetOrigin);
		}
		function scan(json) {
			walk(json, false, 0);
			if (seenFollowed) {
				clearTimeout(timer);
				timer = setTimeout(post, 200);
			}
		}
		const originalFetch = window.fetch;
		window.fetch = function(address, params) {
			const promise = originalFetch.apply(this, arguments);
			try {
				const url = typeof address == 'string' ? address : address && address.url;
				if (typeof url == 'string' && url.startsWith('https://gql.twitch.tv/gql')) {
					promise.then(answer => answer.ok ? answer.clone().json().then(scan) : null).catch(() => {});
				}
			} catch (_) {}
			return promise;
		};
	}})(${JSON.stringify(targetOrigin)});`;
	(document.head || document.documentElement).appendChild(elScript);
	elScript.remove();
}
