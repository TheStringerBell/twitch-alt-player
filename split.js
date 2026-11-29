'use strict';

// Split view: two full players side by side and one shared chat column on the right.
// Each pane is player.html?channel=X&split=left|right; the pane tells us its channel and
// chat address, and asks us to show its chat when the HUD chat button (or C) is used.
(() => {
	const params = new URLSearchParams(location.search);
	const panes = {
		left: document.getElementById('pane-left'),
		right: document.getElementById('pane-right')
	};
	const elChat = document.getElementById('chat');
	const state = {
		left: null,
		right: null
	};
	let owner = 'left';

	function cleanChannel(value) {
		return /^[a-z0-9_]{1,25}$/.test(value || '') ? value : '';
	}
	function updateTitle() {
		const names = [ state.left, state.right ].map(info => info ? info.channel : '…');
		document.title = `${names[0]} | ${names[1]}`;
	}
	function showChat() {
		for (const name of Object.keys(panes)) {
			panes[name].classList.toggle('chat-owner', name === owner);
		}
		const info = state[owner];
		if (info && elChat.getAttribute('src') !== info.chatUrl) {
			elChat.src = info.chatUrl;
		}
	}
	window.addEventListener('message', event => {
		if (event.origin !== location.origin || !event.data || typeof event.data.tw5split != 'string') {
			return;
		}
		const name = Object.keys(panes).find(key => panes[key].contentWindow === event.source);
		if (!name) {
			return;
		}
		const {tw5split: type, channel, chatUrl} = event.data;
		if (type === 'hello') {
			if (!cleanChannel(channel) || typeof chatUrl != 'string' || !chatUrl.startsWith('https://www.twitch.tv/')) {
				return;
			}
			state[name] = {
				channel,
				chatUrl
			};
			updateTitle();
			if (name === owner) {
				showChat();
			}
		} else if (type === 'chat') {
			if (name === owner && !document.body.classList.contains('chat-hidden')) {
				document.body.classList.add('chat-hidden');
			} else {
				document.body.classList.remove('chat-hidden');
				owner = name;
				showChat();
			}
		}
	});

	const LAYOUT_KEY = 'tw5-split-layout';
	function applyLayout(layout) {
		const stacked = layout === 'stacked';
		document.body.classList.toggle('stacked', stacked);
		document.getElementById('layout-side').classList.toggle('active', !stacked);
		document.getElementById('layout-stacked').classList.toggle('active', stacked);
		try {
			localStorage.setItem(LAYOUT_KEY, stacked ? 'stacked' : 'side');
		} catch (_) {}
	}
	let savedLayout = 'side';
	try {
		savedLayout = localStorage.getItem(LAYOUT_KEY) || 'side';
	} catch (_) {}
	applyLayout(params.get('layout') || savedLayout);
	document.getElementById('layout-side').addEventListener('click', () => applyLayout('side'));
	document.getElementById('layout-stacked').addEventListener('click', () => applyLayout('stacked'));

	const left = cleanChannel(params.get('left'));
	const right = cleanChannel(params.get('right'));
	if (!left || !right) {
		location.replace(chrome.runtime.getURL('player.html') + (left || right ? '?channel=' + (left || right) : ''));
		return;
	}
	panes.left.src = `player.html?channel=${left}&split=left`;
	panes.right.src = `player.html?channel=${right}&split=right`;
	updateTitle();
	showChat();
})();
