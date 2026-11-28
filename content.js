'use strict';

const STORE_STATE_CHANNEL = 2e4;

let g_oParsedUrl = null;

let g_sWayTaskUrl = '';

let g_nLastCheck = 0;

let g_oRequest = null;

let g_sCodeChannel = '';

let g_bInProgressBroadcast = false;

const m_Debug = {
	FinishWorkAndShowMessage: finishWork,
	CaughtException: finishWork
};

function finishWork(vExceptionOrCodeMessage) {
	if (!g_bWorkFinished) {
		console.error(vExceptionOrCodeMessage);
		try {
			g_bWorkFinished = true;
			m_Log.Notice('[content.js] Работа завершена');
		} catch (_) {}
	}
	throw void 0;
}

function setUrlPage(sUrl, bReplace = false) {
	chrome.runtime.sendMessage({
		sRequest: 'StartPlayer',
		sUrl,
		bReplace
	});
}

function insertByPage(fnInsert) {
	const elScript = document.createElement('script');
	elScript.textContent = `\n\t\t'use strict';\n\t\t(${fnInsert})();\n\t`;
	(document.head || document.documentElement).appendChild(elScript);
	elScript.remove();
}

function thisUrlCanRedirect(oUrl) {
	return !oUrl.search.includes(URL_NOT_REDIRECT);
}

function getNonRedirectableUrl(oUrl) {
	return `${oUrl.protocol}//${oUrl.host}${oUrl.pathname}${oUrl.search.length > 1 ? `${oUrl.search}&${URL_NOT_REDIRECT}` : `?${URL_NOT_REDIRECT}`}${oUrl.hash}`;
}

function forbidAutoRedirectionThisPage() {
	if (thisUrlCanRedirect(location)) {
		history.replaceState(history.state, '', getNonRedirectableUrl(location));
	}
}

parseUrl.IS_NOT_CODE_CHANNEL = new Set([ 'directory', 'embed', 'friends', 'inventory', 'login', 'logout', 'manager', 'messages', 'payments', 'popout', 'search', 'settings', 'signup', 'subscriptions', 'team' ]);

function parseUrl(oUrl) {
	let bMobileVersion = false;
	let sPage = 'UNKNOWN';
	let sCodeChannel = '';
	let bCanRedirect = false;
	if (oUrl.protocol === 'https:' && (oUrl.host === 'www.twitch.tv' || oUrl.host === 'm.twitch.tv')) {
		bMobileVersion = oUrl.host === 'm.twitch.tv';
		const asParts = oUrl.pathname.split('/');
		if (asParts.length <= 3 && asParts[1] && !asParts[2]) {
			if (!parseUrl.IS_NOT_CODE_CHANNEL.has(asParts[1])) {
				sPage = 'POSSIBLE_LIVE_BROADCAST';
				sCodeChannel = decodeURIComponent(asParts[1]);
				bCanRedirect = thisUrlCanRedirect(oUrl);
			}
		} else if ((asParts[1] === 'embed' || asParts[1] === 'popout') && asParts[2] && asParts[3] === 'chat') {
			sPage = 'CHAT_CHANNEL';
			sCodeChannel = decodeURIComponent(asParts[2]);
		}
	}
	m_Log.Notice(`[content.js] Адрес разобран: Страница=${sPage} КодКанала=${sCodeChannel} МожноПеренаправлять=${bCanRedirect}`);
	return {
		bMobileVersion,
		sPage,
		sCodeChannel,
		bCanRedirect
	};
}

function requestStateChannel(oParsedUrl) {
	if (!oParsedUrl.bCanRedirect || !m_Settings.Get('bAutoRedirectionAllowed')) {
		return;
	}
	if (!g_oRequest && g_sCodeChannel === oParsedUrl.sCodeChannel && performance.now() - g_nLastCheck < STORE_STATE_CHANNEL) {
		return;
	}
	if (g_oRequest && g_sCodeChannel === oParsedUrl.sCodeChannel) {
		return;
	}
	cancelRequest();
	g_sCodeChannel = oParsedUrl.sCodeChannel;
	g_nLastCheck = -1;
	sendRequest();
}

