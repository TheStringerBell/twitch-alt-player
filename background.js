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
	if (response.frameId <= 0 || response.parentFrameId !== 0) {
		return;
	}
	// Only for frames inside our own player page. Otherwise any website could embed these
	// logged-in Twitch pages (clickjacking, and reading the followed list).
	const ancestor = Array.isArray(response.frameAncestors) && response.frameAncestors.length ? response.frameAncestors[response.frameAncestors.length - 1].url : response.documentUrl || response.initiator || response.originUrl;
	if (!ancestor || !ancestor.startsWith(ourOrigin)) {
		return;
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