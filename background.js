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
// Third-party emotes (BetterTTV and 7TV) for the chat panel (opt-in setting bBttvEmotes).
// Emote lists are cached in storage.local so the APIs are called at most once a day for global
// emotes and every few hours per channel; the images themselves are cached by the browser.
// Each emote is sent to the chat as [code, provider, id], provider 'b' = BetterTTV, '7' = 7TV.
const EMOTES_TTL_GLOBAL = 24 * 3600e3;
const EMOTES_TTL_CHANNEL = 6 * 3600e3;
const EMOTES_TTL_USER_ID = 30 * 24 * 3600e3;
const EMOTES_MAX_CHANNELS = 150;
const EMOTES_CHANNEL_PREFIXES = [ 'bttv:ch:', 'stv:ch:', 'emotes:id:' ];
const emotesPending = new Map();

function emotesFromBttv(aEmotes) {
	return Array.isArray(aEmotes) ? aEmotes.filter(e => e && typeof e.id == 'string' && /^[0-9a-f]{24}$/.test(e.id) && typeof e.code == 'string' && e.code).map(e => [ e.code, 'b', e.id ]) : [];
}
function emotesFrom7tv(oSet) {
	const aEmotes = oSet && oSet.emotes;
	return Array.isArray(aEmotes) ? aEmotes.filter(e => e && typeof e.id == 'string' && /^[0-9A-Za-z]{20,32}$/.test(e.id) && typeof e.name == 'string' && e.name).map(e => [ e.name, '7', e.id ]) : [];
}
async function emotesFetchJson(url) {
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
async function emotesTwitchUserId(login) {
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
// Returns the cached value if fresh; otherwise loads it, falling back to the stale copy if loading fails.
async function emotesCached(key, ttl, load) {
	const stored = (await browser.storage.local.get(key))[key];
	if (stored && Date.now() - stored.t < ttl) {
		return stored.v;
	}
	if (emotesPending.has(key)) {
		return emotesPending.get(key);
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
			if (EMOTES_CHANNEL_PREFIXES.some(prefix => key.startsWith(prefix))) {
				emotesPruneChannels().catch(() => {});
			}
			return value;
		} catch (error) {
			console.warn('[Alt Player] emotes:', error);
			if (stored) {
				return stored.v;
			}
			throw error;
		} finally {
			emotesPending.delete(key);
		}
	})();
	emotesPending.set(key, promise);
	return promise;
}
async function emotesPruneChannels() {
	const all = await browser.storage.local.get(null);
	for (const prefix of EMOTES_CHANNEL_PREFIXES) {
		const keys = Object.keys(all).filter(key => key.startsWith(prefix) && all[key] && Number.isFinite(all[key].t));
		if (keys.length > EMOTES_MAX_CHANNELS) {
			keys.sort((a, b) => all[a].t - all[b].t);
			await browser.storage.local.remove(keys.slice(0, keys.length - EMOTES_MAX_CHANNELS));
		}
	}
}
async function emotesForChannel(login) {
	const getUserId = () => emotesCached('emotes:id:' + login, EMOTES_TTL_USER_ID, async () => {
		const id = await emotesTwitchUserId(login);
		if (!id) {
			throw new Error(`No Twitch user ${login}`);
		}
		return id;
	});
	const lists = await Promise.all([
		emotesCached('bttv:global', EMOTES_TTL_GLOBAL, async () => emotesFromBttv(await emotesFetchJson('https://api.betterttv.net/3/cached/emotes/global'))),
		emotesCached('stv:global', EMOTES_TTL_GLOBAL, async () => emotesFrom7tv(await emotesFetchJson('https://7tv.io/v3/emote-sets/global'))),
		emotesCached('bttv:ch:' + login, EMOTES_TTL_CHANNEL, async () => {
			const json = await emotesFetchJson(`https://api.betterttv.net/3/cached/users/twitch/${await getUserId()}`);
			return json ? emotesFromBttv(json.channelEmotes).concat(emotesFromBttv(json.sharedEmotes)) : [];
		}),
		emotesCached('stv:ch:' + login, EMOTES_TTL_CHANNEL, async () => {
			const json = await emotesFetchJson(`https://7tv.io/v3/users/twitch/${await getUserId()}`);
			return json ? emotesFrom7tv(json.emote_set) : [];
		})
	].map(promise => promise.catch(() => [])));
	// Later lists win for the same code: channel emotes over global ones.
	return [].concat(...lists);
}
chrome.runtime.onMessage.addListener((oMessage, oSender, fnReply) => {
	if (oMessage && oMessage.sRequest === 'ChatEmotes' && typeof oMessage.sLogin == 'string' && /^[a-z0-9_]{1,25}$/.test(oMessage.sLogin)) {
		emotesForChannel(oMessage.sLogin).then(aEmotes => fnReply({
			aEmotes
		}), () => fnReply({
			aEmotes: []
		}));
		return true;
	}
});

// Fork: own right-click items for links in the player's panels. Firefox shows its video context menu
// (Take Snapshot...) for anything above a <video>, without the usual link items like "Search for".
// The player page decides when to show these items and handles the clicks (see m_LinkMenu).
browser.menus.removeAll().then(() => {
	for (const id of [ 'tw5-link-search', 'tw5-link-open', 'tw5-link-copy' ]) {
		browser.menus.create({
			id,
			title: id,
			contexts: [ 'all' ],
			documentUrlPatterns: [ chrome.runtime.getURL('player.html') + '*' ],
			visible: false
		});
	}
});