function changedUrlPage(sWay) {
	g_oParsedUrl = parseUrl(location);
	g_sWayTaskUrl = sWay;
	if (!g_oParsedUrl.bCanRedirect || !m_Settings.Get('bAutoRedirectionAllowed')) {
		if (g_nLastCheck === -2) {
			g_nLastCheck = -1;
		}
		return;
	}
	if (!g_oRequest && g_sCodeChannel === g_oParsedUrl.sCodeChannel && performance.now() - g_nLastCheck < STORE_STATE_CHANNEL) {
		if (g_bInProgressBroadcast) {
			redirectByOurPlayer(g_sCodeChannel);
		}
		return;
	}
	if (g_oRequest && g_sCodeChannel === g_oParsedUrl.sCodeChannel) {
		g_nLastCheck = -2;
		return;
	}
	cancelRequest();
	g_sCodeChannel = g_oParsedUrl.sCodeChannel;
	g_nLastCheck = -2;
	sendRequest();
}

function cancelRequest() {
	if (g_oRequest) {
		m_Log.Notice('[content.js] Отменяю незавершенный запрос');
		g_oRequest.abort();
	}
}

function sendRequest() {
	m_Log.Notice(`[content.js] Посылаю запрос для канала ${g_sCodeChannel}`);
	g_oRequest = new XMLHttpRequest();
	g_oRequest.addEventListener('loadend', handleResponse);
	g_oRequest.open('POST', 'https://gql.twitch.tv/gql#origin=twilight');
	g_oRequest.responseType = 'json';
	g_oRequest.timeout = 15e3;
	g_oRequest.setRequestHeader('Accept-Language', 'en-US');
	g_oRequest.setRequestHeader('Client-ID', 'kimne78kx3ncx6brgo4mv6wki5h1ko');
	g_oRequest.setRequestHeader('Content-Type', 'text/plain; charset=UTF-8');
	if (sendRequest._asIdDevice === void 0) {
		sendRequest._asIdDevice = document.cookie.match(/(?:^|;[ \t]?)unique_id=([^;]+)/);
	}
	if (sendRequest._asIdDevice) {
		g_oRequest.setRequestHeader('X-Device-ID', sendRequest._asIdDevice[1]);
	}
	g_oRequest.send(createBodyRequestGql(`query($login: String!) {
			user(login: $login) {
				stream {
					isEncrypted
				}
				watchParty {
					session {
						state
					}
				}
			}
		}`, {
		login: g_sCodeChannel
	}));
}

function handleResponse({target: oRequest}) {
	g_oRequest = null;
	if (oRequest.status >= 200 && oRequest.status < 300 && IsObject(oRequest.response)) {
		const bRedirect = g_nLastCheck === -2;
		g_nLastCheck = performance.now();
		let bBroadcastFinishedOrEncoded = true, bSharedView = false;
		try {
			bBroadcastFinishedOrEncoded = oRequest.response.data.user.stream.isEncrypted === true;
			bSharedView = oRequest.response.data.user.watchParty.session.state === 'IN_PROGRESS';
		} catch (_) {}
		g_bInProgressBroadcast = !bBroadcastFinishedOrEncoded && !bSharedView;
		if (g_bInProgressBroadcast && bRedirect) {
			redirectByOurPlayer(g_sCodeChannel);
		}
	} else {
		g_nLastCheck = 0;
	}
}

function startOurPlayer(sCodeChannel) {
	const sUrlPlayer = GetUrlOurPlayer(sCodeChannel);
	m_Log.Notice(`[content.js] Перехожу на страницу ${sUrlPlayer}`);
	forbidAutoRedirectionThisPage();
	setUrlPage(sUrlPlayer);
}

