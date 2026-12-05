'use strict';

const beforeSendHeadersOptions = [ 'requestHeaders', 'blocking' ];

for (const option of Object.keys(chrome.webRequest.OnBeforeSendHeadersOptions)) {
	if (chrome.webRequest.OnBeforeSendHeadersOptions[option] === 'extraHeaders') {
		beforeSendHeadersOptions.push('extraHeaders');
		break;
	}
}

chrome.webRequest.onBeforeSendHeaders.addListener(request => {
	if (request.frameId !== 0 || request.parentFrameId !== -1) {
		return;
	}
	const initiator = request.initiator || request.originUrl || request.documentUrl;
	if (!initiator || !initiator.startsWith(chrome.runtime.getURL('').slice(0, -1))) {
		return;
	}
	const remove = [ 'origin', 'referer' ];
	const requestHeaders = request.requestHeaders.filter(({name}) => !remove.includes(name.toLowerCase()));
	requestHeaders.push({
		name: 'Origin',
		value: 'https://www.twitch.tv'
	}, {
		name: 'Referer',
		value: 'https://www.twitch.tv/'
	});
	return {
		requestHeaders
	};
}, {
	urls: chrome.runtime.getManifest().permissions.filter(permission => permission.includes(':')),
	types: [ 'xmlhttprequest' ]
}, beforeSendHeadersOptions);

const headersReceivedOptions = [ 'responseHeaders', 'blocking' ];

for (const option of Object.keys(chrome.webRequest.OnHeadersReceivedOptions)) {
	if (chrome.webRequest.OnHeadersReceivedOptions[option] === 'extraHeaders') {
		headersReceivedOptions.push('extraHeaders');
		break;
	}
}

const ourOrigin = chrome.runtime.getURL('');

//! Removes HTTP response headers that prevent the document from loading into <iframe>.
chrome.webRequest.onHeadersReceived.addListener(response => {
	if (response.frameId <= 0) {
		return;
	}
	// Only for frames inside our own pages (player, or a player pane of split view). Otherwise any
	// website could embed these logged-in Twitch pages (clickjacking, and reading the followed list).
	if (Array.isArray(response.frameAncestors) && response.frameAncestors.length) {
		if (!response.frameAncestors.every(({url}) => typeof url == 'string' && url.startsWith(ourOrigin))) {
			return;
		}
	} else {
		const parent = response.documentUrl || response.initiator || response.originUrl;
		if (response.parentFrameId !== 0 || !parent || !parent.startsWith(ourOrigin)) {
			return;
		}
	}
	return {
		responseHeaders: response.responseHeaders.filter(({name, value}) => {
			const headerName = name.toLowerCase();
			return headerName !== 'x-frame-options' && (headerName !== 'content-security-policy' || !value.toLowerCase().includes('frame-ancestors'));
		})
	};
}, {
	urls: [ 'https://www.twitch.tv/directory/following/live?tw5followed*', 'https://www.twitch.tv/popout/*/chat', 'https://www.twitch.tv/embed/*/chat', 'https://www.twitch.tv/*/chat?*', 'https://www.twitch.tv/popout/' ],
	types: [ 'sub_frame' ]
}, headersReceivedOptions);

chrome.runtime.onMessage.addListener((oMessage, oSender, fnReply) => {
	if (oMessage.sRequest === 'StartPlayer' && oSender.frameId === 0) {
		const oParams = {
			url: `${chrome.runtime.getURL('player.html')}${oMessage.sUrl}`
		};
		if (oMessage.bReplace) {
			oParams.loadReplace = true;
		}
		chrome.tabs.update(oSender.tab.id, oParams);
	}
});
// BetterTTV emotes for the chat panel (opt-in setting bBttvEmotes).
// Emote lists are cached in storage.local so the BTTV API is called at most once a day for
// global emotes and every few hours per channel; the images themselves are cached by the browser.
const BTTV_TTL_GLOBAL = 24 * 3600e3;
const BTTV_TTL_CHANNEL = 6 * 3600e3;
const BTTV_MAX_CHANNELS = 150;
const BTTV_PREFIX_CHANNEL = 'bttv:ch:';
const bttvPending = new Map();

