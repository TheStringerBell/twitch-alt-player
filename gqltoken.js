'use strict';

{
	function interceptFunction() {
		const originalFunction = window.fetch;
		window.fetch = function(address, params) {
			const promise = originalFunction(address, params);
			if (address === 'https://gql.twitch.tv/integrity' && params && params.method && params.method.toUpperCase() === 'POST' && params.headers && params.headers.Authorization) {
				promise.then(answer => {
					if (answer.ok && answer.status === 200) {
						return answer.clone().json().then(({token: sToken, expiration: nExpiresAfter}) => {
							if (typeof sToken == 'string' && sToken && Number.isSafeInteger(nExpiresAfter)) {
								const nowTime = Date.now();
								nExpiresAfter = Math.min(Math.max(nExpiresAfter - 3 * 60 * 1e3, nowTime + 1 * 60 * 60 * 1e3), nowTime + 24 * 60 * 60 * 1e3);
								document.cookie = `tw5~gqltoken=${encodeURIComponent(JSON.stringify({
									sToken,
									nExpiresAfter
								}))}; path=/tw5~storage/; samesite=none; secure; max-age=86400`;
							}
						});
					}
				}).catch(reason => {});
			}
			return promise;
		};
	}
	function insertByPage(callback) {
		const script = document.createElement('script');
		script.textContent = `\n\t\t'use strict';\n\t\t(${callback})();\n\t`;
		(document.head || document.documentElement).appendChild(script);
		script.remove();
	}
	insertByPage(interceptFunction);
}