function redirectByOurPlayer(sCodeChannel) {
	const sUrlPlayer = GetUrlOurPlayer(sCodeChannel);
	m_Log.Notice(`[content.js] Меняю адрес страницы с ${location.href} на ${sUrlPlayer}`);
	document.documentElement.setAttribute('data-tw5-redirection', sUrlPlayer);
	if (getVersionBrowser() >= 57 && !isMobileDevice()) {
		setUrlPage(sUrlPlayer, true);
	} else if (g_sWayTaskUrl === 'PUSHSTATE') {
		history.back();
	} else {
		forbidAutoRedirectionThisPage();
		setUrlPage(sUrlPlayer);
	}
}

function handlePointerDownAndClick(oEvent) {
	if (g_oParsedUrl) {
		const elLink = oEvent.target.closest('a[href]');
		if (elLink && oEvent.isPrimary !== false && oEvent.button === LEFT_BUTTON && !oEvent.shiftKey && !oEvent.ctrlKey && !oEvent.altKey && !oEvent.metaKey) {
			m_Log.Notice(`[content.js] Произошло событие ${oEvent.type} у ссылки ${elLink.href}`);
			requestStateChannel(parseUrl(elLink));
		}
	}
}

function handlePopState(oEvent) {
	if (g_oParsedUrl) {
		m_Log.Notice(`[content.js] Произошло событие popstate ${location.href}`);
		document.title = 'Twitch';
		if (document.documentElement.hasAttribute('data-tw5-redirection')) {
			m_Log.Notice('[content.js] Завершаю перенаправление');
			oEvent.stopImmediatePropagation();
			setUrlPage(document.documentElement.getAttribute('data-tw5-redirection'));
			return;
		}
		changedUrlPage('POPSTATE');
		if (document.documentElement.hasAttribute('data-tw5-redirection')) {
			m_Log.Notice('[content.js] Скрываю событие popstate');
			oEvent.stopImmediatePropagation();
		}
	}
}

function handlePushState(oEvent) {
	m_Log.Notice(`[content.js] Произошло событие tw5-pushstate ${location.href}`);
	changedUrlPage('PUSHSTATE');
}

function handleStartOurPlayer(oEvent) {
	oEvent.preventDefault();
	if (oEvent.button === LEFT_BUTTON && g_oParsedUrl.sPage === 'POSSIBLE_LIVE_BROADCAST') {
		startOurPlayer(g_oParsedUrl.sCodeChannel);
	} else {
		m_Log.Notice(`[content.js] Не запускать проигрыватель Кнопка=${oEvent.button} Страница=${g_oParsedUrl.sPage}`);
	}
}

function handleSwitchAutoRedirection(oEvent) {
	oEvent.preventDefault();
	m_Settings.Change('bAutoRedirectionAllowed', !m_Settings.Get('bAutoRedirectionAllowed'));
	updateOurButton();
}

function handleClosingHelp(oEvent) {
	oEvent.preventDefault();
	if (oEvent.type !== 'mouseover' || performance.now() > 3e3) {
		m_Log.Notice('[content.js] Закрываю справку');
		oEvent.currentTarget.classList.remove('tw5-help');
		oEvent.currentTarget.removeEventListener('mouseover', handleClosingHelp);
		oEvent.currentTarget.removeEventListener('touchstart', handleClosingHelp);
		m_Settings.Change('bAutoRedirectionNoticed', true);
	}
}

function getOurButton() {
	return document.getElementById('tw5-autoredirection');
}

function updateOurButton() {
	const btn = getOurButton();
	btn.classList.toggle('tw5-forbidden', !m_Settings.Get('bAutoRedirectionAllowed'));
	return btn;
}