function bttvSimplify(aEmotes) {
	return Array.isArray(aEmotes) ? aEmotes.filter(e => e && typeof e.id == 'string' && /^[0-9a-f]{24}$/.test(e.id) && typeof e.code == 'string' && e.code).map(e => [ e.code, e.id ]) : [];
}
async function bttvFetchJson(url) {
	const response = await fetch(url, {
		credentials: 'omit',
		cache: 'no-cache'
	});
	if (response.status === 404) {
		return null;
	}
	if (!response.ok) {
		throw new Error(`HTTP ${response.status} ${url}`);
	}
	return response.json();
}
async function bttvTwitchUserId(login) {
	const response = await fetch('https://gql.twitch.tv/gql', {
		method: 'POST',
		credentials: 'omit',
		headers: {
			'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko'
		},
		body: JSON.stringify({
			query: 'query($login: String!) { user(login: $login) { id } }',
			variables: {
				login
			}
		})
	});
	if (!response.ok) {
		throw new Error(`HTTP ${response.status} gql`);
	}
	const json = await response.json();
	const id = json && json.data && json.data.user && json.data.user.id;
	return typeof id == 'string' && /^\d+$/.test(id) ? id : '';
}
// Returns cached value if fresh; otherwise loads it, and falls back to the stale copy if loading fails.
async function bttvCached(key, ttl, load) {
	const stored = (await browser.storage.local.get(key))[key];
	if (stored && Date.now() - stored.t < ttl) {
		return stored.v;
	}
	if (bttvPending.has(key)) {
		return bttvPending.get(key);
	}
	const promise = (async () => {
		try {
			const value = await load();
			await browser.storage.local.set({
				[key]: {
					t: Date.now(),
					v: value
				}
			});
			if (key.startsWith(BTTV_PREFIX_CHANNEL)) {
				bttvPruneChannels().catch(() => {});
			}
			return value;
		} catch (error) {
			console.warn('[Alt Player] BTTV:', error);
			if (stored) {
				return stored.v;
			}
			throw error;
		} finally {
			bttvPending.delete(key);
		}
	})();
	bttvPending.set(key, promise);
	return promise;
}
async function bttvPruneChannels() {
	const all = await browser.storage.local.get(null);
	const channels = Object.keys(all).filter(key => key.startsWith(BTTV_PREFIX_CHANNEL) && all[key] && Number.isFinite(all[key].t));
	if (channels.length > BTTV_MAX_CHANNELS) {
		channels.sort((a, b) => all[a].t - all[b].t);
		await browser.storage.local.remove(channels.slice(0, channels.length - BTTV_MAX_CHANNELS));
	}
}
async function bttvEmotes(login) {
	const [globalEmotes, channelEmotes] = await Promise.all([
		bttvCached('bttv:global', BTTV_TTL_GLOBAL, async () => bttvSimplify(await bttvFetchJson('https://api.betterttv.net/3/cached/emotes/global'))).catch(() => []),
		bttvCached(BTTV_PREFIX_CHANNEL + login, BTTV_TTL_CHANNEL, async () => {
			const id = await bttvTwitchUserId(login);
			if (!id) {
				return [];
			}
			const json = await bttvFetchJson(`https://api.betterttv.net/3/cached/users/twitch/${id}`);
			return json ? bttvSimplify(json.channelEmotes).concat(bttvSimplify(json.sharedEmotes)) : [];
		}).catch(() => [])
	]);
	// Channel emotes win over global ones with the same code.
	return globalEmotes.concat(channelEmotes);
}
chrome.runtime.onMessage.addListener((oMessage, oSender, fnReply) => {
	if (oMessage && oMessage.sRequest === 'BttvEmotes' && typeof oMessage.sLogin == 'string' && /^[a-z0-9_]{1,25}$/.test(oMessage.sLogin)) {
		bttvEmotes(oMessage.sLogin).then(aEmotes => fnReply({
			aEmotes
		}), () => fnReply({
			aEmotes: []
		}));
		return true;
	}
});