function insertOurButton() {
	const targetInsert = document.querySelector('.top-nav__menu > div:last-child > div:first-child');
	if (!targetInsert) {
		return false;
	}
	m_Log.Notice('[content.js] Вставляю нашу кнопку');
	targetInsert.insertAdjacentHTML('afterend', `
	<div class="tw5-автоперенаправление tw5-js-удалить">
		<button type="button" id="tw5-автоперенаправление">
			<svg viewBox="0 0 128 128">
				<g>
					<path d="M64 53h-19.688l-1.313-15.225h57l1.313-14.7h-74.55l3.937 44.888h51.712l-1.8 19.162-16.6 4.463l-16.8-4.463-1.1-11.813h-14.7l1.838 23.362 30.713 8.4l30.45-8.4 4.2-45.675z"/>
				</g>
			</svg>
		</button>
		<div class="tw5-подсказка"></div>
		<style>
			.tw5-автоперенаправление
			{
				flex: 0 0;
				margin: 0 .5rem;
				position: relative;
			}
			#tw5-автоперенаправление
			{
				align-items: center;
				background-color: var(--color-background-button-text-default);
				border-radius: var(--border-radius-rounded);
				display: flex;
				fill: var(--color-fill-button-icon);
				height: var(--button-size-default);
				justify-content: center;
				width: var(--button-size-default);
			}
			#tw5-автоперенаправление:hover
			{
				background-color: var(--color-background-button-text-hover);
				fill: var(--color-fill-button-icon-hover);
			}
			#tw5-автоперенаправление:active
			{
				background-color: var(--color-background-button-text-active);
				fill: var(--color-fill-button-icon-active);
			}
			#tw5-автоперенаправление > svg
			{
				width: 75%;
			}
			.tw5-запрещено > svg
			{
				opacity: .4;
			}
			.tw5-подсказка
			{
				background-color: var(--color-background-tooltip);
				border-radius: var(--border-radius-medium);
				color: var(--color-text-tooltip);
				display: none;
				font-size: var(--font-size-4);
				font-weight: var(--font-weight-semibold);
				left: 50%;
				line-height: 1.22;
				margin-top: 10px;
				max-width: 25.4rem;
				padding: 6px;
				pointer-events: none;
				position: absolute;
				top: 100%;
				transform: translateX(-50%);
				width: -moz-max-content;
				width: max-content;
				z-index: var(--z-index-modal);
			}
			.tw5-подсказка::after
			{
				background-color: inherit;
				border-radius: var(--border-radius-small) 0 0 0;
				content: "";
				height: 6px;
				left: 50%;
				position: absolute;
				top: -3px;
				transform: translateX(-50%) rotate(45deg);
				width: 6px;
				z-index: var(--z-index-below);
			}
			.tw5-автоперенаправление:hover .tw5-подсказка
			{
				display: block;
			}
			.tw5-справка .tw5-подсказка
			{
				background: #f00000;
				color: #fff;
				display: block;
				pointer-events: auto;
			}
		</style>
	</div>
	`);
	const btn = updateOurButton();
	btn.nextElementSibling.textContent = m_i18n.GetMessage('J0600');
	btn.addEventListener('click', handleStartOurPlayer);
	btn.addEventListener('contextmenu', handleSwitchAutoRedirection);
	if (!m_Settings.Get('bAutoRedirectionNoticed')) {
		btn.parentNode.classList.add('tw5-help');
		btn.parentNode.addEventListener('mouseover', handleClosingHelp);
		btn.parentNode.addEventListener('touchstart', handleClosingHelp, {
			passive: false
		});
	}
	return true;
}

function insertOurButtonInFirstTimes() {
	if (!g_oParsedUrl.bMobileVersion) {
		insertOurButton();
		window.addEventListener('tw5-changedheader', () => {
			if (!getOurButton()) {
				insertOurButton();
			}
		});
	}
}

function interceptFunctions() {
	let _bNotIntercept = false;
	window.addEventListener('tw5-notintercept', () => {
		_bNotIntercept = true;
	});
	const oTitleDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
	Object.defineProperty(document, 'title', {
		configurable: oTitleDescriptor.configurable,
		enumerable: oTitleDescriptor.enumerable,
		get() {
			return oTitleDescriptor.get.call(this);
		},
		set(title) {
			if (_bNotIntercept) {
				oTitleDescriptor.set.call(this, title);
			} else if (this.documentElement.hasAttribute('data-tw5-redirection')) {} else {
				oTitleDescriptor.set.call(this, title);
				window.dispatchEvent(new CustomEvent('tw5-changedheader'));
			}
		}
	});
	const fPushState = history.pushState;
	history.pushState = function(state, title) {
		if (_bNotIntercept) {
			fPushState.apply(this, arguments);
		} else if (document.documentElement.hasAttribute('data-tw5-redirection')) {} else {
			const sWas = location.pathname;
			fPushState.apply(this, arguments);
			if (sWas !== location.pathname) {
				oTitleDescriptor.set.call(document, 'Twitch');
				window.dispatchEvent(new CustomEvent('tw5-pushstate'));
			}
		}
	};
}

function allowWorkChat() {
	const fGetItem = Storage.prototype.getItem;
	Storage.prototype.getItem = function(sName) {
		let sValue = fGetItem.apply(this, arguments);
		if (sName === 'TwitchCache:Layout' && sValue) {
			sValue = sValue.replace('"isRightColumnClosedByUserAction":true', '"isRightColumnClosedByUserAction":false');
		}
		return sValue;
	};
}

function changeStyleChat() {
	const elStyle = document.createElement('link');
	elStyle.rel = 'stylesheet';
	elStyle.href = chrome.runtime.getURL('content.css');
	elStyle.className = 'tw5-js-remove';
	(document.head || document.documentElement).appendChild(elStyle);
}

function changeBehaviorChat() {
	window.addEventListener('click', oEvent => {
		if (!document.hasFocus()) {
			const {activeElement} = document;
			if (activeElement) {
				if (activeElement.nodeName === 'BODY') {
					activeElement.setAttribute('tabindex', '-1');
					activeElement.focus();
					activeElement.removeAttribute('tabindex');
				} else {
					activeElement.focus();
				}
			}
		}
		if (oEvent.button !== LEFT_BUTTON) {
			return;
		}
		const elLink = oEvent.target.closest('a[href^="http:"],a[href^="https:"],a[href]:not([href=""]):not([href^="#"]):not([href*=":"]):not([href$="/not-a-location"])');
		if (!elLink) {
			return;
		}
		m_Log.Notice(`[content.js] Открываю ссылку в новой вкладке: ${elLink.getAttribute('href')}`);
		elLink.target = '_blank';
		oEvent.stopImmediatePropagation();
	}, true);
}

function removeTailsOldVersion() {
	const selRemove = document.getElementsByClassName('tw5-js-remove');
	while (selRemove.length !== 0) {
		m_Log.Notice(`[content.js] Удаляю ${selRemove[0].nodeName} старой версии`);
		selRemove[0].remove();
	}
	window.dispatchEvent(new CustomEvent('tw5-notintercept'));
}

AddHandlerExceptions(() => {
	m_Log.Notice(`[content.js] Запущен ${performance.now().toFixed()}мс ${location.href}`);
	if (parseUrl(location).sPage === 'CHAT_CHANNEL') {
		insertByPage(allowWorkChat);
		if (window.top !== window) {
			changeStyleChat();
			changeBehaviorChat();
		}
		return;
	}
	removeTailsOldVersion();
	const sEvent = window.PointerEvent ? 'pointerdown' : 'mousedown';
	window.addEventListener(sEvent, handlePointerDownAndClick, true);
	window.addEventListener('click', handlePointerDownAndClick, true);
	window.addEventListener('popstate', handlePopState);
	m_Settings.Restore().then(() => {
		changedUrlPage('LOAD');
		window.addEventListener('tw5-pushstate', handlePushState);
		insertByPage(interceptFunctions);
		insertOurButtonInFirstTimes();
	}).catch(m_Debug.CaughtException);
})();