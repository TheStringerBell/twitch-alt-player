'use strict';

const VERSION_EXTENSION = chrome.runtime.getManifest().version;

const LOAD_LIST_VARIANTS_NOT_LONGER = 3e4;

const LOAD_LIST_SEGMENTS_NOT_LONGER = 6e3;

const PROCESSING_WAITING_DOWNLOAD = 1;

const PROCESSING_LOADING = 2;

const PROCESSING_LOADED = 3;

const PROCESSING_CONVERTED = 4;

const STATE_START = 1;

const STATE_START_BROADCAST = 2;

const STATE_FINISHING_BROADCAST = 3;

const STATE_DOWNLOAD = 4;

const STATE_START_PLAYBACK = 5;

const STATE_PLAYBACK = 6;

const STATE_STOPPED = 7;

const STATE_REPLAY = 8;

const STATE_SWAP_VARIANT = 9;

const SUBSCRIPTION_UPDATING = -1;

const SUBSCRIPTION_UNAVAILABLE = 0;

const SUBSCRIPTION_UNSTYLED = 1;

const SUBSCRIPTION_NOT_NOTIFY = 2;

const SUBSCRIPTION_NOTIFY = 3;

const CODE_RESPONSE = 'The server returned code ';

let g_nExactTime = NaN;
// Fork: 'left' or 'right' when this player runs as a pane of our split.html, otherwise ''.
const g_sSplitPane = (() => {
	try {
		const sPane = new URLSearchParams(location.search.slice(1)).get('split');
		if ((sPane === 'left' || sPane === 'right') && window.top !== window && window.parent === window.top && window.parent.location.href.startsWith(chrome.runtime.getURL('split.html'))) {
			return sPane;
		}
	} catch (_) {}
	return '';
})();
function postToSplit(oMessage) {
	if (g_sSplitPane) {
		window.parent.postMessage(Object.assign({}, oMessage), location.origin);
	}
}

if (!navigator.clipboard) {
	navigator.clipboard = {};
}

if (!navigator.clipboard.writeText) {
	navigator.clipboard.writeText = function(sText) {
		Check(typeof sText == 'string');
		return new Promise(AddHandlerExceptions((fnResolve, fnReject) => {
			const elText = document.createElement('input');
			elText.type = 'text';
			elText.readOnly = true;
			elText.value = sText;
			elText.style.position = 'fixed';
			elText.style.left = '-100500px';
			document.body.appendChild(elText);
			elText.select();
			const bSucceeded = document.execCommand('copy');
			elText.remove();
			if (bSucceeded) {
				fnResolve();
			} else {
				fnReject();
			}
		}));
	};
}

function Text(sCode, sSubst) {
	return m_i18n.GetMessage(sCode, sSubst);
}

function Round(nValue, nPrecision) {
	Check(typeof nValue == 'number' && Number.isInteger(nPrecision) && nPrecision >= 0 && nPrecision <= 20);
	if (nPrecision === 0) {
		return Math.round(nValue);
	}
	const num = Math.pow(10, nPrecision);
	return Math.round(nValue * num) / num;
}

function Limit(nValue, nMinimum, nMaximum) {
	Check(Number.isFinite(nValue) && Number.isFinite(nMinimum) && Number.isFinite(nMaximum) && nMinimum <= nMaximum);
	return Math.min(Math.max(nValue, nMinimum), nMaximum);
}

function chain(vObject, ...asProperty) {
	Check(asProperty.length !== 0);
	for (const sProperty of asProperty) {
		if (!IsObject(vObject)) {
			return null;
		}
		Check(IsNonEmptyString(sProperty));
		vObject = vObject[sProperty];
	}
	return vObject;
}

function ResolveRelativeUrl(sRelativeUrl, sAbsoluteBaseUrl) {
	return new URL(sRelativeUrl, sAbsoluteBaseUrl).href;
}

let g_sHeaderDocument = document.title;

let g_bBroadcastEndedTab = false;

function ChangeHeaderDocument(sHeader) {
	g_sHeaderDocument = sHeader;
	document.title = g_bBroadcastEndedTab ? `\u26D4 ENDED \u00B7 ${sHeader}` : sHeader;
}

function MarkTabBroadcastEnded(bEnded) {
	if (g_bBroadcastEndedTab === bEnded) {
		return;
	}
	g_bBroadcastEndedTab = bEnded;
	ChangeHeaderDocument(g_sHeaderDocument);
	const elIcon = document.querySelector('link[rel=icon]');
	if (elIcon) {
		elIcon.href = bEnded ? 'ended.svg' : 'manifest.svg';
	}
}

function checkPermissionsExtension() {
	if (!chrome.permissions) {
		return Promise.resolve();
	}
	return new Promise(fnResolve => {
		chrome.permissions.contains({
			origins: chrome.runtime.getManifest().permissions.filter(sResolution => sResolution.includes(':'))
		}, bAllowed => {
			if (chrome.runtime.lastError) {
				console.error('permissions.contains', chrome.runtime.lastError.message);
				m_Debug.FinishWorkAndShowMessage('J0221');
			}
			if (!bAllowed) {
				m_Debug.FinishWorkAndShowMessage('J0215');
			}
			fnResolve();
		});
	});
}

getCurrentTab.nIdTab = NaN;

getCurrentTab.cStorageCookies = '';

function getCurrentTab() {
	return new Promise(fnResolve => {
		chrome.tabs.getCurrent(AddHandlerExceptions(oTab => {
			if (chrome.runtime.lastError || !IsObject(oTab) || !Number.isSafeInteger(oTab.id) || oTab.id === chrome.tabs.TAB_ID_NONE) {
				console.error('tabs.getCurrent', chrome.runtime.lastError && chrome.runtime.lastError.message);
				m_Debug.FinishWorkAndShowMessage('J0221');
			}
			getCurrentTab.nIdTab = oTab.id;
			if (typeof oTab.cookieStoreId == 'string') {
				getCurrentTab.cStorageCookies = oTab.cookieStoreId;
			}
			m_Log[getCurrentTab.cStorageCookies ? 'Info' : 'Warn'](`[API] Cookie store: ${getCurrentTab.cStorageCookies}`);
			fnResolve();
		}));
	});
}

function getAllCookies(sUrl) {
	return new Promise(fnResolve => {
		const oParams = {
			url: sUrl
		};
		if (getCurrentTab.cStorageCookies) {
			oParams.storeId = getCurrentTab.cStorageCookies;
		}
		chrome.cookies.getAll(oParams, AddHandlerExceptions(aoCookies => {
			if (!chrome.runtime.lastError && Array.isArray(aoCookies)) {
				const nCurrentTime = Date.now() / 1e3;
				aoCookies = aoCookies.filter(({session, expirationDate}) => session || expirationDate > nCurrentTime);
				m_Log.Info(`[API] Cookie count: ${aoCookies.length}`);
				fnResolve(aoCookies);
			} else if (chrome.runtime.lastError && chrome.runtime.lastError.message.includes('firstPartyDomain')) {
				m_Debug.FinishWorkAndShowMessage('J0216');
			} else {
				console.error('cookies.getAll', chrome.runtime.lastError && chrome.runtime.lastError.message);
				m_Debug.FinishWorkAndShowMessage('J0221');
			}
		}));
	});
}

function removeCookie(sName, sUrl) {
	return new Promise(fnResolve => {
		chrome.cookies.remove({
			name: sName,
			url: sUrl
		}, AddHandlerExceptions(() => {
			if (chrome.runtime.lastError) {
				console.error('cookies.remove', chrome.runtime.lastError.message);
				m_Debug.FinishWorkAndShowMessage('J0221');
			}
			fnResolve();
		}));
	});
}

function OpenUrlInNewTab(sUrl) {
	chrome.tabs.getCurrent(AddHandlerExceptions(oTab => {
		const oParams = {
			url: sUrl
		};
		if (IsObject(oTab) && Number.isInteger(oTab.index) && oTab.index >= 0) {
			oParams.index = oTab.index + 1;
		}
		chrome.tabs.create(oParams);
	}));
}

function WriteTextInLocalFile(sText, sTypeData, sNameFile) {
	Check(typeof sText == 'string' && IsNonEmptyString(sTypeData) && IsNonEmptyString(sNameFile));
	const elLink = document.createElement('a');
	elLink.href = URL.createObjectURL(new Blob([ sText ], {
		type: sTypeData
	}));
	elLink.download = sNameFile;
	elLink.dispatchEvent(new MouseEvent('click'));
}

function createHandlerEventsElement(fnCall) {
	return AddHandlerExceptions(oEvent => {
		if (oEvent.target.nodeType === Node.ELEMENT_NODE) {
			fnCall(oEvent);
		}
	});
}

function IsEventForLinks(oEvent) {
	return !!oEvent.target.closest('a[href]');
}

function ElementInThisPointCanScroll(x, y) {
	for (let elElement = document.elementFromPoint(x, y); elElement; elElement = elElement.parentElement) {
		if (ThisElementCanScroll(elElement)) {
			return true;
		}
	}
	return false;
}

function ThisElementCanScroll(elElement) {
	const oStyle = getComputedStyle(elElement);
	return (oStyle.overflowY === 'scroll' || oStyle.overflowY === 'auto') && elElement.clientHeight < elElement.scrollHeight;
}

function thisElementFullyScrolled(elemElement) {
	return elemElement.scrollHeight - elemElement.scrollTop - elemElement.clientHeight < 2;
}

function ShowElement(vElement, bShow) {
	const elElement = NodeById(vElement);
	if (bShow) {
		elElement.removeAttribute('hidden');
	} else {
		elElement.setAttribute('hidden', '');
	}
	return elElement;
}

function ElementShown(vElement) {
	return !NodeById(vElement).hasAttribute('hidden');
}

function ChangeButton(vButton, vState) {
	const elButton = NodeById(vButton);
	const nState = Number(vState);
	const selState = elButton.getElementsByTagName('use');
	Check(nState >= 0 && nState < selState.length);
	for (let ix = 0; ix < selState.length; ++ix) {
		if (ix === nState) {
			const sHint = selState[ix].getAttributeNS('http://www.w3.org/1999/xlink', 'title');
			if (sHint) {
				elButton.title = Text(sHint);
			}
			selState[ix].removeAttribute('display');
		} else {
			selState[ix].setAttribute('display', 'none');
		}
	}
	return elButton;
}

const m_Debug = (() => {
	const MAX_LENGTH_STRING_REPORT = 15e4;
	let _sTokenBroadcast = '';
	let _sTokenBroadcastNoAds = '';
	let _sListVariants = '';
	let _asListsSegments = [];
	function InsertLinksForFetchFiles(elForm) {}
	function ShowPage() {
		try {
			m_FullscreenMode.TurnOff();
		} catch (_) {}
		document.body.textContent = '';
		for (let node of document.querySelectorAll('link[rel="stylesheet"], style')) {
			node.remove();
		}
		for (let node of [ document.documentElement, document.body ]) {
			node.removeAttribute('class');
			node.removeAttribute('style');
			node.removeAttribute('hidden');
		}
		return new Promise(fnResolve => {
			const node = document.createElement('iframe');
			node.src = 'report.html';
			node.style.position = 'fixed';
			node.style.top = '0';
			node.style.left = '0';
			node.style.width = '100%';
			node.style.height = '100%';
			node.style.zIndex = '100500';
			node.style.border = '0';
			node.addEventListener('load', () => {
				m_i18n.TranslateDocument(node.contentDocument);
				fnResolve(node.contentDocument);
			});
			document.body.appendChild(node);
		});
	}
	function ShowForm(oDocument, sIdForm, bConfigureBackground) {
		if (bConfigureBackground) {
			oDocument.documentElement.classList.add(sIdForm);
		}
		for (let elShowOrHide, selShowOrHide = oDocument.forms, ix = 0; elShowOrHide = selShowOrHide[ix]; ++ix) {
			if (elShowOrHide.id === sIdForm) {
				ShowElement(elShowOrHide, true);
				const elFocus = elShowOrHide.querySelector('[autofocus]');
				if (elFocus) {
					elFocus.focus();
				}
			} else {
				ShowElement(elShowOrHide, false);
			}
		}
	}
	function ShowMessage(sMessage, sCodeLinks, sUrlLinks) {
		ShowPage().then(oDocument => {
			oDocument.getElementById('debug-textmessage').textContent = sMessage;
			if (sCodeLinks) {
				const elemLink = oDocument.getElementById('debug-linkmessage');
				elemLink.textContent = Text(sCodeLinks);
				elemLink.href = sUrlLinks;
			}
			ShowForm(oDocument, 'debug-msg', true);
		});
	}
	function ShowAndSendReport(oReport, bufSend) {
		ShowPage().then(oDocument => {
			let elForm;
			if (oReport.ReasonFinishingWork === 'SEND FEEDBACK') {
				elForm = oDocument.getElementById('debug-feedback');
			} else {
				elForm = oDocument.getElementById('debug-err');
				InsertLinksForFetchFiles(elForm);
			}
			elForm.elements['debug-crashreport'].value = JSON.stringify(oReport);
			ShowForm(oDocument, elForm.id, true);
			oDocument.addEventListener('reset', oEvent => {
				oEvent.preventDefault();
				window.location.reload(true);
			});
			let oRequest, oData, nCode;
			oDocument.addEventListener('submit', oEvent => {
				oEvent.preventDefault();
				if (oEvent.target.id === 'debug-inprogresssending') {
					nCode = 200;
					oRequest.abort();
					return;
				}
				oDocument.getElementById('debug-progresssending').value = 0;
				ShowForm(oDocument, 'debug-inprogresssending', false);
				nCode = 0;
				if (!oRequest) {
					oRequest = new XMLHttpRequest();
					oRequest.upload.addEventListener('progress', oEvent => {
						oDocument.getElementById('debug-progresssending').value = oEvent.loaded / oEvent.total;
					});
					oRequest.addEventListener('load', () => {
						nCode = oRequest.status;
					});
					oRequest.addEventListener('loadend', () => {
						if (nCode >= 200 && nCode <= 299) {
							window.location.reload(true);
						} else if (nCode === 474) {
							showForm('debug-browseroutdated', true);
						} else if (nCode >= 400 && nCode <= 499) {
							ShowForm(oDocument, 'debug-versionoutdated', true);
						} else {
							ShowForm(oDocument, 'debug-failuresending', true);
						}
					});
					oData = new FormData(elForm);
					if (bufSend) {
						oData.append('debug-transportstream-0', new Blob([ bufSend ], {
							type: 'video/mp2t'
						}));
					}
				}
				// Fork: never send reports to the original developer, they are about code they didn't write.
				// Behave as if the report was sent (the player restarts).
				console.warn('[Alt Player fork] Report not sent (reporting is disabled in this fork)');
				nCode = 200;
				oRequest.dispatchEvent(new ProgressEvent('loadend'));
			});
		});
	}
	function saveTokenBroadcast(sTokenBroadcast, bNoAds) {
		sTokenBroadcast = LimitLengthString(sTokenBroadcast, MAX_LENGTH_STRING_REPORT);
		if (bNoAds) {
			_sTokenBroadcastNoAds = sTokenBroadcast;
		} else {
			_sTokenBroadcast = sTokenBroadcast;
		}
	}
	function SaveListVariants(sListVariants) {
		_sListVariants = sListVariants;
	}
	function SaveListSegments(sListSegments) {
		if (_asListsSegments.length === 10) {
			_asListsSegments.shift();
		}
		_asListsSegments.push(sListSegments);
	}
	function SaveTransportStream(oSegment) {}
	function SaveConvertedSegment(oSegment) {}
	function compressList(sList) {
		return LimitLengthString(sList.replace(/^(?:https?:\/\/|#EXT-X-TWITCH-PREFETCH:).+$/gm, sString => LimitLengthString(sString, 100)), MAX_LENGTH_STRING_REPORT);
	}
	function SniffCpuAndRam(fnCall) {
		const oCpuAndRam = {
			capacity: navigator.deviceMemory,
			numOfProcessors: navigator.hardwareConcurrency
		};
		if (performance.memory) {
			oCpuAndRam.jsHeapSizeLimit = Math.round(performance.memory.jsHeapSizeLimit / 1024 / 1024);
			oCpuAndRam.totalJSHeapSize = Math.round(performance.memory.totalJSHeapSize / 1024 / 1024);
			oCpuAndRam.usedJSHeapSize = Math.round(performance.memory.usedJSHeapSize / 1024 / 1024);
		}
		try {
			chrome.system.memory.getInfo(oRam => {
				try {
					oCpuAndRam.capacity = Round(oRam.capacity / 1024 / 1024 / 1024, 1);
					oCpuAndRam.availableCapacity = Round(oRam.availableCapacity / 1024 / 1024 / 1024, 1);
					chrome.system.cpu.getInfo(oCpu => {
						try {
							oCpuAndRam.numOfProcessors = oCpu.numOfProcessors;
							oCpuAndRam.modelName = oCpu.modelName;
							oCpuAndRam.archName = oCpu.archName;
						} catch (_) {}
						fnCall(oCpuAndRam);
					});
				} catch (_) {
					fnCall(oCpuAndRam);
				}
			});
		} catch (_) {
			fnCall(oCpuAndRam);
		}
	}
	function SniffGpu() {
		try {
			const oContext = document.createElement('canvas').getContext('webgl');
			const oExtension = oContext.getExtension('WEBGL_debug_renderer_info');
			return `${oContext.getParameter(oExtension.UNMASKED_VENDOR_WEBGL)} | ${oContext.getParameter(oExtension.UNMASKED_RENDERER_WEBGL)}`;
		} catch (_) {}
	}
	function getParamsConnection() {
		const oConnection = navigator.connection || {};
		return {
			online: navigator.onLine,
			effectiveType: oConnection.effectiveType,
			downlink: oConnection.downlink,
			rtt: oConnection.rtt,
			type: oConnection.type,
			downlinkMax: oConnection.downlinkMax
		};
	}
	function GetLanguages() {
		try {
			return `${navigator.language} | ${navigator.languages} | ${Text('J0103')}`;
		} catch (_) {}
	}
	function GetInstallDate() {
		try {
			const oInstall = new Intl.DateTimeFormat().resolvedOptions();
			oInstall.timezoneOffset = new Date().getTimezoneOffset();
			return oInstall;
		} catch (_) {}
	}
	function CreateShowAndSendReport(sReasonFinishingWork, bufSend) {
		SniffCpuAndRam(oCpuAndRam => {
			ShowAndSendReport({
				ReasonFinishingWork: sReasonFinishingWork,
				VersionExtension: VERSION_EXTENSION,
				WebBrowser: navigator.userAgent,
				Time: new Date().toISOString(),
				Url: window.location.href,
				Incognito: chrome.extension.inIncognitoContext,
				Desync: Date.now() - performance.now() - g_nExactTime,
				Magician: m_Magician.GetState(),
				Pulse: m_Pulse.GetDataForReport(),
				Settings: m_Settings.GetDataForReport(),
				Stats: m_Stats.GetDataForReport(),
				Languages: GetLanguages(),
				InstallDate: GetInstallDate(),
				Connection: getParamsConnection(),
				Gpu: SniffGpu(),
				CpuAndRam: oCpuAndRam,
				PointsTouch: navigator.maxTouchPoints,
				Screen: {
					top: window.screen.top,
					left: window.screen.left,
					width: window.screen.width,
					height: window.screen.height,
					availTop: window.screen.availTop,
					availLeft: window.screen.availLeft,
					availWidth: window.screen.availWidth,
					availHeight: window.screen.availHeight,
					colorDepth: window.screen.colorDepth,
					pixelDepth: window.screen.pixelDepth,
					orientation: typeof window.screen.orientation == 'object' ? window.screen.orientation.type : void 0,
					screenX: window.screenX,
					screenY: window.screenY,
					outerWidth: window.outerWidth,
					outerHeight: window.outerHeight,
					innerWidth: window.innerWidth,
					innerHeight: window.innerHeight,
					devicePixelRatio: window.devicePixelRatio
				},
				TokenBroadcast: _sTokenBroadcast,
				TokenBroadcastNoAds: _sTokenBroadcastNoAds,
				ListVariants: compressList(_sListVariants),
				ListsSegments: _asListsSegments.map(compressList),
				Log: m_Log.GetDataForReport()
			}, bufSend);
		});
	}
	function FinishWorkAndShowMessage(sCodeMessage, sCodeLinks, sUrlLinks) {
		if (!g_bWorkFinished) {
			console.error(sCodeMessage);
			FinishWork(false);
			ShowMessage(Text(sCodeMessage), sCodeLinks, sUrlLinks);
		}
		throw void 0;
	}
	function FinishWorkAndSendReport(sReasonFinishingWork, bufSend) {
		if (!g_bWorkFinished) {
			console.error(sReasonFinishingWork);
			sReasonFinishingWork = LimitLengthString(String(sReasonFinishingWork), MAX_LENGTH_STRING_REPORT);
			if (sReasonFinishingWork.includes('out of memory')) {
				FinishWorkAndShowMessage('J0200');
			}
			try {
				m_Player.ShowState('Info', 'Finishing work');
				g_aoQueue.ShowState();
			} catch (_) {}
			FinishWork(false);
			CreateShowAndSendReport(sReasonFinishingWork, bufSend);
		}
		throw void 0;
	}
	function CaughtException(vException) {
		FinishWorkAndSendReport(TranslateExceptionInString(vException));
	}
	function FinishWorkAndSendFeedback() {
		try {
			FinishWorkAndSendReport('SEND FEEDBACK');
		} catch (_) {}
	}
	return {
		CaughtException,
		FinishWorkAndShowMessage,
		FinishWorkAndSendReport,
		FinishWorkAndSendFeedback,
		saveTokenBroadcast,
		SaveListVariants,
		SaveListSegments,
		SaveTransportStream,
		SaveConvertedSegment
	};
})();

class CancelPromise {
	constructor() {
		this.bCancelled = false;
		this._fnHandler = null;
	}
	Cancel() {
		this.bCancelled = true;
		if (this._fnHandler) {
			this._fnHandler();
			this._fnHandler = null;
		}
	}
	ReplaceHandler(fnHandler) {
		Check(!this.bCancelled);
		Check(typeof fnHandler == 'function' || fnHandler === null);
		this._fnHandler = fnHandler;
	}
}

CancelPromise.REASON = new Error('PROMISE_CANCELLED');

function Wait(oCancelPromise, nMilliseconds) {
	if (oCancelPromise && oCancelPromise.bCancelled) {
		return Promise.reject(CancelPromise.REASON);
	}
	if (nMilliseconds === -Infinity) {
		let oPromise = Promise.resolve();
		if (oCancelPromise) {
			oPromise = oPromise.then(() => {
				if (oCancelPromise.bCancelled) {
					throw CancelPromise.REASON;
				}
			});
		}
		return oPromise;
	}
	Check(Number.isFinite(nMilliseconds));
	nMilliseconds = Math.round(nMilliseconds);
	Check(nMilliseconds >= 0 && nMilliseconds <= 2147483647);
	if (oCancelPromise) {
		return new Promise((fnResolve, fnReject) => {
			const nTimer = setTimeout(() => {
				oCancelPromise.ReplaceHandler(null);
				fnResolve();
			}, nMilliseconds);
			oCancelPromise.ReplaceHandler(() => {
				clearTimeout(nTimer);
				fnReject(CancelPromise.REASON);
			});
		});
	}
	return new Promise(fnResolve => {
		setTimeout(fnResolve, nMilliseconds);
	});
}

class Segment {
	constructor(nProcessing, vData, nDuration, bDiscontinuity, nNumber) {
		Check(typeof nProcessing == 'number' && nProcessing >= PROCESSING_WAITING_DOWNLOAD && nProcessing <= PROCESSING_CONVERTED);
		Check(typeof vData == 'number' && nProcessing >= PROCESSING_LOADED || typeof vData == 'string' && nProcessing === PROCESSING_WAITING_DOWNLOAD || IsObject(vData) && nProcessing > PROCESSING_WAITING_DOWNLOAD);
		switch (arguments.length) {
		  case 2:
			nDuration = 0;
			bDiscontinuity = true;

		  case 4:
			Check(Number.isFinite(nDuration) && nDuration >= 0);
			Check(typeof bDiscontinuity == 'boolean');
			nNumber = ++Segment._nNumber;

		  case 5:
			Check(Number.isFinite(nNumber));
			break;

		  default:
			Check(false);
		}
		if (typeof vData == 'number') {
			m_Log.Notice(`[Queue] Segment added ${nNumber} State=${vData} Processing=${nProcessing}`);
		}
		this.nProcessing = nProcessing;
		this.vData = vData;
		this.nDuration = nDuration;
		this.bDiscontinuity = bDiscontinuity;
		this.nNumber = nNumber;
	}
	toString() {
		if (typeof this.vData == 'number') {
			return `${this.nNumber}-${this.nProcessing}-${this.vData}`;
		}
		if (this.bDiscontinuity) {
			return `${this.nNumber}-${this.nProcessing}-R`;
		}
		return `${this.nNumber}-${this.nProcessing}`;
	}
}

Segment._nNumber = 0;

let g_aoQueue = [];

g_aoQueue.TallyConvertedSegments = function() {
	let cCount = 0, nDuration = 0;
	for (;cCount < this.length && this[cCount].nProcessing === PROCESSING_CONVERTED; ++cCount) {
		if (typeof this[cCount].vData != 'number') {
			nDuration += this[cCount].nDuration;
		}
	}
	return {
		cCount,
		nDuration
	};
};

g_aoQueue.Add = function(oSegment) {
	Check(oSegment instanceof Segment);
	for (let obj of this) {
		Check(obj.nNumber !== oSegment.nNumber);
	}
	if (oSegment.nProcessing !== PROCESSING_CONVERTED) {
		this.push(oSegment);
	} else {
		const {cCount, nDuration} = this.TallyConvertedSegments();
		if (nDuration > OVERFLOW_BUFFER * 1.5) {
			m_Debug.FinishWorkAndShowMessage('J0208');
		}
		this.splice(cCount, 0, oSegment);
	}
	return oSegment;
};

g_aoQueue.Remove = function(vElement, cCount = 1) {
	if (cCount === 0) {
		return;
	}
	Check(Number.isInteger(cCount) && cCount > 0);
	let nIndex;
	if (typeof vElement == 'number') {
		Check(Number.isInteger(vElement) && vElement >= 0);
		nIndex = vElement;
	} else if ((nIndex = this.indexOf(vElement)) === -1) {
		Check(vElement instanceof Segment);
		return;
	}
	while (--cCount >= 0) {
		Check(nIndex < this.length);
		switch (this[nIndex].nProcessing) {
		  case PROCESSING_LOADING:
			if (IsObject(this[nIndex].vData)) {
				m_Log.Info(`[Queue] Cancelling download ${this[nIndex]}`);
				this[nIndex].vData.Cancel();
			}
			break;

		  case PROCESSING_LOADED:
			m_Trash.Dump(this[nIndex].vData);
			break;

		  case PROCESSING_CONVERTED:
			if (IsObject(this[nIndex].vData)) {
				m_Trash.Dump(this[nIndex].vData.abSegmentInit);
				m_Trash.Dump(this[nIndex].vData.abMediaSegment);
			}
		}
		m_Log.Info(`[Queue] Removing ${this[nIndex]}`);
		this.splice(nIndex, 1);
	}
};

g_aoQueue.Clear = function() {
	this.Remove(0, this.length);
};

g_aoQueue.ShowState = function() {
	m_Log.Info(`[Queue] ${this.join(' ')}`);
};

class EntryNum {
	constructor(sNameSettings, nStep, nPrecision, sIdNode) {
		Check(nPrecision >= 0 && IsNonEmptyString(sIdNode));
		this._sNameSettings = sNameSettings;
		this._nStep = nStep;
		this._nPrecision = nPrecision;
		this._nAdd = 0;
		this._cInterval = 0;
		this._nTimer = 0;
		m_Event.AddHandler(`dragger-drag-${sIdNode}`, oParams => this._HandleDrag(oParams));
		this._elNum = document.querySelector(`#${sIdNode} > .entrynum-numValue`);
		this.Update();
	}
	Update(nValue = m_Settings.Get(this._sNameSettings)) {
		this._elNum.value = nValue === AUTO_SETTING ? Text(m_Settings.GetParamsSettings(this._sNameSettings).sAutoSetting) : m_i18n.FormatNum(nValue, this._nPrecision);
	}
	_HandleDrag(oParams) {
		const INTERVAL_CHANGE_VALUE = 130;
		if (oParams.nStep === 1) {
			this._nAdd = oParams.elPressed.classList.contains('entrynum-minus') ? -this._nStep : this._nStep;
			this._cInterval = 0;
			this._nTimer = setInterval(() => this._HandleTimer(), INTERVAL_CHANGE_VALUE);
			this._HandleTimer();
		}
		if (oParams.nStep === 3) {
			clearInterval(this._nTimer);
		}
	}
}

EntryNum.prototype._HandleTimer = AddHandlerExceptions(function() {
	const DELAY_CHANGE_VALUE = 3;
	if (++this._cInterval == 1 || this._cInterval > DELAY_CHANGE_VALUE) {
		const oParamsSettings = m_Settings.GetParamsSettings(this._sNameSettings);
		const nValue = m_Settings.Get(this._sNameSettings);
		let nNewValue;
		if (oParamsSettings.sAutoSetting && this._nAdd < 0 && nValue === oParamsSettings.nMinValue || oParamsSettings.sAutoSetting && this._nAdd > 0 && nValue === oParamsSettings.nMaxValue) {
			nNewValue = AUTO_SETTING;
		} else if (nValue === AUTO_SETTING && this._nAdd > 0) {
			nNewValue = oParamsSettings.nMinValue;
		} else if (nValue === AUTO_SETTING && this._nAdd < 0) {
			nNewValue = oParamsSettings.nMaxValue;
		} else {
			nNewValue = nValue + this._nAdd;
		}
		if (nNewValue !== AUTO_SETTING) {
			nNewValue = Limit(Round(nNewValue, this._nPrecision), oParamsSettings.nMinValue, oParamsSettings.nMaxValue);
		}
		if (nNewValue !== nValue) {
			m_Settings.Change(this._sNameSettings, nNewValue);
			this.Update(nNewValue);
			this.AfterChange(nNewValue);
		}
	}
});

EntryNum.prototype.AfterChange = STUB;

const m_Event = (() => {
	let _mapHandlers = new Map();
	function AddHandler(sEvent, fnHandler) {
		Check(IsNonEmptyString(sEvent));
		Check(typeof fnHandler == 'function' || IsObject(fnHandler));
		let setHandlersEvent = _mapHandlers.get(sEvent);
		if (setHandlersEvent === void 0) {
			setHandlersEvent = new Set();
			_mapHandlers.set(sEvent, setHandlersEvent);
		}
		setHandlersEvent.add(fnHandler);
	}
	function RemoveHandler(sEvent, fnHandler) {
		Check(IsNonEmptyString(sEvent));
		Check(typeof fnHandler == 'function' || IsObject(fnHandler));
		const setHandlersEvent = _mapHandlers.get(sEvent);
		if (setHandlersEvent !== void 0) {
			setHandlersEvent.delete(fnHandler);
			if (setHandlersEvent.size === 0) {
				_mapHandlers.delete(sEvent);
			}
		}
	}
	function PostEvent(sEvent, vData) {
		Check(IsNonEmptyString(sEvent));
		m_Log.Info(`[Events] Event occurred ${sEvent}`);
		const setHandlersEvent = _mapHandlers.get(sEvent);
		if (setHandlersEvent !== void 0) {
			Check(setHandlersEvent.size !== 0);
			let oEvent;
			for (let fnHandler of setHandlersEvent.values()) {
				if (typeof fnHandler == 'function') {
					fnHandler(vData, sEvent);
				} else {
					if (oEvent === void 0) {
						oEvent = {
							type: sEvent,
							data: vData
						};
					}
					fnHandler.handleEvent(oEvent);
				}
			}
		}
	}
	return {
		AddHandler,
		RemoveHandler,
		PostEvent
	};
})();

const m_Trash = (() => {
	class TrashInChannelMessages {
		constructor() {
			this._oChannelMessages = null;
		}
		Dump(vJunk) {
			if (IsObject(vJunk)) {
				const bufJunk = vJunk.buffer ? vJunk.buffer : vJunk;
				if (bufJunk.byteLength) {
					m_Log.Info(`[Trash] Discarding ${bufJunk.byteLength} bytes`);
					if (this._oChannelMessages === null) {
						this._oChannelMessages = new MessageChannel();
						this._oChannelMessages.port2.close();
					}
					this._oChannelMessages.port1.postMessage(bufJunk, [ bufJunk ]);
				}
			}
		}
		Burn() {}
	}
	if (isMobileDevice()) {
		return {
			Dump: STUB,
			Burn: STUB
		};
	}
	return new TrashInChannelMessages();
})();

const m_Magician = (() => {
	let _oState = GetNewState();
	function GetState() {
		return _oState;
	}
	function GetNewState() {
		const bShown = !document.hidden;
		const bActive = bShown && document.hasFocus();
		return {
			bShown,
			bActive
		};
	}
	const HandleEvent = AddHandlerExceptions(oEvent => {
		m_Log.Info(`[Focus] Event ${oEvent.type}, old state ${m_Log.O(_oState)}`);
		setTimeout(UpdateState);
	});
	const UpdateState = AddHandlerExceptions(() => {
		const oNewState = GetNewState();
		if (_oState.bShown !== oNewState.bShown || _oState.bActive !== oNewState.bActive) {
			m_Log.Notice(`[Focus] New state ${m_Log.O(oNewState)}`);
			_oState = oNewState;
			m_Event.PostEvent('magician-changedstate', oNewState);
		}
	});
	m_Log.Info(`[Focus] Initial state ${m_Log.O(_oState)}`);
	document.addEventListener('visibilitychange', HandleEvent);
	window.addEventListener('focus', HandleEvent);
	window.addEventListener('blur', HandleEvent);
	return {
		GetState
	};
})();

const m_Pulse = (() => {
	const INTERVAL_CHECK = 970;
	const MIN_DEVIATION_TIME = -30;
	const MAX_DEVIATION_TIME = 200;
	const MAX_DEVIATION_DATE = 40;
	let _nMaxDeviation = 0;
	let _nTimer = 0;
	let _nTime;
	let _nDate;
	const CheckPulse = AddHandlerExceptions(() => {
		const nTime = performance.now();
		const nDate = Date.now();
		const nDeviationTime = nTime - _nTime - INTERVAL_CHECK;
		const nDeviationDate = nDate - _nDate - (nTime - _nTime);
		if (nDeviationTime < MIN_DEVIATION_TIME || nDeviationTime > MAX_DEVIATION_TIME || Math.abs(nDeviationDate) > MAX_DEVIATION_DATE) {
			m_Log.Warn(`[Pulse] ${m_Log.F0(nDeviationTime)} ${m_Log.F0(nDeviationDate)}`);
		}
		_nMaxDeviation = Math.max(_nMaxDeviation, nDeviationTime);
		_nTime = nTime;
		_nDate = nDate;
		_nTimer = setTimeout(CheckPulse, INTERVAL_CHECK);
	});
	function HandleChangeState(nState) {
		if (nState === STATE_FINISHING_BROADCAST || nState === STATE_STOPPED || nState === STATE_REPLAY) {
			if (_nTimer !== 0) {
				m_Log.Info('[Pulse] Timer stopped');
				clearTimeout(_nTimer);
				_nTimer = 0;
			}
		} else if (_nTimer === 0) {
			m_Log.Info('[Pulse] Timer started');
			_nTime = performance.now();
			_nDate = Date.now();
			_nTimer = setTimeout(CheckPulse, INTERVAL_CHECK);
		}
	}
	function GetDataForReport() {
		return _nMaxDeviation;
	}
	m_Event.AddHandler('control-changedstate', HandleChangeState);
	return {
		GetDataForReport
	};
})();

const m_Stats = (() => {
	const RATE_UPDATE_STATS = 3;
	const SIZE_HISTORY_LIST = 30;
	const SIZE_HISTORY_DOWNLOAD = 30;
	const SIZE_HISTORY_BUFFER = 30;
	const SIZE_HISTORY_ADS = 15;
	const HIGHLIGHT_WAITING_RESPONSE = 1;
	const HIGHLIGHT_CONVERTED = 2;
	const HIGHLIGHT_NOT_WATCHED_MIN = 1;
	const HIGHLIGHT_NOT_WATCHED_MAX = .5;
	const HIGHLIGHT_SKIPPED_FRAMES = 100;
	const HIGHLIGHT_RATE_FRAMES = .85;
	const HIGHLIGHT_LOSS_VIDEO_REL = 1 / 5;
	const HIGHLIGHT_LOSS_VIDEO_ABS = 300;
	const HIGHLIGHT_UNDERRUN_BUFFER = 5;
	let _nTimer = 0;
	let _nTargetDuration = 0;
	let _nMinFrameDuration = -Infinity;
	let _nMaxFrameDuration = +Infinity;
	let _oIntervalUpdate = null;
	let _oSegmentsAdded = null;
	let _oSecondsAdded = null;
	let _oThroughputSegment = null;
	let _oThroughputChannel = null;
	let _oWaitingResponse = null;
	let _oNotWatched = null;
	let _cRawSegments = 0;
	let _cRejectedSegments = 0;
	let _cbTotalDownloaded = 0;
	let _cErrorsDownload = 0;
	let _cSkippedSegments = 0;
	let _cNotLoadedSegments = 0;
	let _cLossesVideo = 0;
	let _cLossesSound = 0;
	let _cUnderrunsBuffer = 0;
	let _cUnderrunsBufferEarly = 0;
	let _cOverflowsBuffer = 0;
	let _nSkippedInBuffer = 0;
	let _cCountAds = 0;
	let _anStartAds = [];
	let _anEndAds = [];
	let _nTimeLastUpdate;
	function HighlightSegmentsAdded(nNum) {
		return nNum !== 1 && nNum !== 2;
	}
	function HighlightWaitingResponse(nNum) {
		return nNum >= HIGHLIGHT_WAITING_RESPONSE;
	}
	function HighlightNotWatched(nNum) {
		return nNum < HIGHLIGHT_NOT_WATCHED_MIN || nNum >= m_Settings.Get('nMaxSizeBuffer') + m_Settings.Get('nStretchBuffer') * HIGHLIGHT_NOT_WATCHED_MAX;
	}
	class Analysis {
		constructor(sIdNode, nSizeHistory, nPrecision) {
			Check(nSizeHistory > 0 && nPrecision >= 0);
			this._elTable = NodeById(sIdNode);
			this._anHistory = new Array(nSizeHistory);
			this._ablHighlight = new Array(nSizeHistory);
			this._nPrecision = nPrecision;
			this._Clear();
		}
		Free() {
			this._elTable.textContent = '';
			this._elTable = null;
		}
		Clear() {
			if (this._cFilled !== 0) {
				this._Clear();
			}
		}
		GetLastNum(nStub) {
			return this._cFilled === 0 ? nStub : this._anHistory[this._nIndex];
		}
		AddNum(nNum, vHighlight, vHighlightAvg) {
			const START_HISTORY = 5;
			const bHighlight = Boolean(typeof vHighlight == 'function' ? vHighlight(nNum) : vHighlight);
			if (this._cFilled !== 0) {
				this._elTable.children[START_HISTORY + this._nIndex].classList.add('stats-detailed');
			}
			if (this._cFilled !== this._anHistory.length) {
				++this._cFilled;
			}
			if (++this._nIndex === this._anHistory.length) {
				this._nIndex = 0;
			}
			this._anHistory[this._nIndex] = nNum;
			this._ablHighlight[this._nIndex] = bHighlight;
			let nMinNum = Infinity, bHighlightMin = false;
			let nMaxNum = -Infinity, bHighlightMax = false;
			let nAvgNum = 0, cNums = 0;
			for (let ix = 0; ix < this._cFilled; ++ix) {
				if (Number.isFinite(this._anHistory[ix])) {
					if (this._anHistory[ix] < nMinNum || this._anHistory[ix] === nMinNum && this._ablHighlight[ix]) {
						nMinNum = this._anHistory[ix];
						bHighlightMin = this._ablHighlight[ix];
					}
					if (this._anHistory[ix] > nMaxNum || this._anHistory[ix] === nMaxNum && this._ablHighlight[ix]) {
						nMaxNum = this._anHistory[ix];
						bHighlightMax = this._ablHighlight[ix];
					}
					nAvgNum += this._anHistory[ix];
					++cNums;
				}
			}
			let bHighlightAvg;
			if (cNums === 0) {
				nAvgNum = NaN;
				bHighlightAvg = false;
			} else {
				nAvgNum /= cNums;
				bHighlightAvg = Boolean(typeof vHighlightAvg == 'function' ? vHighlightAvg(nAvgNum) : vHighlightAvg);
			}
			UpdateValue(this._elTable.children[0], this._InString(nMinNum), bHighlightMin);
			UpdateValue(this._elTable.children[2], this._InString(nAvgNum), bHighlightAvg);
			UpdateValue(this._elTable.children[4], this._InString(nMaxNum), bHighlightMax);
			UpdateValue(this._elTable.children[START_HISTORY + this._nIndex], this._InString(nNum), bHighlight).classList.remove('stats-detailed');
			return nAvgNum;
		}
		_Clear() {
			this._cFilled = 0;
			this._nIndex = -1;
			const elFragment = document.createDocumentFragment();
			elFragment.appendChild(document.createElement('td')).className = 'analysis-min';
			elFragment.appendChild(document.createElement('td')).textContent = ' < ';
			elFragment.lastChild.className = 'stats-char';
			elFragment.appendChild(document.createElement('td')).className = 'analysis-avg';
			elFragment.appendChild(document.createElement('td')).textContent = ' < ';
			elFragment.lastChild.className = 'stats-char';
			elFragment.appendChild(document.createElement('td')).className = 'analysis-maximum';
			for (let ix = this._anHistory.length; --ix >= 0; ) {
				elFragment.appendChild(document.createElement('td')).className = 'analysis-history stats-detailed';
			}
			this._elTable.textContent = '';
			this._elTable.appendChild(elFragment);
		}
		_InString(nNum) {
			return Number.isFinite(nNum) ? nNum.toFixed(nNum < 100 ? this._nPrecision : 0) : ' ';
		}
	}
	function UpdateValue(vElement, vValue, bHighlight) {
		const elElement = NodeById(vElement);
		elElement.classList.toggle('stats-highlight', bHighlight);
		elElement.textContent = vValue;
		return elElement;
	}
	function GetTitleProfileH264(nProfileIndication, nConstraintSetFlag) {
		switch (nProfileIndication) {
		  case 66:
			return (nConstraintSetFlag & 64) == 0 ? 'Baseline' : 'Constrained Baseline';

		  case 77:
			return 'Main';

		  case 88:
			return 'Extended';

		  case 100:
			switch (nConstraintSetFlag & 12) {
			  case 8:
				return 'Progressive High';

			  case 12:
				return 'Constrained High';
			}
			return 'High';

		  case 110:
			return (nConstraintSetFlag & 16) == 0 ? 'High 10' : 'High 10 Intra';

		  case 122:
			return (nConstraintSetFlag & 16) == 0 ? 'High 4:2:2' : 'High 4:2:2 Intra';

		  case 244:
			return (nConstraintSetFlag & 16) == 0 ? 'High 4:4:4 Predictive' : 'High 4:4:4 Intra';

		  case 44:
			return 'CAVLC 4:4:4 Intra';
		}
		m_Log.Warn(`[Stats] Unknown H.264 profile ProfileIndication=${nProfileIndication} ConstraintSetFlag=${nConstraintSetFlag}`);
		return `P${nProfileIndication}C${nConstraintSetFlag}`;
	}
	function UpdateStats() {
		document.getElementById('stats-durationview').textContent = m_i18n.TranslateSecondsInString(performance.now() / 1e3, true);
		const {droppedVideoFrames, totalVideoFrames} = m_Player.GetCountSkippedFrames();
		UpdateValue('stats-skipped', droppedVideoFrames, droppedVideoFrames >= HIGHLIGHT_SKIPPED_FRAMES).nextElementSibling.nextElementSibling.textContent = totalVideoFrames;
		let nWaitingDownload = 0, nLoading = 0, cConverted = 0, nConverted = 0;
		for (let oSegment of g_aoQueue) {
			switch (oSegment.nProcessing) {
			  case PROCESSING_WAITING_DOWNLOAD:
				nWaitingDownload += oSegment.nDuration;
				break;

			  case PROCESSING_LOADING:
			  case PROCESSING_LOADED:
				nLoading += oSegment.nDuration;
				break;

			  case PROCESSING_CONVERTED:
				cConverted++;
				nConverted += oSegment.nDuration;
				break;

			  default:
				Check(false);
			}
		}
		const {nWatched, nNotWatched} = m_Player.GetFullnessBuffer();
		let node = UpdateValue('stats-queue', nWaitingDownload.toFixed(1), nWaitingDownload > m_Settings.Get('nMaxSizeBuffer'));
		node = node.nextElementSibling.nextElementSibling;
		node.textContent = nLoading.toFixed(1);
		node = node.nextElementSibling;
		UpdateValue(node, nConverted.toFixed(1), cConverted >= HIGHLIGHT_CONVERTED);
		node = node.nextElementSibling;
		UpdateValue(node, nNotWatched.toFixed(1), HighlightNotWatched(nNotWatched));
		node = node.nextElementSibling.nextElementSibling;
		node.textContent = nWatched.toFixed(1);
	}
	function WindowOpen() {
		return _nTimer !== 0;
	}
	function OpenWindow() {
		if (WindowOpen()) {
			return;
		}
		_oIntervalUpdate = new Analysis('stats-intervalupdate', SIZE_HISTORY_LIST, 1);
		_oSegmentsAdded = new Analysis('stats-segmentsadded', SIZE_HISTORY_LIST, 0);
		_oSecondsAdded = new Analysis('stats-secondsadded', SIZE_HISTORY_LIST, 1);
		_oThroughputSegment = new Analysis('stats-throughputsegment', SIZE_HISTORY_DOWNLOAD, 1);
		_oThroughputChannel = new Analysis('stats-throughputchannel', SIZE_HISTORY_DOWNLOAD, 1);
		_oWaitingResponse = new Analysis('stats-waitingresponse', SIZE_HISTORY_DOWNLOAD, 1);
		_oNotWatched = new Analysis('stats-unwatched', SIZE_HISTORY_BUFFER, 1);
		_nTimeLastUpdate = NaN;
		NodeById('stats-countads').textContent = _cCountAds;
		NodeById('stats-rateads').textContent = getRateAds();
		NodeById('stats-raw').textContent = _cRawSegments;
		UpdateValue('stats-rejected', _cRejectedSegments, _cRejectedSegments !== 0);
		UpdateValue('stats-errorsdownload', _cErrorsDownload, _cErrorsDownload !== 0);
		UpdateValue('stats-skippedsegments', _cSkippedSegments, _cSkippedSegments !== 0);
		NodeById('stats-notloadedsegments').textContent = _cNotLoadedSegments;
		UpdateValue('stats-lossesvideo', _cLossesVideo, _cLossesVideo !== 0);
		UpdateValue('stats-lossessound', _cLossesSound, _cLossesSound !== 0);
		UpdateValue('stats-exhausted', _cUnderrunsBuffer, _cUnderrunsBuffer >= HIGHLIGHT_UNDERRUN_BUFFER);
		UpdateValue('stats-overflowed', _cOverflowsBuffer, _cOverflowsBuffer !== 0).nextElementSibling.nextElementSibling.textContent = _nSkippedInBuffer.toFixed(1);
		_nTimer = setInterval(AddHandlerExceptions(UpdateStats), 1e3 / RATE_UPDATE_STATS);
		UpdateStats();
		m_Event.AddHandler('dragger-drag-stats', HandleDragWindow);
		ShowElement('stats', true);
		m_Settings.Change('bShowStats', true);
	}
	function CloseWindow() {
		if (!WindowOpen()) {
			return;
		}
		ShowElement('stats', false);
		_oIntervalUpdate.Free();
		_oIntervalUpdate = null;
		_oSegmentsAdded.Free();
		_oSegmentsAdded = null;
		_oSecondsAdded.Free();
		_oSecondsAdded = null;
		_oThroughputSegment.Free();
		_oThroughputSegment = null;
		_oThroughputChannel.Free();
		_oThroughputChannel = null;
		_oWaitingResponse.Free();
		_oWaitingResponse = null;
		_oNotWatched.Free();
		_oNotWatched = null;
		for (let node of document.querySelectorAll('[data-wipe]')) {
			node.textContent = '';
		}
		clearInterval(_nTimer);
		_nTimer = 0;
		m_Settings.Change('bShowStats', false);
	}
	function HandleDragWindow(oParams) {
		switch (oParams.nStep) {
		  case 1:
			const oStyle = getComputedStyle(oParams.elDragging);
			oParams._nInitialX = Number.parseInt(oStyle.left, 10);
			oParams._nInitialY = Number.parseInt(oStyle.top, 10);
			break;

		  case 2:
			oParams.elDragging.style.setProperty('--x', `${oParams._nInitialX + oParams.nChangeX}px`);
			oParams.elDragging.style.setProperty('--y', `${oParams._nInitialY + oParams.nChangeY}px`);
			break;

		  case 3:
			break;

		  default:
			Check(false);
		}
	}
	function Start() {
		if (m_Settings.Get('bShowStats')) {
			OpenWindow();
		}
	}
	function ClearHistory() {
		if (_oIntervalUpdate !== null) {
			_oIntervalUpdate.Clear();
			_oSegmentsAdded.Clear();
			_oSecondsAdded.Clear();
			_oThroughputSegment.Clear();
			_oThroughputChannel.Clear();
			_oWaitingResponse.Clear();
			_oNotWatched.Clear();
			_nTimeLastUpdate = NaN;
		}
		UpdateValue('stats-errorsdownload', _cErrorsDownload = 0, false);
		UpdateValue('stats-skippedsegments', _cSkippedSegments = 0, false);
		NodeById('stats-notloadedsegments').textContent = _cNotLoadedSegments = 0;
		UpdateValue('stats-exhausted', _cUnderrunsBuffer = 0, false);
		UpdateValue('stats-overflowed', _cOverflowsBuffer = 0, false).nextElementSibling.nextElementSibling.textContent = (_nSkippedInBuffer = 0).toFixed(1);
	}
	function GetTargetDuration() {
		return _nTargetDuration;
	}
	function GetDurationFrameInSeconds() {
		return {
			nMin: Math.max(17, _nMinFrameDuration) / 1e3,
			nMax: Math.min(1e3 / 25, _nMaxFrameDuration) / 1e3
		};
	}
	function GetDataForReport() {
		return {
			ParamsVideo: NodeById('stats-resolutionvideo').textContent + ' ' + NodeById('stats-compressionvideo').textContent,
			ParamsSound: NodeById('stats-compressionsound').textContent,
			RejectedSegments: _cRejectedSegments,
			SkippedSegments: _cSkippedSegments,
			ErrorsDownload: _cErrorsDownload,
			NotLoadedSegments: _cNotLoadedSegments,
			LossesVideo: _cLossesVideo,
			LossesSound: _cLossesSound,
			UnderrunsBuffer: _cUnderrunsBuffer,
			UnderrunsBufferEarly: _cUnderrunsBufferEarly,
			OverflowsBuffer: _cOverflowsBuffer,
			SkippedInBuffer: _nSkippedInBuffer,
			Ads: `${_cCountAds} ${getRateAds()}`
		};
	}
	function ParsedListSegments(oList) {
		_nTargetDuration = oList.nTargetDuration;
		if (WindowOpen()) {
			if (oList.aoSegments.length !== 0) {
				NodeById('stats-server').textContent = new URL(oList.aoSegments[oList.aoSegments.length - 1].sUrl).host;
			}
			const nDurationList = oList.aoSegments.reduce((nSum, {nDuration}) => nSum + nDuration, 0);
			NodeById('stats-list').textContent = `${oList.aoSegments.length} × ${(nDurationList / oList.aoSegments.length).toFixed(1)} = ${nDurationList.toFixed(1)} − ${oList.cAdsSegments}`;
			NodeById('stats-targetduration').textContent = oList.nTargetDuration;
		}
	}
	function AddedSegmentsInQueue(cSegmentsAdded, cSecondsAdded) {
		if (WindowOpen()) {
			const nTime = performance.now();
			_oIntervalUpdate.AddNum((nTime - _nTimeLastUpdate) / 1e3);
			_nTimeLastUpdate = nTime;
			_oSegmentsAdded.AddNum(cSegmentsAdded, HighlightSegmentsAdded, HighlightSegmentsAdded);
			_oSecondsAdded.AddNum(cSecondsAdded);
		}
	}
	function ReceivedRawSegment() {
		++_cRawSegments;
		if (WindowOpen()) {
			document.getElementById('stats-raw').textContent = _cRawSegments;
		}
	}
	function RejectedSegment() {
		++_cRejectedSegments;
		if (WindowOpen()) {
			UpdateValue('stats-rejected', _cRejectedSegments, true);
		}
	}
	function DownloadedSomething(cbDownloaded) {
		if (Number.isFinite(cbDownloaded)) {
			_cbTotalDownloaded += cbDownloaded;
			if (WindowOpen()) {
				document.getElementById('stats-downloaded').textContent = (_cbTotalDownloaded / 1024 / 1024).toFixed();
			}
		}
	}
	function LoadedSegment(nSizeSegment, nDurationSegment, nDurationDownload, nWaitingResponse) {
		if (WindowOpen()) {
			const nAvgThroughputSegment = _oThroughputSegment.AddNum(nSizeSegment * 8 / 1e6 / nDurationSegment);
			nDurationDownload /= 1e3;
			_oThroughputChannel.AddNum(nSizeSegment * 8 / 1e6 / nDurationDownload, nDurationDownload > nDurationSegment, nNum => nNum < nAvgThroughputSegment);
			_oWaitingResponse.AddNum(nWaitingResponse / 1e3, HighlightWaitingResponse, HighlightWaitingResponse);
		}
	}
	function SegmentsNotLoaded(cNotLoadedSegments) {
		Check(cNotLoadedSegments > 0);
		_cErrorsDownload++;
		_cNotLoadedSegments += cNotLoadedSegments;
		if (WindowOpen()) {
			UpdateValue('stats-errorsdownload', _cErrorsDownload, true);
			NodeById('stats-notloadedsegments').textContent = _cNotLoadedSegments;
		}
	}
	function skippedSegments(cSkippedSegments) {
		Check(cSkippedSegments > 0);
		_cSkippedSegments++;
		_cNotLoadedSegments += cSkippedSegments;
		if (WindowOpen()) {
			UpdateValue('stats-skippedsegments', _cSkippedSegments, true);
			NodeById('stats-notloadedsegments').textContent = _cNotLoadedSegments;
		}
	}
	function ReceivedConvertedSegment(oSegment) {
		const bWindowOpen = WindowOpen();
		const oData = oSegment.vData;
		if (oData.hasOwnProperty('abMediaSegment')) {
			if (oSegment.bDiscontinuity) {
				if (oData.bHasVideo) {
					let sCompressionVideo = oData.sCompressionVideo ? oData.sCompressionVideo : 'H.264' + ` ${GetTitleProfileH264(oData.nProfileIndication, oData.nConstraintSetFlag)}` + ` L${(oData.nLevelIndication / 10).toFixed(1)}` + ` RF${oData.nMaxNumberReferenceFrames}`;
					if (oData.nRange !== -1) {
						sCompressionVideo += oData.nRange === 0 ? ' 16-235' : ' 0-255';
					}
					if (oData.bInterlaced) {
						sCompressionVideo += ' interlaced';
					}
					if (oData.nFrameRate !== 0) {
						sCompressionVideo += ` ${oData.nFrameRate < 0 ? '≈' : ''}${Math.abs(oData.nFrameRate).toFixed(2)} ${Text('J0140')}`;
					}
					NodeById('stats-compressionvideo').textContent = sCompressionVideo;
					NodeById('stats-resolutionvideo').textContent = `${oData.nWidthPicture}x${oData.nHeightPicture}`;
				} else {
					NodeById('stats-compressionvideo').textContent = '—';
					NodeById('stats-resolutionvideo').textContent = '—';
				}
				NodeById('stats-framerate').textContent = '';
				if (oData.bHasSound) {
					NodeById('stats-compressionsound').textContent = [ 'AAC-Main', 'AAC-LC', 'AAC-SSR', 'AAC-LTP' ][oData.nAudioObjectType - 1] + ` ${oData.nSampleRate} ${Text('J0141')}` + ` ${oData.nCountChannels} ${Text('J0142')}`;
				} else {
					NodeById('stats-compressionsound').textContent = '—';
				}
				NodeById('stats-bitratesound').textContent = '';
			}
			if (Number.isFinite(oData.nAvgDurationVideoSample)) {
				_nMinFrameDuration = oData.nMinDurationVideoSample;
				_nMaxFrameDuration = oData.nMaxDurationVideoSample;
				Check(_nMinFrameDuration <= _nMaxFrameDuration);
				const nRelativeDeviation = oData.nAvgDurationVideoSample / oData.nMaxDurationVideoSample;
				const nAbsoluteDeviation = oData.nMaxDurationVideoSample - oData.nAvgDurationVideoSample;
				if (nRelativeDeviation <= HIGHLIGHT_LOSS_VIDEO_REL && nAbsoluteDeviation >= HIGHLIGHT_LOSS_VIDEO_ABS) {
					m_Log.Warn(`[Stats] Frame duration deviation exceeded in segment ${oSegment.nNumber}` + ` AvgFrameDuration=${m_Log.F0(oData.nAvgDurationVideoSample)}ms` + ` AbsoluteDeviation=${m_Log.F0(nAbsoluteDeviation)}ms` + ` RelativeDeviation=${m_Log.F2(nRelativeDeviation)}`);
					oData.bLossVideo = true;
				}
				if (bWindowOpen) {
					let sDeviation = `@${(1e3 / oData.nAvgDurationVideoSample).toFixed(1)}`;
					if (oData.nMaxDurationVideoSample - oData.nMinDurationVideoSample > 2) {
						sDeviation += ` −${(100 - oData.nAvgDurationVideoSample / oData.nMaxDurationVideoSample * 100).toFixed()}%` + ` +${(oData.nAvgDurationVideoSample / oData.nMinDurationVideoSample * 100 - 100).toFixed()}%`;
					}
					UpdateValue('stats-framerate', sDeviation, nRelativeDeviation <= HIGHLIGHT_RATE_FRAMES);
				}
			}
			if (Number.isFinite(oData.nBitrateSound) && bWindowOpen) {
				NodeById('stats-bitratesound').textContent = `${oData.nBitrateSound.toFixed()} ${Text('J0143')}`;
			}
		}
		if (IsNum(oData.nConvertedIn) && bWindowOpen) {
			NodeById('stats-convertedin').textContent = oData.nConvertedIn.toFixed();
		}
		if (oData.bRejected) {
			RejectedSegment();
		}
		if (oData.bLossVideo) {
			++_cLossesVideo;
			if (bWindowOpen) {
				UpdateValue('stats-lossesvideo', _cLossesVideo, true);
			}
		}
		if (oData.bLossSound) {
			++_cLossesSound;
			if (bWindowOpen) {
				UpdateValue('stats-lossessound', _cLossesSound, true);
			}
		}
	}
	function updateFullnessBuffer(nNotWatched) {
		if (WindowOpen()) {
			_oNotWatched.AddNum(nNotWatched, HighlightNotWatched, HighlightNotWatched);
		}
	}
	function ExhaustedBufferPlayer(bEarly) {
		++_cUnderrunsBuffer;
		if (bEarly) {
			++_cUnderrunsBufferEarly;
		}
		if (WindowOpen()) {
			UpdateValue('stats-exhausted', _cUnderrunsBuffer, _cUnderrunsBuffer >= HIGHLIGHT_UNDERRUN_BUFFER);
		}
	}
	function getRateAds() {
		let sResult = '';
		for (let ix = 0; ix < _anStartAds.length; ++ix) {
			if (ix !== 0) {
				sResult += ` <${((_anStartAds[ix] - _anEndAds[ix - 1]) / 1e3).toFixed()}> `;
			}
			if (ix < _anEndAds.length) {
				sResult += ((_anEndAds[ix] - _anStartAds[ix]) / 1e3).toFixed();
			} else {
				sResult += '?';
			}
		}
		return sResult;
	}
	m_Event.AddHandler('list-startads', () => {
		Check(_anStartAds.length === _anEndAds.length);
		_cCountAds++;
		_anStartAds.push(performance.now());
		if (WindowOpen()) {
			NodeById('stats-countads').textContent = _cCountAds;
			NodeById('stats-rateads').textContent = getRateAds();
		}
	});
	m_Event.AddHandler('list-endads', () => {
		if (_anStartAds.length !== _anEndAds.length) {
			if (_anEndAds.length === SIZE_HISTORY_ADS) {
				_anStartAds.shift();
				_anEndAds.shift();
			}
			_anEndAds.push(performance.now());
			if (WindowOpen()) {
				NodeById('stats-rateads').textContent = getRateAds();
			}
		}
	});
	m_Event.AddHandler('playerbox-overflowedbuffer', nSkipped => {
		++_cOverflowsBuffer;
		_nSkippedInBuffer += nSkipped;
		if (WindowOpen()) {
			UpdateValue('stats-overflowed', _cOverflowsBuffer, true).nextElementSibling.nextElementSibling.textContent = _nSkippedInBuffer.toFixed(1);
		}
	});
	m_Event.AddHandler('control-changedstate', nState => {
		if (nState === STATE_START) {
			ClearHistory();
		}
	});
	m_Event.AddHandler('list-selectedvariantbroadcast', ([aoVariants]) => {
		if (aoVariants) {
			ClearHistory();
		}
	});
	return {
		Start,
		WindowOpen,
		OpenWindow,
		CloseWindow,
		UpdateValue,
		ClearHistory,
		GetTargetDuration,
		GetDurationFrameInSeconds,
		GetDataForReport,
		ParsedListSegments,
		AddedSegmentsInQueue,
		ReceivedRawSegment,
		RejectedSegment,
		DownloadedSomething,
		LoadedSegment,
		SegmentsNotLoaded,
		skippedSegments,
		ReceivedConvertedSegment,
		updateFullnessBuffer,
		ExhaustedBufferPlayer
	};
})();

const m_Window = (() => {
	function getOpen() {
		return document.body.getAttribute('data-wnd-opened') || '';
	}
	function openWindow(sIdWindow) {
		const elemWindow = NodeById(sIdWindow);
		Check(elemWindow.classList.contains('wnd'));
		elemWindow.classList.add('windowopen', 'animationwindow');
		document.body.setAttribute('data-wnd-opened', sIdWindow);
		m_Event.PostEvent(`wnd-opened-${sIdWindow}`);
	}
	function closeWindow(sIdWindow, bWithAnimation = true) {
		const elemWindow = NodeById(sIdWindow);
		Check(elemWindow.classList.contains('wnd'));
		elemWindow.classList.remove('windowopen');
		elemWindow.classList.toggle('animationwindow', bWithAnimation);
		document.body.removeAttribute('data-wnd-opened');
		m_Event.PostEvent(`wnd-closed-${sIdWindow}`);
	}
	function doOpen(sIdWindow) {
		Check(IsNonEmptyString(sIdWindow));
		const sIdOpenWindow = getOpen();
		if (sIdWindow === sIdOpenWindow) {
			return false;
		}
		if (sIdOpenWindow) {
			closeWindow(sIdOpenWindow);
		}
		openWindow(sIdWindow);
		return true;
	}
	function doClose(bWithAnimation = true) {
		const sIdOpenWindow = getOpen();
		if (sIdOpenWindow) {
			closeWindow(sIdOpenWindow, bWithAnimation);
		}
	}
	function flip(sIdWindow) {
		doOpen(sIdWindow) || closeWindow(sIdWindow);
	}
	function configureIndicatorScroll(vScroll) {
		const elemScroll = NodeById(vScroll);
		elemScroll.scrollTop = 0;
		updateIndicatorScroll(elemScroll);
	}
	function updateIndicatorScroll(elemScroll) {
		const bShow = !thisElementFullyScrolled(elemScroll);
		ShowElement(NodeById(`indicatorscroll-${elemScroll.id}`), bShow);
		elemScroll[bShow ? 'addEventListener' : 'removeEventListener']('scroll', handleScroll);
	}
	const handleScroll = AddHandlerExceptions(oEvent => {
		updateIndicatorScroll(oEvent.target);
	});
	m_Event.AddHandler('control-leftclick', ({target: elemClick}) => {
		const sIdWindow = elemClick.getAttribute('data-wnd-flip');
		if (sIdWindow) {
			flip(sIdWindow);
			return;
		}
		const sIdOpenWindow = getOpen();
		if (sIdOpenWindow && !NodeById(sIdOpenWindow).contains(elemClick) && NodeById('playerbox').contains(elemClick)) {
			closeWindow(sIdOpenWindow);
		}
	});
	return {
		doOpen,
		doClose,
		flip,
		configureIndicatorScroll
	};
})();

const m_Menu = (() => {
	function setAvailabilityItem(vItem, bAvailable) {
		NodeById(vItem).tabIndex = bAvailable ? 0 : -1;
	}
	NodeById('eye').addEventListener('contextmenu', oEvent => {
		oEvent.preventDefault();
		m_Window.flip('mainmenu');
	});
	m_Event.AddHandler('control-leftclick', oEvent => {
		if (oEvent.target.classList.contains('menubox-menuitem')) {
			m_Window.doClose(false);
		}
	});
	return {
		setAvailabilityItem
	};
})();

const m_LinkMenu = (() => {
	// Fork: Firefox builds its video context menu (no link items, no "Search for") for links that sit
	// above the video, e.g. the channel title and the game in the top panel. So we show our own items.
	const IDS = [ 'tw5-link-search', 'tw5-link-open', 'tw5-link-copy' ];
	let _oLast = null;
	let _oShown = null;
	function escapeTitle(sText) {
		return sText.replace(/&/g, '&&');
	}
	function setVisible(bVisible) {
		return Promise.all(IDS.map(sId => browser.menus.update(sId, {
			visible: bVisible
		})));
	}
	document.addEventListener('contextmenu', oEvent => {
		const elLink = oEvent.target.closest && oEvent.target.closest('.panel a[href]');
		const sText = elLink ? elLink.textContent.trim() : '';
		_oLast = sText ? {
			sText,
			sUrl: elLink.href,
			nTime: performance.now()
		} : null;
	}, true);
	browser.menus.onShown.addListener(AddHandlerExceptions(() => {
		// Every open player page gets this event; only the one that saw the right-click reacts.
		if (!_oLast || performance.now() - _oLast.nTime > 2e3) {
			_oShown = null;
			return;
		}
		_oShown = _oLast;
		_oLast = null;
		const sShort = _oShown.sText.length > 40 ? _oShown.sText.slice(0, 39) + '…' : _oShown.sText;
		Promise.all([
			browser.menus.update('tw5-link-search', {
				visible: true,
				title: escapeTitle(`${Text('F0748')} “${sShort}”`)
			}),
			browser.menus.update('tw5-link-open', {
				visible: true,
				title: Text('F0749')
			}),
			browser.menus.update('tw5-link-copy', {
				visible: true,
				title: escapeTitle(`${Text('F0750')} “${sShort}”`)
			})
		]).then(() => browser.menus.refresh()).catch(() => {});
	}));
	browser.menus.onHidden.addListener(AddHandlerExceptions(() => {
		if (_oShown) {
			setVisible(false).catch(() => {});
		}
	}));
	browser.menus.onClicked.addListener(AddHandlerExceptions(oInfo => {
		if (!_oShown || !IDS.includes(oInfo.menuItemId)) {
			return;
		}
		const {sText, sUrl} = _oShown;
		switch (oInfo.menuItemId) {
		  case 'tw5-link-search':
			// Open the tab first and search in it, so the player tab is never navigated away.
			browser.tabs.create({
				active: true,
				openerTabId: Number.isNaN(getCurrentTab.nIdTab) ? void 0 : getCurrentTab.nIdTab
			}).then(oTab => browser.search.search({
				query: sText,
				tabId: oTab.id
			})).catch(vReason => m_Log.Warn(`[LinkMenu] Search failed: ${vReason}`));
			break;

		  case 'tw5-link-open':
			browser.tabs.create({
				url: sUrl,
				active: false,
				openerTabId: Number.isNaN(getCurrentTab.nIdTab) ? void 0 : getCurrentTab.nIdTab
			}).catch(vReason => m_Log.Warn(`[LinkMenu] Opening the link failed: ${vReason}`));
			break;

		  case 'tw5-link-copy':
			navigator.clipboard.writeText(sText).catch(vReason => m_Log.Warn(`[LinkMenu] Copying failed: ${vReason}`));
			break;
		}
	}));
	return {};
})();

const m_FullscreenMode = (() => {
	let _sRequestFullscreen = 'requestFullscreen';
	let _sExitFullscreen = 'exitFullscreen';
	let _sFullscreenElement = 'fullscreenElement';
	let _sFullscreenchange = 'fullscreenchange';
	if (!document.exitFullscreen) {
		_sRequestFullscreen = 'mozRequestFullScreen';
		_sExitFullscreen = 'mozCancelFullScreen';
		_sFullscreenElement = 'mozFullScreenElement';
		_sFullscreenchange = 'mozfullscreenchange';
	}
	const HandleChangeMode = AddHandlerExceptions(() => {
		m_Event.PostEvent('fullscreenmode-changed', Update());
	});
	const HandleDoubleClick = AddHandlerExceptions(oEvent => {
		if (oEvent.button === LEFT_BUTTON) {
			oEvent.preventDefault();
			Toggle();
		}
	});
	function GetElement() {
		return NodeById('playerandchat');
	}
	function Enabled() {
		return !!document[_sFullscreenElement];
	}
	function Update() {
		const bEnabled = Enabled();
		m_Log.Notice(`[Fullscreen] Mode enabled: ${bEnabled}`);
		ChangeButton('togglefullscreen', bEnabled);
		return bEnabled;
	}
	function Enable() {
		if (Enabled()) {
			return false;
		}
		m_Log.Info('[Fullscreen] Enabling mode');
		m_AutoHide.Hide(false);
		m_PictureInPicture.turnoff();
		GetElement()[_sRequestFullscreen]();
		return true;
	}
	function TurnOff() {
		if (!Enabled()) {
			return false;
		}
		m_Log.Info('[Fullscreen] Disabling mode');
		m_AutoHide.Hide(false);
		document[_sExitFullscreen]();
		return true;
	}
	function Toggle() {
		Enable() || TurnOff();
	}
	document.addEventListener(_sFullscreenchange, HandleChangeMode);
	NodeById('eye').addEventListener('dblclick', HandleDoubleClick);
	Update();
	return {
		Enabled,
		TurnOff,
		Toggle,
		GetElement
	};
})();

const m_PictureInPicture = (() => {
	let _oMediaElement = null;
	const handleChangeMode = AddHandlerExceptions(() => {
		refresh();
	});
	function enabled() {
		return Boolean(document.pictureInPictureElement);
	}
	function refresh() {
		const bEnabled = enabled();
		m_Log.Notice(`[PictureInPicture] Mode enabled: ${bEnabled}`);
		ChangeButton('togglepictureinpicture', bEnabled);
	}
	function enable() {
		if (enabled()) {
			return false;
		}
		m_Log.Info('[PictureInPicture] Enabling mode');
		m_FullscreenMode.TurnOff();
		_oMediaElement.requestPictureInPicture();
		return true;
	}
	function turnoff() {
		if (!enabled()) {
			return false;
		}
		m_Log.Info('[PictureInPicture] Disabling mode');
		document.exitPictureInPicture();
		return true;
	}
	function flip() {
		_oMediaElement && !document.body.classList.contains('novideo') && (enable() || turnoff());
	}
	function launch(oMediaElement) {
		if (!document.pictureInPictureEnabled || oMediaElement.disablePictureInPicture) {
			m_Log.Warn(`[PictureInPicture] pictureInPictureEnabled=${document.pictureInPictureEnabled} disablePictureInPicture=${oMediaElement.disablePictureInPicture}`);
			return;
		}
		_oMediaElement = oMediaElement;
		oMediaElement.addEventListener('enterpictureinpicture', handleChangeMode);
		oMediaElement.addEventListener('leavepictureinpicture', handleChangeMode);
		refresh();
		ShowElement('togglepictureinpicture', true);
	}
	return {
		launch,
		turnoff,
		flip
	};
})();

const m_Dragger = (() => {
	const MIN_INTERVAL_DRAG = 45;
	let _nIdPointer = NaN;
	let _oParams = null;
	let _nTimeLastDrag;
	let _nInitialX, _nInitialY;
	let _nLastX, _nLastY;
	function Params(elPressed, elDragging) {
		this.elPressed = elPressed;
		this.elDragging = elDragging;
		this.nStep = 1;
		this.bCancel = false;
		this.bChangedX = false;
		this.bChangedY = false;
		this.nChangeX = 0;
		this.nChangeY = 0;
	}
	const HandlePointerDown = createHandlerEventsElement(oEvent => {
		if (!Number.isNaN(_nIdPointer) || oEvent.button !== LEFT_BUTTON) {
			return;
		}
		const elPressed = oEvent.target.closest('[data-dragger]');
		if (elPressed === null) {
			return;
		}
		const idDragging = elPressed.getAttribute('data-dragger');
		_nIdPointer = oEvent.pointerId;
		_oParams = new Params(elPressed, NodeById(idDragging));
		_nTimeLastDrag = 0;
		_nInitialX = _nLastX = oEvent.clientX;
		_nInitialY = _nLastY = oEvent.clientY;
		m_Log.Notice(`[Dragger] Starting to drag ${idDragging} X=${_nInitialX} Y=${_nInitialY} id=${_nIdPointer} type=${oEvent.pointerType} primary=${oEvent.isPrimary}`);
		document.addEventListener('pointermove', HandlePointerMove, PASSIVE_HANDLER);
		document.addEventListener('pointerup', HandlePointerUpAndPointerCancel, PASSIVE_HANDLER);
		document.addEventListener('pointercancel', HandlePointerUpAndPointerCancel);
		m_Event.AddHandler('magician-changedstate', HandleLeaveTab);
		const intercept = GetElementInterceptor();
		intercept.setAttribute('data-dragger-evententryfor', idDragging);
		intercept.style.setProperty('cursor', getComputedStyle(elPressed).cursor, 'important');
		intercept.classList.add('dragger-intercept');
		_oParams.elDragging.classList.add('dragger');
		m_Event.PostEvent(`dragger-drag-${idDragging}`, _oParams);
	});
	const HandlePointerMove = AddHandlerExceptions(oEvent => {
		if (_nIdPointer === oEvent.pointerId) {
			if ((oEvent.buttons & PRESSED_LEFT_BUTTON) == 0) {
				FinishDrag('button released');
			} else {
				const nTime = performance.now();
				if (nTime - _nTimeLastDrag >= MIN_INTERVAL_DRAG) {
					_nTimeLastDrag = nTime;
					_oParams.bChangedX = _nLastX !== oEvent.clientX;
					_oParams.bChangedY = _nLastY !== oEvent.clientY;
					if (_oParams.bChangedX || _oParams.bChangedY) {
						_nLastX = oEvent.clientX;
						_nLastY = oEvent.clientY;
						_oParams.nStep = 2;
						_oParams.nChangeX = _nLastX - _nInitialX;
						_oParams.nChangeY = _nLastY - _nInitialY;
						m_Event.PostEvent(`dragger-drag-${_oParams.elDragging.id}`, _oParams);
					}
				}
			}
		}
	});
	const HandlePointerUpAndPointerCancel = AddHandlerExceptions(oEvent => {
		if (_nIdPointer === oEvent.pointerId) {
			FinishDrag(oEvent.type);
		}
	});
	function HandleLeaveTab({bActive}) {
		if (!bActive) {
			FinishDrag('tab is inactive');
		}
	}
	function CancelDrag(sIdNode) {
		Check(sIdNode === void 0 || IsNonEmptyString(sIdNode));
		if (!Number.isNaN(_nIdPointer) && (sIdNode === void 0 || sIdNode === _oParams.elDragging.id)) {
			_oParams.bCancel = true;
			FinishDrag('operation cancelled');
		}
	}
	function FinishDrag(sReason) {
		if (_oParams.nStep !== 3) {
			m_Log.Notice(`[Dragger] Finishing drag: ${sReason} X=${_nLastX} Y=${_nLastY}`);
			_oParams.nStep = 3;
			m_Event.PostEvent(`dragger-drag-${_oParams.elDragging.id}`, _oParams);
			const intercept = GetElementInterceptor();
			intercept.style.removeProperty('cursor');
			intercept.classList.remove('dragger-intercept');
			_oParams.elDragging.classList.remove('dragger');
			document.removeEventListener('pointermove', HandlePointerMove, PASSIVE_HANDLER);
			document.removeEventListener('pointerup', HandlePointerUpAndPointerCancel, PASSIVE_HANDLER);
			document.removeEventListener('pointercancel', HandlePointerUpAndPointerCancel);
			m_Event.RemoveHandler('magician-changedstate', HandleLeaveTab);
			_nIdPointer = NaN;
			_oParams = null;
		}
	}
	function GetElementInterceptor() {
		return m_FullscreenMode.GetElement();
	}
	document.addEventListener('pointerdown', HandlePointerDown, PASSIVE_HANDLER);
	return {
		CancelDrag,
		GetElementInterceptor
	};
})();

const m_AutoHide = (() => {
	const MIN_INTERVAL_MOVE = 150;
	const THRESHOLD_MOVE = 3;
	const _elAutoHide = document.getElementById('playerbox');
	let _nTimer = 0;
	let _nHideAfter = 0;
	let _nNotDisplayTo = 0;
	let _nScreenX = 0, _nScreenY = 0;
	let _nClientX = 0, _nClientY = 0;
	let _nIdTimerChoiceSpeed = 0;
	function Show() {
		if (_nTimer === 0) {
			document.body.classList.remove('autohide');
			document.body.classList.add('animationpanel');
			_nTimer = setTimeout(handleTimer, m_Settings.Get('nIntervalAutoHide') * 1e3);
			_nHideAfter = _nNotDisplayTo = 0;
		} else {
			_nHideAfter = performance.now() + m_Settings.Get('nIntervalAutoHide') * 1e3;
		}
	}
	function Hide(bWithAnimation = true) {
		if (_nTimer !== 0) {
			clearTimeout(_nTimer);
			_nTimer = 0;
			document.body.classList.add('autohide');
		}
		document.body.classList.toggle('animationpanel', bWithAnimation);
		if (!bWithAnimation) {
			document.body.clientTop;
			document.body.classList.add('animationpanel');
			_nNotDisplayTo = performance.now() + 500;
		}
	}
	const handleTimer = AddHandlerExceptions(() => {
		Check(_nTimer !== 0);
		const nHideVia = _nHideAfter - performance.now();
		if (document.querySelector('.panel:hover')) {
			// Fork: keep the panels while the pointer rests on them, otherwise they become click-through
			// and e.g. a right-click on the category link lands on the video instead of the link.
			_nTimer = setTimeout(handleTimer, 500);
			_nHideAfter = 0;
		} else if (nHideVia > 50) {
			_nTimer = setTimeout(handleTimer, nHideVia);
			_nHideAfter = 0;
		} else {
			Hide();
		}
	});
	const handleMovePointer = AddHandlerExceptions(({screenX, screenY, clientX, clientY}) => {
		_elAutoHide.removeEventListener('pointermove', handleMovePointer, PASSIVE_HANDLER);
		setTimeout(interceptMovePointer, MIN_INTERVAL_MOVE);
		if ((_nScreenX !== screenX || _nScreenY !== screenY) && (_nClientX !== clientX || _nClientY !== clientY) && (Math.abs(_nClientX - clientX) >= THRESHOLD_MOVE || Math.abs(_nClientY - clientY) >= THRESHOLD_MOVE) && performance.now() >= _nNotDisplayTo) {
			Show();
		}
		_nScreenX = screenX;
		_nScreenY = screenY;
		_nClientX = clientX;
		_nClientY = clientY;
	});
	const interceptMovePointer = AddHandlerExceptions(() => {
		_elAutoHide.addEventListener('pointermove', handleMovePointer, PASSIVE_HANDLER);
	});
	const handleClick = AddHandlerExceptions(() => {
		Show();
	});
	const handleLeavePointer = AddHandlerExceptions(() => {
		Hide();
	});
	const handleChoiceSpeed = AddHandlerExceptions(oEvent => {
		if (oEvent.button === LEFT_BUTTON) {
			if (_nIdTimerChoiceSpeed !== 0) {
				clearTimeout(_nIdTimerChoiceSpeed);
			}
			_nIdTimerChoiceSpeed = setTimeout(() => document.body.classList.remove('choicespeed'), 5e3);
			document.body.classList.add('choicespeed');
		}
	});
	function Start() {
		interceptMovePointer();
		_elAutoHide.addEventListener('click', handleClick);
		_elAutoHide.addEventListener('contextmenu', handleClick);
		_elAutoHide.addEventListener('mouseleave', handleLeavePointer);
		NodeById('speed').addEventListener('pointerdown', handleChoiceSpeed);
	}
	return {
		Start,
		Show,
		Hide
	};
})();

const m_MediaQuery = (() => {
	let _nTimer = -2;
	const refresh = AddHandlerExceptions(() => {
		Check(_nTimer !== 0);
		_nTimer = 0;
		const elemPlayer = NodeById('playerbox');
		const nHeightPlayer = elemPlayer.clientHeight * 100 / m_Settings.Get('nSizeInterface');
		Check(nHeightPlayer > 0);
		elemPlayer.classList.toggle('shrinkmainmenu', nHeightPlayer <= 460);
		elemPlayer.classList.toggle('shrinksettings', nHeightPlayer <= 412);
		const SIZE_FONT_MIN = 100;
		const SIZE_FONT_MAX = 124;
		const SIZE_FONT_STEP = 8;
		const oStylePanel = NodeById('toppanel').style;
		const elemPlaceholder = NodeById('placeholder');
		for (let nSizeFont = SIZE_FONT_MAX; ;nSizeFont -= SIZE_FONT_STEP) {
			oStylePanel.fontSize = `${nSizeFont}%`;
			if (nSizeFont === SIZE_FONT_MIN || elemPlaceholder.clientWidth > 0) {
				break;
			}
		}
	});
	function updateFast() {
		if (_nTimer !== -1) {
			if (_nTimer > 0) {
				clearTimeout(_nTimer);
			}
			_nTimer = -1;
			requestAnimationFrame(refresh);
		}
	}
	function updateSlow() {
		if (_nTimer === -2 || _nTimer === 0) {
			_nTimer = setTimeout(refresh, 200);
			Check(_nTimer > 0);
		}
	}
	window.addEventListener('resize', AddHandlerExceptions(() => {
		if (_nTimer !== -2) {
			updateSlow();
		}
	}));
	return {
		updateFast,
		updateSlow
	};
})();

const m_Look = (() => {
	const SELECTOR_BUTTON_COLOR = 'input[type="color"]';
	let _oTransparency = null;
	const HandleEntryColor = AddHandlerExceptions(oEvent => {
		if (oEvent.target.matches(SELECTOR_BUTTON_COLOR)) {
			UpdateStyles();
		}
	});
	const HandleChangeColor = AddHandlerExceptions(oEvent => {
		if (oEvent.target.matches(SELECTOR_BUTTON_COLOR)) {
			m_Settings.Change(oEvent.target.id, oEvent.target.value);
		}
	});
	function HandleChangePresetsLook() {
		UpdateWindowSettings();
		UpdateStyles();
	}
	function UpdateWindowSettings() {
		for (let elButton of document.querySelectorAll(SELECTOR_BUTTON_COLOR)) {
			elButton.value = m_Settings.Get(elButton.id);
		}
		_oTransparency.Update();
	}
	function UpdateStyles() {
		const oStyle = document.documentElement.style;
		for (let elButton of document.querySelectorAll(SELECTOR_BUTTON_COLOR)) {
			oStyle.setProperty(`--${elButton.id}`, Number.parseInt(elButton.value.slice(1, 3), 16) + ',' + Number.parseInt(elButton.value.slice(3, 5), 16) + ',' + Number.parseInt(elButton.value.slice(5, 7), 16));
		}
		const nOpacity = Round(1 - m_Settings.Get('nTransparency') / 100, 2);
		oStyle.setProperty('--nOpacity', nOpacity);
		oStyle.setProperty('--nOpacityWindow', Limit(nOpacity, .85, 1));
	}
	function ApplySizeInterface() {
		document.documentElement.style.fontSize = `${16 * m_Settings.Get('nSizeInterface') / 100}px`;
		m_MediaQuery.updateSlow();
	}
	function Start() {
		m_i18n.TranslateDocument(document);
		_oTransparency = new EntryNum('nTransparency', 5, 0, 'transparency');
		_oTransparency.AfterChange = UpdateStyles;
		document.addEventListener('input', HandleEntryColor);
		document.addEventListener('change', HandleChangeColor);
		m_Event.AddHandler('prefs-changedpreset-look', HandleChangePresetsLook);
		HandleChangePresetsLook();
		new EntryNum('nSizeInterface', 1, 0, 'sizeinterface').AfterChange = ApplySizeInterface;
		ApplySizeInterface();
		ShowElement(document.body, true);
	}
	return {
		Start
	};
})();

const m_Notification = (() => {
	const DISPLAY_NOTIFICATION = 2e3;
	let _nTimer = 0;
	function Show(sIdIcon, bRear) {
		Check(document.getElementById(sIdIcon) && typeof bRear == 'boolean');
		const elNotification = NodeById('notice');
		elNotification.classList.toggle('rear', bRear);
		ShowElement(elNotification, true);
		elNotification.firstElementChild.setAttributeNS('http://www.w3.org/1999/xlink', 'href', `#${sIdIcon}`);
		if (_nTimer !== 0) {
			clearTimeout(_nTimer);
		}
		_nTimer = setTimeout(HideNotification, DISPLAY_NOTIFICATION);
	}
	function ShowHappiness() {
		Show('svg-success', false);
	}
	function ShowRear() {
		Show('svg-fail', true);
	}
	const HideNotification = AddHandlerExceptions(() => {
		ShowElement('notice', false);
		_nTimer = 0;
	});
	return {
		Show,
		ShowHappiness,
		ShowRear
	};
})();

const m_Seekbar = (() => {
	let _nStart = 0;
	let _nEnd = 0;
	let _nWatched;
	function LimitTime(nTime) {
		return Limit(nTime, _nStart, _nEnd);
	}
	function Update() {
		Check(Number.isFinite(_nStart) && Number.isFinite(_nEnd) && Number.isFinite(_nWatched));
		NodeById('seekbar-seen').style.transform = `scaleX(${((_nWatched - _nStart) / (_nEnd - _nStart)).toFixed(4)})`;
	}
	const HandleClick = AddHandlerExceptions(oEvent => {
		if (m_Control.GetState() !== STATE_REPLAY) {
			return;
		}
		const oBorder = oEvent.currentTarget.getBoundingClientRect();
		const oStyle = getComputedStyle(oEvent.currentTarget);
		const nStartSeekbar = Math.round(oBorder.left + Number.parseFloat(oStyle.paddingLeft));
		const nEndSeekbar = Math.round(oBorder.right - Number.parseFloat(oStyle.paddingRight));
		const nPointer = oEvent.clientX + 1;
		const nSeekTo = LimitTime((nPointer - nStartSeekbar) / (nEndSeekbar - nStartSeekbar) * (_nEnd - _nStart) + _nStart);
		m_Log.Notice(`[Seekbar] Seeking to ${nSeekTo}`);
		m_Player.SeekReplayTo(nSeekTo);
	});
	function SetStartAndEnd(nStart, nEnd) {
		Check(nStart <= nEnd);
		_nStart = nStart;
		_nEnd = nEnd;
		document.getElementById('seekbar').addEventListener('click', HandleClick);
	}
	function SetWatched(nWatched) {
		_nWatched = LimitTime(nWatched);
		Update();
	}
	function GetStart() {
		return _nStart;
	}
	function GetEnd() {
		return _nEnd;
	}
	return {
		SetStartAndEnd,
		SetWatched,
		GetStart,
		GetEnd
	};
})();

const m_News = (() => {
	const SHOW_ONE_TIMES = '2000.1.1';
	const DISPLAY_ALWAYS = '2000.2.2';
	const FULL_HELP = '2000.3.3';
	const FOR_TABLET = '2000.4.4';
	const _aNews = [ [ '2026.6.21', 'J1010', 'F1079' ], [ '2026.6.21', 'F1500', 'F1573', 'F1515' ], [ '2026.6.21', 'J1513', 'F1080' ], [ '2025.5.28', 'J1010', 'F1078' ], [ '2024.7.3', 'J1010', 'F1076' ], [ '2024.6.14', 'J1010', 'F1077' ], [ '2024.6.5', 'J1010', 'F1074' ], [ '2024.5.31', 'F1072', 'F1073' ], [ '2021.12.17', 'J1066', 'F1070', 'F1514' ], [ '2021.12.17', 'J1010', 'F1069' ], [ '2021.3.7', 'J1010', 'F1584' ], [ '2020.10.30', 'J1066', 'F1067' ], [ '2020.10.5', 'J1010', 'F1065' ], [ '2019.10.9', 'J1010', 'F1064' ], [ '2019.3.17', 'J1010', 'F1063' ], [ '2018.10.28', 'J1010', 'F1062' ], [ '2018.8.17', 'J1010', 'F1060' ], [ '2018.7.30', 'J1010', 'F1059' ], [ '2018.6.27', 'J1010', 'F1058' ], [ '2018.6.12', 'J1010', 'F1057' ], [ '2018.5.18', 'J1010', 'F1049' ], [ '2018.4.6', 'J1010', 'F1047' ], [ '2018.3.5', 'J1041', 'F1042' ], [ '2018.2.17', 'J1010', 'F1044' ], [ '2018.1.7', 'J1010', 'F1043' ], [ '2017.11.8', 'J1039', 'F1040' ], [ '2017.11.6', 'J1010', 'F1037' ], [ '2017.10.22', 'J1010', 'F1023' ], [ '2017.10.14', 'J1010', 'F1020' ], [ '2017.9.11', 'J1010', 'F1018' ], [ '2017.8.8', 'J1035', 'F1017' ], [ '2017.6.23', 'J1010', 'F1014' ], [ '2017.5.29', 'J1010', 'F1013' ], [ '2017.3.31', 'J1031', 'F1012' ], [ '2017.2.26', 'J1030', 'F1011' ], [ FULL_HELP, 'F1500', 'F1503', 'F1502', 'F1509', 'F1573', 'F1515', 'F1584', 'F1574', 'F1504', 'F1507', 'F1516', 'F1511', 'F1514' ], [ FULL_HELP, 'J1513', 'F1570', 'F1581', 'F1517', 'F1506', 'F1510' ], [ FOR_TABLET, 'J1055', 'F1056' ] ];
	function setUrlForTranslation(anchor, translatableText) {
		Check(IsNonEmptyString(translatableText));
		anchor.href = `https://translate.google.com/?op=translate&sl=en&text=${encodeURIComponent(translatableText.trim())}`;
	}
	function addLinkForTranslation(addIn, translatableText) {
		if (Text('M0010') !== 'ru') {
			const anchor = addIn.appendChild(document.createElement('a'));
			anchor.className = 'newsitem-translateText js-untranslated';
			anchor.target = '_blank';
			anchor.rel = 'noopener noreferrer';
			anchor.title = Text('J0148');
			setUrlForTranslation(anchor, translatableText);
		}
	}
	function TranslateVersionInMilliseconds(sVersion) {
		const anParts = /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?$/.exec(sVersion);
		anParts[1] |= 0;
		anParts[2] |= 0;
		anParts[3] |= 0;
		anParts[4] |= 0;
		return Date.UTC(anParts[1], anParts[2] - 1, anParts[3], 0, 0, 0, anParts[4]);
	}
	function HasNewsWithVersionOlder(sVersion) {
		const nVersion = TranslateVersionInMilliseconds(sVersion);
		return _aNews.some(aNews => TranslateVersionInMilliseconds(aNews[0]) > nVersion);
	}
	function AddNews(nAddVersionOlder, sAddVersionHelp) {
		Check(typeof nAddVersionOlder == 'number' && nAddVersionOlder >= 0);
		Check(sAddVersionHelp === '' || sAddVersionHelp.startsWith('2000'));
		Check(Number.isFinite(nAddVersionOlder) || sAddVersionHelp !== '');
		const elemAddIn = NodeById('textnews');
		elemAddIn.textContent = '';
		for (let aNews of _aNews) {
			const sVersion = aNews[0];
			if (sVersion.startsWith('2000')) {
				if (sVersion === sAddVersionHelp || sVersion === DISPLAY_ALWAYS || sVersion === FOR_TABLET && isMobileDevice()) {
					AddNewsItem(elemAddIn, aNews, 0);
				}
			} else {
				const nVersion = TranslateVersionInMilliseconds(sVersion);
				if (nVersion > nAddVersionOlder) {
					AddNewsItem(elemAddIn, aNews, nVersion);
				}
			}
		}
		elemAddIn.addEventListener('mousedown', handleTranslationNews);
		m_Window.configureIndicatorScroll(elemAddIn);
	}
	function AddNewsItem(elemAddIn, aNews, nDateNews) {
		if (elemAddIn.firstElementChild) {
			elemAddIn.appendChild(document.createElement('hr'));
		}
		const elHeader = document.createElement('h4');
		if (nDateNews === 0) {
			elHeader.textContent = Text(aNews[1]);
		} else {
			elHeader.textContent = `${m_i18n.FormatDate(nDateNews)} · ${Text(aNews[1])}`;
		}
		addLinkForTranslation(elHeader, '...');
		elemAddIn.appendChild(elHeader);
		for (let ix = 2; ix < aNews.length; ++ix) {
			m_i18n.InsertAdjacentHtmlMessage(elemAddIn, 'beforeend', aNews[ix]);
		}
	}
	function OpenWindow(bConfirmRead) {
		if (bConfirmRead) {
			m_i18n.InsertAdjacentHtmlMessage('closenews', 'content', 'F0619').title = Text('A0620');
			ShowElement('defernews', true);
		} else {
			m_i18n.InsertAdjacentHtmlMessage('closenews', 'content', 'F0663').title = '';
			ShowElement('defernews', false);
		}
		m_Event.AddHandler('control-leftclick', HandleLeftClick);
		m_Window.doOpen('news');
	}
	function HandleLeftClick(oEvent) {
		if (oEvent.sCallsign === 'closenews' && ElementShown('defernews')) {
			ShowElement('opennews', false);
			m_Settings.Change('sPreviousVersion', VERSION_EXTENSION);
		}
	}
	const handleTranslationNews = createHandlerEventsElement(({target}) => {
		if (!target.classList.contains('js-untranslated')) {
			return;
		}
		target.classList.remove('js-untranslated');
		let translatableText = '';
		for (let block = target.parentElement; block && block.nodeName !== 'HR'; block = block.nextElementSibling) {
			if (block.nodeName === 'OL' || block.nodeName === 'UL') {
				for (const menuitem of block.children) {
					translatableText += ` • ${menuitem.innerText}\n`;
				}
				translatableText += '\n';
			} else {
				Check('innerText' in block);
				translatableText += `${block.innerText}\n\n`;
			}
		}
		setUrlForTranslation(target, translatableText);
	});
	function OpenHelp() {
		AddNews(Infinity, FULL_HELP);
		OpenWindow(false);
	}
	function OpenNews() {
		const {vCurrent: sPreviousVersion, vInitial: sInitialVersion} = m_Settings.GetParamsSettings('sPreviousVersion');
		if (sPreviousVersion === sInitialVersion) {
			AddNews(Infinity, SHOW_ONE_TIMES);
			OpenWindow(false);
			ShowElement('opennews', false);
			m_Settings.Change('sPreviousVersion', VERSION_EXTENSION);
		} else if (sPreviousVersion !== VERSION_EXTENSION) {
			AddNews(TranslateVersionInMilliseconds(sPreviousVersion), '');
			OpenWindow(true);
			NodeById('opennews').classList.remove('unread');
		} else {
			AddNews(0, '');
			OpenWindow(false);
		}
	}
	function notifyAboutNeedUpdateExtension(resultCheck) {
		const txt = m_i18n.InsertAdjacentHtmlMessage('extensionoutdated-txt', 'afterbegin', resultCheck === -1 ? 'F0680' : 'F0668');
		addLinkForTranslation(txt, txt.textContent);
		m_Window.doOpen('extensionoutdated');
		m_Event.AddHandler('wnd-closed-extensionoutdated', () => {
			m_Settings.Change('nCheckVersion', -Date.now());
		});
	}
	function checkSupportCurrentVersionExtension() {
		// Fork: no update check (the original author's version.json describes the original extension).
	}
	function Start() {
		const {vCurrent: sPreviousVersion} = m_Settings.GetParamsSettings('sPreviousVersion');
		if (sPreviousVersion !== VERSION_EXTENSION) {
			// Fork: no news / welcome / donation popup and no news button; just remember the version.
			m_Log.Notice(`[News] Extension version changed from ${sPreviousVersion} to ${VERSION_EXTENSION}`);
			m_Settings.Change('sPreviousVersion', VERSION_EXTENSION);
		}
		checkSupportCurrentVersionExtension();
	}
	return {
		Start,
		OpenNews,
		OpenHelp
	};
})();

const m_Control = (() => {
	const SEEKING_ARROWS_BY = 5;
	const SEEKING_BY_FRAMES_BY = 3;
	const TITLE_BROADCAST_UNKNOWN = '• • •';
	let _nState;
	let _oStartPlayback, _oSizeBuffer, _oStretchBuffer, _oDurationReplay;
	let _oIntervalAutoHide;
	function startChangeVolumeWheel() {
		document.removeEventListener('pointerdown', handlePressWheel);
		document.removeEventListener('wheel', handleRotationWheel);
		if (m_Settings.Get('bChangeVolumeWheel')) {
			document.addEventListener('pointerdown', handlePressWheel);
			if (m_Settings.Get('nStepChangeVolumeWheel') !== 0) {
				document.addEventListener('wheel', handleRotationWheel, {
					passive: false
				});
			}
		}
	}
	const handlePressWheel = createHandlerEventsElement(oEvent => {
		if (!(oEvent.button !== AVG_BUTTON || oEvent.shiftKey || oEvent.ctrlKey || oEvent.altKey || oEvent.metaKey || IsEventForLinks(oEvent))) {
			oEvent.preventDefault();
			SaveAndApplyVolume(!m_Settings.Get('bMute'));
		}
	});
	const handleRotationWheel = AddHandlerExceptions(oEvent => {
		if (!(oEvent.shiftKey || oEvent.ctrlKey || oEvent.altKey || oEvent.metaKey || ElementInThisPointCanScroll(oEvent.clientX, oEvent.clientY))) {
			oEvent.preventDefault();
			m_Log.Info(`[Control] Wheel movement deltaY=${oEvent.deltaY} deltaMode=${oEvent.deltaMode}`);
			if (oEvent.deltaY !== 0) {
				SaveAndApplyVolume(void 0, Limit(m_Settings.Get('nVolume2') - m_Settings.Get('nStepChangeVolumeWheel') * Math.sign(oEvent.deltaY), MIN_VOLUME, MAX_VOLUME));
			}
		}
	});
	function ApplyScalingImage() {
		NodeById('eye').classList.toggle('scale', m_Settings.Get('bScaleImage'));
	}
	function ApplyAnimationInterface() {
		document.body.classList.toggle('animationinterface', m_Settings.Get('bAnimationInterface'));
	}
	function StopViewBroadcast() {
		if (_nState === STATE_STOPPED || _nState === STATE_REPLAY) {
			return false;
		}
		m_Log.Notice('[Control] Stopping watching the broadcast');
		m_List.Stop();
		m_Converter.Stop();
		g_aoQueue.Clear();
		g_aoQueue.Add(new Segment(PROCESSING_CONVERTED, STATE_REPLAY));
		m_Player.AddNextSegment();
		return true;
	}
	function ToggleViewBroadcast() {
		if (!StopViewBroadcast()) {
			m_Log.Notice('[Control] Starting watching the broadcast');
			g_aoQueue.Clear();
			m_Player.Reload(STATE_START);
			m_List.Start();
		}
	}
	function ToggleWindowStats() {
		if (m_Stats.WindowOpen()) {
			m_Stats.CloseWindow();
		} else {
			m_Stats.OpenWindow();
		}
	}
	function ToggleCheckColor(oEvent) {
		if (document.body.classList.toggle('checkcolor')) {
			document.body.classList.toggle('checkcolorbackground', !oEvent.shiftKey);
			m_News.OpenHelp();
		} else {
			document.body.classList.remove('checkcolorbackground');
		}
	}
	function CopyTextInClipboard(sText) {
		Check(typeof sText == 'string');
		if (sText === '') {
			m_Notification.ShowRear();
			return;
		}
		navigator.clipboard.writeText(sText).then(() => {
			m_Log.Info('[Control] Copying to the clipboard finished');
			m_Notification.ShowHappiness();
		}, vReason => {
			m_Log.Warn(`[Control] Error copying to the clipboard: ${vReason}`);
			m_Notification.ShowRear();
		}).catch(m_Debug.CaughtException);
	}
	function CopyUrlBroadcastInClipboard() {
		if (CopyUrlBroadcastInClipboard.bInProgressExecution) {
			return;
		}
		CopyUrlBroadcastInClipboard.bInProgressExecution = true;
		m_Log.Notice('[Control] Getting the stream address to copy');
		m_Twitch.GetAbsoluteUrlListVariants(null, true, false).then(sResult => {
			m_Log.Info('[Control] Copying the stream address to the clipboard');
			return navigator.clipboard.writeText(sResult).then(() => {
				CopyUrlBroadcastInClipboard.bInProgressExecution = false;
				m_Log.Info('[Control] Copying to the clipboard finished');
				m_Control.StopViewBroadcast();
				m_Notification.ShowHappiness();
			}, vReason => {
				throw `Error copying to the clipboard: ${vReason}`;
			});
		}).catch(AddHandlerExceptions(vReason => {
			CopyUrlBroadcastInClipboard.bInProgressExecution = false;
			if (typeof vReason == 'string') {
				m_Log.Warn(`[Control] Error copying the stream address to the clipboard: ${vReason}`);
				m_Notification.ShowRear();
			} else {
				throw vReason;
			}
		}));
	}
	const HandleChangeVolume = AddHandlerExceptions(oEvent => {
		SaveAndApplyVolume(false, oEvent.target.valueAsNumber);
	});
	function SaveAndApplyVolume(bMute, nVolume) {
		Check(bMute !== void 0 || nVolume !== void 0);
		if (document.body.classList.contains('nosound')) {
			return;
		}
		if (bMute !== void 0) {
			m_Settings.Change('bMute', bMute);
		}
		if (nVolume !== void 0) {
			m_Settings.Change('nVolume2', Math.round(nVolume));
		}
		m_Player.ApplyVolume();
		UpdateVolume();
		m_AutoHide.Show();
	}
	function UpdateVolume() {
		const nVolume = m_Settings.Get('nVolume2');
		const elVolume = NodeById('volume');
		elVolume.value = nVolume;
		ChangeButton('togglemute', m_Settings.Get('bMute'));
	}
	function UpdateCountTracks(bHasVideo, bHasSound) {
		document.body.classList.toggle('novideo', !bHasVideo);
		document.body.classList.toggle('nosound', !bHasSound);
	}
	function ChangeSubscriptionViewerByChannel(nSubscription) {
		if (!document.getElementById('spectator-subscription').classList.contains('updating')) {
			m_Twitch.ChangeSubscriptionViewerByChannel(nSubscription);
		}
	}
	const HandleLeftClick = createHandlerEventsElement(oEvent => {
		if (oEvent.button !== LEFT_BUTTON) {
			return;
		}
		const elClick = oEvent.target;
		let elCallsign = elClick;
		let sCallsign = elCallsign.id || elCallsign.name;
		if (!sCallsign && elClick.parentNode) {
			elCallsign = elClick.parentNode;
			sCallsign = elCallsign.id || elCallsign.name;
		}
		oEvent.elCallsign = elCallsign;
		oEvent.sCallsign = sCallsign;
		m_Event.PostEvent('control-leftclick', oEvent);
		switch (sCallsign) {
		  case 'togglebroadcast':
			ToggleViewBroadcast();
			break;

		  case 'togglepause':
			if (_nState === STATE_REPLAY) {
				m_Player.TogglePause();
			}
			break;

		  case 'togglemute':
			SaveAndApplyVolume(!m_Settings.Get('bMute'));
			break;

		  case 'togglechat':
			m_Chat.ToggleStatePanel();
			break;

		  case 'createclip':
			m_Twitch.CreateClip();
			break;

		  case 'togglepictureinpicture':
			m_PictureInPicture.flip();
			break;

		  case 'togglefullscreen':
			m_FullscreenMode.Toggle();
			break;

		  case 'concurrentdownloads':
			Check(elClick.checked);
			m_Settings.Change('cConcurrentDownloads', Number.parseInt(elClick.value, 10));
			m_Stats.ClearHistory();
			break;

		  case 'animationinterface':
			m_Settings.Change('bAnimationInterface', elClick.checked);
			ApplyAnimationInterface();
			break;

		  case 'bttvemotes':
			m_Settings.Change('bBttvEmotes', elClick.checked);
			break;

		  case 'scaleimage':
			m_Settings.Change('bScaleImage', elClick.checked);
			ApplyScalingImage();
			break;

		  case 'autoplacementchat':
			m_Settings.Change('bAutoPlacementChat', elClick.checked);
			UpdateWindowSettings();
			m_Chat.ApplyPlacementPanel();
			break;

		  case 'horizontalplacementchat':
			Check(elClick.checked);
			m_Settings.Change('nHorizontalPlacementChat', Number.parseInt(elClick.value, 10));
			m_Chat.ApplyPlacementPanel();
			break;

		  case 'verticalplacementchat':
			Check(elClick.checked);
			m_Settings.Change('nVerticalPlacementChat', Number.parseInt(elClick.value, 10));
			m_Chat.ApplyPlacementPanel();
			break;

		  case 'placementchat':
			Check(elClick.checked);
			m_Settings.Change('nPlacementPanelChat', Number.parseInt(elClick.value, 10));
			m_Chat.ApplyPlacementPanel();
			break;

		  case 'stateclosedchat':
			Check(elClick.checked);
			m_Chat.SaveAndApplyStateClosedPanel(Number.parseInt(elClick.value, 10));
			break;

		  case 'togglestats':
		  case 'posn':
			ToggleWindowStats();
			break;

		  case 'opennews':
		  case 'opennews2':
			m_News.OpenNews();
			break;

		  case 'openhelp':
			m_News.OpenHelp();
			break;

		  case 'sendfeedback':
			m_Debug.FinishWorkAndSendFeedback();
			break;

		  case 'exportsettings':
			m_Settings.Export();
			break;

		  case 'importsettings':
			const node = document.getElementById('choicefileforimportsettings');
			node.value = '';
			node.click();
			break;

		  case 'resetsettings':
			m_Settings.Reset();
			break;

		  case 'checkcolor':
			ToggleCheckColor(oEvent);
			break;

		  case 'spectator-subscribe':
			ChangeSubscriptionViewerByChannel(SUBSCRIPTION_NOTIFY);
			break;

		  case 'spectator-unsubscribe':
			ChangeSubscriptionViewerByChannel(SUBSCRIPTION_UNSTYLED);
			break;

		  case 'spectator-notify':
			ChangeSubscriptionViewerByChannel(elClick.checked ? SUBSCRIPTION_NOTIFY : SUBSCRIPTION_NOT_NOTIFY);
			break;

		  case 'closestats':
			m_Stats.CloseWindow();
			break;

		  case 'copyurlchannel':
			m_Log.Info('[Control] Copying the channel address to the clipboard');
			CopyTextInClipboard(m_Twitch.GetUrlChannel(false));
			break;

		  case 'copyurlbroadcast':
			CopyUrlBroadcastInClipboard();
		}
	});
	const HandlePressAndReleaseKeyboard = AddHandlerExceptions(oEvent => {
		const SHIFT_KEY = 1 << 16;
		const CTRL_KEY = 1 << 17;
		const ALT_KEY = 1 << 18;
		const META_KEY = 1 << 19;
		const bPress = oEvent.type === 'keydown';
		const bPress1 = bPress && !oEvent.repeat;
		switch (oEvent.keyCode + oEvent.shiftKey * SHIFT_KEY + oEvent.ctrlKey * CTRL_KEY + oEvent.altKey * ALT_KEY + oEvent.metaKey * META_KEY) {
		  case 27:
			oEvent.preventDefault();
			if (bPress1) {
				getSelection().removeAllRanges();
				m_Window.doClose(false);
				m_AutoHide.Hide(false);
			}
			break;

		  case 70:
		  case 13:
		  case 13 + ALT_KEY:
			if (bPress1) {
				m_FullscreenMode.Toggle();
			}
			break;

		  case 13 + SHIFT_KEY:
			if (bPress1) {
				m_PictureInPicture.flip();
			}
			break;

		  case 93:
			if (!bPress) {
				NodeById('eye').focus();
			}
			return;

		  case 88:
			if (bPress1) {
				m_Window.flip('mainmenu');
			}
			break;

		  case 67:
			if (bPress1) {
				m_Chat.ToggleStatePanel();
			}
			break;

		  case 86:
			if (bPress1) {
				m_Window.flip('prefs');
			}
			break;

		  case 73:
			if (bPress1) {
				m_Window.flip('chan');
			}
			break;

		  case 83:
			if (bPress1) {
				ToggleWindowStats();
			}
			break;

		  case 112:
			if (bPress1) {
				m_News.OpenHelp();
			}
			break;

		  case 65 + CTRL_KEY:
			break;

		  case 85 + CTRL_KEY:
			if (bPress1) {
				m_Chat.TogglePlacementPanel();
				UpdateWindowSettings();
			}
			break;

		  case 32:
			if (bPress1) {
				ToggleViewBroadcast();
				m_AutoHide.Show();
			}
			break;

		  case 49:
		  case 50:
		  case 51:
		  case 52:
		  case 53:
		  case 54:
		  case 55:
		  case 56:
		  case 57:
		  case 48:
			if (bPress1 && _nState === STATE_REPLAY) {
				setSpeedReplay(58 - (oEvent.keyCode === 48 ? 58 : oEvent.keyCode));
				m_AutoHide.Show();
			}
			break;

		  case 61:
		  case 107:
		  case 190:
			if (bPress1 && _nState === STATE_REPLAY) {
				setSpeedReplay(-Infinity);
				m_AutoHide.Show();
			}
			break;

		  case 173:
		  case 109:
		  case 188:
			if (bPress1 && _nState === STATE_REPLAY) {
				setSpeedReplay(Infinity);
				m_AutoHide.Show();
			}
			break;

		  case 75:
		  case 12:
			if (bPress1 && _nState === STATE_REPLAY) {
				m_Player.TogglePause();
				m_AutoHide.Show();
			}
			break;

		  case 74:
		  case 37:
			if (bPress && _nState === STATE_REPLAY) {
				m_Log.Notice(`[Control] Seeking by -${SEEKING_ARROWS_BY}s`);
				m_Player.SeekReplayBy(false, -SEEKING_ARROWS_BY);
				m_AutoHide.Show();
			}
			break;

		  case 76:
		  case 39:
			if (bPress && _nState === STATE_REPLAY) {
				m_Log.Notice(`[Control] Seeking by +${SEEKING_ARROWS_BY}s`);
				m_Player.SeekReplayBy(false, SEEKING_ARROWS_BY);
				m_AutoHide.Show();
			}
			break;

		  case 74 + SHIFT_KEY:
		  case 37 + SHIFT_KEY:
			if (bPress && _nState === STATE_REPLAY) {
				m_Log.Notice(`[Control] Seeking by -${SEEKING_BY_FRAMES_BY} frames`);
				m_Player.SeekReplayBy(true, -SEEKING_BY_FRAMES_BY);
			}
			break;

		  case 76 + SHIFT_KEY:
		  case 39 + SHIFT_KEY:
			if (bPress && _nState === STATE_REPLAY) {
				m_Log.Notice(`[Control] Seeking by +1 frame`);
				m_Player.SeekReplayBy(true, 1);
			}
			break;

		  case 38:
			if (bPress) {
				SaveAndApplyVolume(false, Math.min(m_Settings.Get('nVolume2') + STEP_INCREASE_VOLUME_KEYBOARD, MAX_VOLUME));
			}
			break;

		  case 40:
			if (bPress) {
				SaveAndApplyVolume(false, Math.max(m_Settings.Get('nVolume2') - STEP_DECREASE_VOLUME_KEYBOARD, MIN_VOLUME));
			}
			break;

		  case 33:
			if (bPress1) {
				SaveAndApplyVolume(false);
			}
			break;

		  case 34:
			if (bPress1) {
				SaveAndApplyVolume(true);
			}
			break;

		  case 77:
			if (bPress1) {
				SaveAndApplyVolume(!m_Settings.Get('bMute'));
			}
			break;

		  case 73 + CTRL_KEY:
			if (bPress1) {
				const bScaleImage = m_Settings.Get('bScaleImage');
				m_Settings.Change('bScaleImage', !bScaleImage);
				UpdateWindowSettings();
				ApplyScalingImage();
				m_Notification.Show(`svg-fullscreen-${bScaleImage}`, false);
			}
			break;

		  case 88 + ALT_KEY:
			if (bPress1) {
				m_Twitch.CreateClip();
			}
			break;

		  default:
			return;
		}
		oEvent.preventDefault();
	});
	function UpdateWindowSettings() {
		document.querySelector(`input[name="concurrentdownloads"][value="${m_Settings.Get('cConcurrentDownloads')}"]`).checked = true;
		document.querySelector(`input[name="stateclosedchat"][value="${m_Settings.Get('nStateClosedChat')}"]`).checked = true;
		NodeById('urlchat').selectedIndex = m_Settings.Get('bFullFeaturedChat') ? 0 : m_Settings.Get('bDimChat') ? 2 : 1;
		NodeById('scaleimage').checked = m_Settings.Get('bScaleImage');
		NodeById('bttvemotes').checked = m_Settings.Get('bBttvEmotes');
		NodeById('animationinterface').checked = m_Settings.Get('bAnimationInterface');
		NodeById('changevolumewheel').value = m_Settings.Get('bChangeVolumeWheel') ? m_Settings.Get('nStepChangeVolumeWheel') : '';
		const bAutoPlacement = m_Settings.Get('bAutoPlacementChat');
		NodeById('autoplacementchat').checked = bAutoPlacement;
		const selSide = document.querySelectorAll('.placementchat input');
		if (bAutoPlacement) {
			const nHorizontalPlacement = m_Settings.Get('nHorizontalPlacementChat');
			const nVerticalPlacement = m_Settings.Get('nVerticalPlacementChat');
			let elHorizontalPlacement, elVerticalPlacement;
			for (let elSide of selSide) {
				const nSide = Number.parseInt(elSide.value, 10);
				if (nHorizontalPlacement === nSide) {
					elHorizontalPlacement = elSide;
				}
				if (nVerticalPlacement === nSide) {
					elVerticalPlacement = elSide;
				}
				elSide.name = nSide === RIGHT_SIDE || nSide === LEFT_SIDE ? 'horizontalplacementchat' : 'verticalplacementchat';
			}
			elHorizontalPlacement.checked = elVerticalPlacement.checked = true;
		} else {
			const nPlacement = m_Settings.Get('nPlacementPanelChat');
			let elPlacement;
			for (let elSide of selSide) {
				if (nPlacement === Number.parseInt(elSide.value, 10)) {
					elPlacement = elSide;
				}
				elSide.name = 'placementchat';
			}
			elPlacement.checked = true;
		}
		if (_oStartPlayback) {
			_oStartPlayback.Update();
			_oSizeBuffer.Update();
			_oStretchBuffer.Update();
			_oDurationReplay.Update();
			_oIntervalAutoHide.Update();
		} else {
			_oStartPlayback = new EntryNum('nStartPlayback', .5, 1, 'startplayback');
			_oSizeBuffer = new EntryNum('nSizeBuffer', .5, 1, 'sizebuffer');
			_oStretchBuffer = new EntryNum('nStretchBuffer', .5, 1, 'stretchbuffer');
			_oDurationReplay = new EntryNum('nDurationReplay2', 30, 0, 'durationreplay');
			_oStartPlayback.AfterChange = _oSizeBuffer.AfterChange = _oStretchBuffer.AfterChange = m_Stats.ClearHistory;
			_oIntervalAutoHide = new EntryNum('nIntervalAutoHide', .5, 1, 'intervalautohide');
		}
	}
	function HandleOpeningMainMenu() {
		const elemItem = NodeById('urlrecords');
		const sUrl = m_Twitch.GetUrlRecordsForCurrentPosition();
		if (sUrl) {
			elemItem.href = sUrl;
			m_Menu.setAvailabilityItem(elemItem, true);
		} else {
			elemItem.removeAttribute('href');
			m_Menu.setAvailabilityItem(elemItem, false);
		}
	}
	function HandlePause(bPause) {
		ChangeButton('togglepause', bPause);
	}
	function HandleChangePresetsBuffering() {
		UpdateWindowSettings();
		m_Stats.ClearHistory();
	}
	function getSpeedReplay() {
		const elSpeed = NodeById('speed');
		if (elSpeed.options[0].text === '') {
			for (const node of elSpeed.options) {
				node.text = node.defaultSelected ? '1x' : m_i18n.FormatNum(node.value, 2);
			}
		}
		const nSpeed = Number.parseFloat(elSpeed.value);
		Check(nSpeed > 0);
		return nSpeed;
	}
	function setSpeedReplay(nCode) {
		const elSpeed = NodeById('speed');
		if (!Number.isSafeInteger(nCode)) {
			Check(elSpeed.selectedIndex >= 0 && (nCode === -Infinity || nCode === Infinity));
			nCode = elSpeed.selectedIndex + Math.sign(nCode);
		}
		if (nCode >= 0 && nCode < elSpeed.options.length) {
			elSpeed.selectedIndex = nCode;
			m_Player.SetSpeedReplay(getSpeedReplay());
		}
	}
	const HandleChangeSpeedPlayback = AddHandlerExceptions(oEvent => {
		if (_nState === STATE_REPLAY) {
			m_Player.SetSpeedReplay(getSpeedReplay());
		}
	});
	const HandleChangeVariantBroadcast = AddHandlerExceptions(({target: {selectedIndex}}) => {
		if (selectedIndex !== -1) {
			m_Log.Notice(`[Control] Variant selected ${selectedIndex}`);
			m_List.ChangeVariantBroadcast(selectedIndex);
		}
	});
	const HandleChangeVolumeWheel = AddHandlerExceptions(oEvent => {
		if (oEvent.target.value) {
			m_Settings.Change('bChangeVolumeWheel', true);
			m_Settings.Change('nStepChangeVolumeWheel', Number(oEvent.target.value));
		} else {
			m_Settings.Change('bChangeVolumeWheel', false);
		}
		startChangeVolumeWheel();
	});
	const HandleChangeUrlChat = AddHandlerExceptions(oEvent => {
		m_Log.Notice(`[Control] Chat address selected ${oEvent.target.selectedIndex}`);
		switch (oEvent.target.selectedIndex) {
		  case 0:
			m_Settings.Change('bFullFeaturedChat', true);
			break;

		  case 1:
			m_Settings.Change('bFullFeaturedChat', false);
			m_Settings.Change('bDimChat', false);
			break;

		  case 2:
			m_Settings.Change('bFullFeaturedChat', false);
			m_Settings.Change('bDimChat', true);
			break;

		  default:
			Check(false);
		}
		m_Chat.ApplyUrl();
	});
	const HandleChoiceFileForImportSettings = AddHandlerExceptions(oEvent => {
		if (oEvent.target.files.length === 1) {
			m_Settings.Import(oEvent.target.files[0]);
		}
	});
	function UpdateListVariantsBroadcast([aoVariants, oSelectedVariant]) {
		const elList = NodeById('variantbroadcast');
		elList.length = 0;
		if (aoVariants) {
			for (const oVariant of aoVariants) {
				let sTitle = oVariant.sTitle;
				if (sTitle === 'audio_only') {
					sTitle = Text('J0144');
				} else if (sTitle.endsWith('(source)')) {
					sTitle = sTitle.slice(0, -8) + Text('J0139');
				}
				elList.add(new Option(sTitle, void 0, oVariant === oSelectedVariant, oVariant === oSelectedVariant));
			}
		}
		elList.disabled = elList.length < 2;
	}
	function handleStartAds() {
		document.body.classList.add('ads');
	}
	function handleEndAds() {
		document.body.classList.remove('ads');
	}
	function handleOverflowBuffer() {
		m_Notification.Show('svg-cut', true);
	}
	function Start() {
		Check(_nState === void 0);
		NodeById('titlebroadcast').href = m_Twitch.GetUrlChannel(true);
		const elVolume = NodeById('volume');
		elVolume.min = MIN_VOLUME;
		elVolume.addEventListener('input', HandleChangeVolume);
		UpdateVolume();
		UpdateWindowSettings();
		m_Settings.ConfigureListsPresets();
		m_AutoHide.Start();
		m_AutoHide.Show();
		m_News.Start();
		m_Chat.Restore();
		m_Event.AddHandler('wnd-opened-mainmenu', HandleOpeningMainMenu);
		m_Event.AddHandler('list-selectedvariantbroadcast', UpdateListVariantsBroadcast);
		m_Event.AddHandler('list-startads', handleStartAds);
		m_Event.AddHandler('list-endads', handleEndAds);
		m_Event.AddHandler('playerbox-overflowedbuffer', handleOverflowBuffer);
		m_Event.AddHandler('playerbox-pause', HandlePause);
		m_Event.AddHandler('prefs-changedpreset-buffering', HandleChangePresetsBuffering);
		m_Event.AddHandler('twitch-receivedmetadatachannel', ShowMetadataChannel);
		m_Event.AddHandler('twitch-receivedmetadataviewer', ShowMetadataViewer);
		m_Event.AddHandler('twitch-receivedmetadatabroadcast', ShowMetadataBroadcast);
		document.documentElement.addEventListener('click', HandleLeftClick);
		document.addEventListener('keydown', HandlePressAndReleaseKeyboard);
		document.addEventListener('keyup', HandlePressAndReleaseKeyboard);
		NodeById('speed').addEventListener('change', HandleChangeSpeedPlayback);
		NodeById('variantbroadcast').addEventListener('change', HandleChangeVariantBroadcast);
		NodeById('changevolumewheel').addEventListener('change', HandleChangeVolumeWheel);
		NodeById('urlchat').addEventListener('change', HandleChangeUrlChat);
		NodeById('choicefileforimportsettings').addEventListener('change', HandleChoiceFileForImportSettings);
		startChangeVolumeWheel();
		ChangeState(STATE_START);
		ApplyScalingImage();
		ApplyAnimationInterface();
		m_Look.Start();
	}
	function ChangeState(nNewState) {
		Check(Number.isInteger(nNewState));
		if (_nState === nNewState) {
			return;
		}
		m_Log.Info(`[Control] Broadcast state changed from ${_nState} to ${nNewState}`);
		_nState = nNewState;
		document.body.setAttribute('data-stateval', nNewState);
		ChangeButton('togglebroadcast', nNewState === STATE_STOPPED || nNewState === STATE_REPLAY);
		m_Event.PostEvent('control-changedstate', nNewState);
		MarkTabBroadcastEnded(nNewState === STATE_FINISHING_BROADCAST);
		switch (nNewState) {
		  case STATE_START:
			ShowMetadataBroadcast({
				sTypeBroadcast: null,
				sTitleBroadcast: TITLE_BROADCAST_UNKNOWN,
				sTitleGame: null,
				sUrlGame: null,
				cViewers: null,
				nDurationBroadcast: null
			});
			m_Twitch.FinishCollectMetadataBroadcast(true);
			break;

		  case STATE_START_BROADCAST:
			ShowMetadataBroadcast({
				sTypeBroadcast: null,
				sTitleBroadcast: TITLE_BROADCAST_UNKNOWN,
				sTitleGame: null,
				sUrlGame: null,
				cViewers: null,
				nDurationBroadcast: null
			});
			m_Twitch.BeginCollectMetadataBroadcast();
			break;

		  case STATE_FINISHING_BROADCAST:
			ShowMetadataBroadcast({
				sTypeBroadcast: 'finished',
				cViewers: null,
				nDurationBroadcast: null
			});
			m_Twitch.FinishCollectMetadataBroadcast(true);
			NodeById('stats-delaybroadcast').textContent = '';
			break;

		  case STATE_DOWNLOAD:
		  case STATE_START_PLAYBACK:
		  case STATE_PLAYBACK:
			break;

		  case STATE_STOPPED:
		  case STATE_REPLAY:
			ShowMetadataBroadcast({
				cViewers: null
			});
			m_Twitch.FinishCollectMetadataBroadcast(false);
			NodeById('stats-delaybroadcast').textContent = '';
			break;

		  default:
			Check(false);
		}
	}
	function GetState() {
		Check(_nState !== void 0);
		return _nState;
	}
	function ShowMetadataChannel(oMetadata) {
		if (oMetadata.sName !== void 0) {
			ChangeHeaderDocument(`${oMetadata.sName} - Alt Player for Twitch`);
			NodeById('chan-theName').textContent = oMetadata.sName;
		}
		if (oMetadata.sAvatar !== void 0) {
			Check(oMetadata.sAvatar);
			NodeById('chan-avatar').src = oMetadata.sAvatar;
		}
		if (oMetadata.sDescription !== void 0) {
			NodeById('chan-descr').textContent = oMetadata.sDescription || '';
		}
		if (oMetadata.sCodeLanguage !== void 0) {
			const node = NodeById('chan-lang');
			if (oMetadata.sCodeLanguage) {
				node.textContent = m_i18n.GetTitleLanguage(oMetadata.sCodeLanguage);
				ShowElement(node.parentNode, true);
			} else {
				ShowElement(node.parentNode, false);
			}
		}
		if (oMetadata.cSubscribers !== void 0) {
			const node = NodeById('chan-subscribers');
			if (Number.isFinite(oMetadata.cSubscribers)) {
				node.textContent = m_i18n.FormatNum(oMetadata.cSubscribers);
				ShowElement(node.parentNode, true);
			} else {
				ShowElement(node.parentNode, false);
			}
		}
		if (oMetadata.nChannelCreated !== void 0) {
			const node = NodeById('chan-made');
			if (Number.isFinite(oMetadata.nChannelCreated)) {
				node.textContent = m_i18n.FormatDate(oMetadata.nChannelCreated);
				ShowElement(node.parentNode, true);
			} else {
				ShowElement(node.parentNode, false);
			}
		}
		if (oMetadata.aoTeam !== void 0) {
			ShowArrayLinks(oMetadata.aoTeam, 'chan-teams');
		}
	}
	function ShowArrayLinks(aoLinks, vInsert) {
		const elInsert = NodeById(vInsert);
		if (aoLinks.length === 0) {
			ShowElement(elInsert.parentNode, false);
		} else {
			const oFragment = document.createDocumentFragment();
			for (let oLink, ix = 0; oLink = aoLinks[ix]; ++ix) {
				if (ix !== 0) {
					oFragment.appendChild(document.createTextNode(', '));
				}
				Check(IsNonEmptyString(oLink.sUrl) && IsNonEmptyString(oLink.sName));
				const elLink = document.createElement('a');
				elLink.href = oLink.sUrl;
				elLink.rel = 'noopener noreferrer';
				elLink.target = '_blank';
				if (oLink.sDescription) {
					elLink.className = 'chan-anchor';
					elLink.title = oLink.sDescription;
				}
				elLink.textContent = oLink.sName;
				oFragment.appendChild(elLink);
			}
			elInsert.textContent = '';
			elInsert.appendChild(oFragment);
			ShowElement(elInsert.parentNode, true);
		}
	}
	function ShowMetadataViewer(oMetadata) {
		if (oMetadata.sName !== void 0) {
			if (oMetadata.sName !== '') {
				NodeById('spectator-theName').textContent = oMetadata.sName;
			} else {
				m_i18n.InsertAdjacentHtmlMessage('spectator-theName', 'content', 'F0590');
			}
		}
		if (oMetadata.nSubscription !== void 0) {
			const node = NodeById('spectator-subscription');
			if (oMetadata.nSubscription === SUBSCRIPTION_UPDATING) {
				node.classList.add('updating');
			} else {
				node.classList.remove('updating');
				node.setAttribute('data-subscription', oMetadata.nSubscription);
				NodeById('spectator-notify').checked = oMetadata.nSubscription === SUBSCRIPTION_NOTIFY;
			}
		}
	}
	const _oTypesBroadcast = {
		finished: [ 'J0145', 'J0100', false ],
		livestream: [ 'J0146', 'J0149', true ],
		replay: [ 'J0147', 'J0150', false ]
	};
	function ShowMetadataBroadcast(oMetadata) {
		if (oMetadata.sTypeBroadcast !== void 0) {
			const node = NodeById('typebroadcast');
			if (typeof oMetadata.sTypeBroadcast == 'string') {
				Check(_oTypesBroadcast.hasOwnProperty(oMetadata.sTypeBroadcast));
				node.textContent = Text(_oTypesBroadcast[oMetadata.sTypeBroadcast][0]);
				node.parentElement.title = Text(_oTypesBroadcast[oMetadata.sTypeBroadcast][1]);
				node.classList.toggle('livebroadcast', _oTypesBroadcast[oMetadata.sTypeBroadcast][2]);
				ShowElement(node.parentElement, true);
			} else {
				ShowElement(node.parentElement, false);
			}
			m_MediaQuery.updateFast();
		}
		if (oMetadata.sTitleBroadcast !== void 0) {
			Check(oMetadata.sTitleBroadcast !== null);
			const node = NodeById('titlebroadcast');
			node.title = oMetadata.sTitleBroadcast + Text('J0101');
			node.textContent = oMetadata.sTitleBroadcast;
			m_MediaQuery.updateFast();
		}
		if (oMetadata.sTitleGame !== void 0) {
			const node = NodeById('categorybroadcast');
			if (oMetadata.sTitleGame) {
				// Fork: always a real link, so right-click offers the browser's "Search for '<game>'" on its text.
				node.textContent = oMetadata.sTitleGame;
				node.title = node.previousElementSibling.title = oMetadata.sTitleGame + Text('J0102');
				node.href = oMetadata.sUrlGame || `https://www.twitch.tv/search?term=${encodeURIComponent(oMetadata.sTitleGame)}`;
				ShowElement(node, true);
				ShowElement(node.previousElementSibling, true);
			} else {
				ShowElement(node, false);
				ShowElement(node.previousElementSibling, false);
			}
			m_MediaQuery.updateFast();
		}
		if (oMetadata.cViewers !== void 0) {
			const node = NodeById('countviewers');
			if (Number.isFinite(oMetadata.cViewers) && oMetadata.cViewers >= 0) {
				node.textContent = m_i18n.FormatNum(oMetadata.cViewers);
				ShowElement(node, true);
				ShowElement(node.previousElementSibling, true);
			} else {
				ShowElement(node, false);
				ShowElement(node.previousElementSibling, false);
			}
			m_MediaQuery.updateFast();
		}
		if (oMetadata.nDurationBroadcast !== void 0) {
			NodeById('posn').textContent = Number.isFinite(oMetadata.nDurationBroadcast) && oMetadata.nDurationBroadcast >= 0 ? m_i18n.TranslateSecondsInString(oMetadata.nDurationBroadcast / 1e3, false) : '';
		}
	}
	return {
		Start,
		GetState,
		ChangeState,
		getSpeedReplay,
		UpdateCountTracks,
		StopViewBroadcast
	};
})();

const m_Chat = (() => {
	let _elChat = null;
 //! <iframe>
		function GetPlacementPanel() {
		switch (getComputedStyle(document.getElementById('playerandchat')).flexDirection) {
		  case 'column-reverse':
			return TOP_SIDE;

		  case 'row':
			return RIGHT_SIDE;

		  case 'column':
			return BOTTOM_SIDE;

		  case 'row-reverse':
			return LEFT_SIDE;

		  default:
			Check(false);
		}
	}
	function InsertPanel() {
		if (_elChat) {
			return;
		}
		const sUrl = m_Twitch.openChat();
		m_Log.Info(`[Chat] Inserting iframe ${sUrl}`);
		_elChat = document.createElement('iframe');
		_elChat.src = sUrl;
		_elChat.id = 'chatbox';
		_elChat.width = m_Settings.Get('nWidthPanelChat');
		_elChat.height = m_Settings.Get('nHeightPanelChat');
		NodeById('sizechat').insertAdjacentElement('afterend', _elChat);
	}
	function RemovePanel() {
		if (_elChat) {
			m_Log.Info(`[Chat] Removing iframe ${_elChat.src}`);
			m_Twitch.closeChat();
			_elChat.remove();
			_elChat = null;
		}
	}
	function ApplyUrl() {
		if (_elChat) {
			m_Log.Notice('[Chat] Changing iframe address');
			RemovePanel();
			InsertPanel();
		}
	}
	function ApplyStatePanel() {
		const nState = m_Settings.Get('nStateChat');
		m_Log.Notice(`[Chat] New panel state: ${nState}`);
		CancelDragPanel();
		switch (nState) {
		  case CHAT_UNLOADED:
			document.body.classList.add('hidechat');
			RemovePanel();
			break;

		  case CHAT_HIDDEN:
			InsertPanel();
			document.body.classList.add('hidechat');
			break;

		  case CHAT_PANEL:
			InsertPanel();
			document.body.classList.remove('hidechat');
			break;

		  default:
			Check(false);
		}
		m_MediaQuery.updateSlow();
	}
	function ApplyPlacementPanel() {
		CancelDragPanel();
		const oClasses = document.body.classList;
		if (m_Settings.Get('bAutoPlacementChat')) {
			oClasses.add('autoplacementchat');
			oClasses.toggle('chatabove', m_Settings.Get('nVerticalPlacementChat') === TOP_SIDE);
			oClasses.toggle('chatonleft', m_Settings.Get('nHorizontalPlacementChat') === LEFT_SIDE);
		} else {
			const nPlacement = m_Settings.Get('nPlacementPanelChat');
			oClasses.remove('autoplacementchat');
			oClasses.toggle('chatabove', nPlacement === TOP_SIDE);
			oClasses.toggle('chatonright', nPlacement === RIGHT_SIDE);
			oClasses.toggle('chatbelow', nPlacement === BOTTOM_SIDE);
			oClasses.toggle('chatonleft', nPlacement === LEFT_SIDE);
		}
		m_MediaQuery.updateSlow();
	}
	function SaveAndApplyStateClosedPanel(nNewState) {
		m_Settings.Change('nStateClosedChat', nNewState);
		const nState = m_Settings.Get('nStateChat');
		if ((nState === CHAT_UNLOADED || nState === CHAT_HIDDEN) && nState !== nNewState) {
			m_Settings.Change('nStateChat', nNewState);
			ApplyStatePanel();
		}
	}
	function ToggleStatePanel() {
		if (g_sSplitPane) {
			postToSplit({
				tw5split: 'chat'
			});
			return;
		}
		const bFullscreenMode = m_FullscreenMode.Enabled();
		switch (m_Settings.Get('nStateChat')) {
		  case CHAT_UNLOADED:
		  case CHAT_HIDDEN:
			m_Settings.Change('nStateChat', CHAT_PANEL, bFullscreenMode);
			break;

		  case CHAT_PANEL:
			m_Settings.Change('nStateChat', bFullscreenMode ? CHAT_HIDDEN : m_Settings.Get('nStateClosedChat'), bFullscreenMode);
			break;

		  default:
			Check(false);
		}
		ApplyStatePanel();
	}
	function TogglePlacementPanel() {
		if (m_Settings.Get('nStateChat') !== CHAT_PANEL) {
			return;
		}
		let nPlacement;
		if (m_Settings.Get('bAutoPlacementChat')) {
			m_Settings.Change('bAutoPlacementChat', false);
			nPlacement = GetPlacementPanel();
		} else {
			nPlacement = m_Settings.Get('nPlacementPanelChat');
		}
		switch (nPlacement) {
		  case TOP_SIDE:
			m_Settings.Change('nPlacementPanelChat', RIGHT_SIDE);
			break;

		  case RIGHT_SIDE:
			m_Settings.Change('nPlacementPanelChat', BOTTOM_SIDE);
			break;

		  case BOTTOM_SIDE:
			m_Settings.Change('nPlacementPanelChat', LEFT_SIDE);
			break;

		  case LEFT_SIDE:
			m_Settings.Change('nPlacementPanelChat', TOP_SIDE);
			break;

		  default:
			Check(false);
		}
		ApplyPlacementPanel();
	}
	const handleDoubleClick = createHandlerEventsElement(evt => {
		if (evt.currentTarget === evt.target && evt.currentTarget.getAttribute('data-dragger-evententryfor') === 'sizechat') {
			CancelDragPanel();
			const placement = GetPlacementPanel();
			m_Log.Info(`[Chat] Restoring side size ${placement}`);
			if (placement === RIGHT_SIDE || placement === LEFT_SIDE) {
				const {vInitial} = m_Settings.GetParamsSettings('nWidthPanelChat');
				m_Settings.Change('nWidthPanelChat', vInitial);
				_elChat.width = vInitial;
			} else {
				const {vInitial} = m_Settings.GetParamsSettings('nHeightPanelChat');
				m_Settings.Change('nHeightPanelChat', vInitial);
				_elChat.height = vInitial;
			}
		}
	});
	function HandleDragPanel(oParams) {
		if (oParams.bCancel) {
			return;
		}
		const nPlacement = GetPlacementPanel();
		if (oParams.nStep !== 1 && oParams._nInitialPlacement !== nPlacement) {
			m_Log.Warn(`[Chat] Dragged panel placement changed from ${oParams._nInitialPlacement} to ${nPlacement}`);
			CancelDragPanel();
			return;
		}
		switch (oParams.nStep) {
		  case 1:
			oParams._nInitialPlacement = nPlacement;
			if (nPlacement === RIGHT_SIDE || nPlacement === LEFT_SIDE) {
				oParams._nInitialSize = Number.parseInt(getComputedStyle(_elChat).width, 10);
			} else {
				oParams._nInitialSize = Number.parseInt(getComputedStyle(_elChat).height, 10);
			}
			break;

		  case 2:
			if (nPlacement === RIGHT_SIDE || nPlacement === LEFT_SIDE) {
				if (oParams.bChangedX) {
					const nMaxSize = Number.parseInt(getComputedStyle(NodeById('playerandchat')).width, 10) - Number.parseInt(getComputedStyle(NodeById('playerbox')).minWidth, 10);
					_elChat.width = Math.max(Math.min(nPlacement === LEFT_SIDE ? oParams._nInitialSize + oParams.nChangeX : oParams._nInitialSize - oParams.nChangeX, nMaxSize), 0);
					m_MediaQuery.updateSlow();
				}
			} else if (oParams.bChangedY) {
				const nMaxSize = Number.parseInt(getComputedStyle(NodeById('playerandchat')).height, 10) - Number.parseInt(getComputedStyle(NodeById('playerbox')).minHeight, 10);
				_elChat.height = Math.max(Math.min(nPlacement === TOP_SIDE ? oParams._nInitialSize + oParams.nChangeY : oParams._nInitialSize - oParams.nChangeY, nMaxSize), 0);
				m_MediaQuery.updateSlow();
			}
			break;

		  case 3:
			if (nPlacement === RIGHT_SIDE || nPlacement === LEFT_SIDE) {
				m_Settings.Change('nWidthPanelChat', Number.parseInt(getComputedStyle(_elChat).width, 10));
			} else {
				m_Settings.Change('nHeightPanelChat', Number.parseInt(getComputedStyle(_elChat).height, 10));
			}
			break;

		  default:
			Check(false);
		}
	}
	function CancelDragPanel() {
		m_Dragger.CancelDrag('sizechat');
	}
	HandleChangeFullscreenMode.nStateInRegularMode = -1;
	function HandleChangeFullscreenMode(bEnabled) {
		if (g_sSplitPane) {
			return;
		}
		if (bEnabled) {
			if (HandleChangeFullscreenMode.nStateInRegularMode === -1) {
				HandleChangeFullscreenMode.nStateInRegularMode = m_Settings.Get('nStateChat');
				if (HandleChangeFullscreenMode.nStateInRegularMode === CHAT_PANEL) {
					m_Settings.Change('nStateChat', CHAT_HIDDEN, true);
					ApplyStatePanel();
				}
			}
		} else if (HandleChangeFullscreenMode.nStateInRegularMode !== -1) {
			if (HandleChangeFullscreenMode.nStateInRegularMode === CHAT_PANEL) {
				m_Settings.Change('nStateChat', CHAT_PANEL);
				ApplyStatePanel();
			} else if (m_Settings.Get('nStateChat') === CHAT_HIDDEN && m_Settings.Get('nStateClosedChat') === CHAT_UNLOADED) {
				m_Settings.Change('nStateChat', CHAT_UNLOADED);
				ApplyStatePanel();
			}
			HandleChangeFullscreenMode.nStateInRegularMode = -1;
		}
	}
	function Restore() {
		if (g_sSplitPane) {
			// Split view has one shared chat column outside the panes.
			m_Settings.Change('nStateChat', CHAT_UNLOADED, true);
		} else if (m_Settings.Get('nStateChat') !== CHAT_PANEL) {
			// Fork: always open the chat panel when a stream is opened.
			m_Settings.Change('nStateChat', CHAT_PANEL);
		}
		ApplyStatePanel();
		ApplyPlacementPanel();
		m_Dragger.GetElementInterceptor().addEventListener('dblclick', handleDoubleClick);
		m_Event.AddHandler('dragger-drag-sizechat', HandleDragPanel);
		m_Event.AddHandler('fullscreenmode-changed', HandleChangeFullscreenMode);
	}
	return {
		Restore,
		ApplyPlacementPanel,
		ApplyUrl,
		SaveAndApplyStateClosedPanel,
		ToggleStatePanel,
		TogglePlacementPanel
	};
})();

const m_Player = (() => {
	const INTERVAL_REMOVAL_VIDEO = 10;
	const UNDERRUN_BUFFER = .1;
	const REPLAY_AVAILABLE_IF_WATCHED = 1;
	const CHECK_ADDING_SEGMENT = -1;
	const CHECK_START_PLAYBACK = -2;
	const CHECK_PLAYBACK = -3;
	const CHECK_STOPPED_PLAYBACK = -4;
	const PLAYBACK_IMPOSSIBLE = 0;
	const PLAYBACK_POSSIBLE = 1;
	const PLAYBACK_POSSIBLE_AFTER_SEEK = 2;
	let _oMediaElement;
	let _oMediaSource;
	let _oMediaSourceBuffer = null;
	let _sCodecsBuffer = '';
	let _bHasVideoTrack = false;
	let _nPlaybackBegan = 0;
	let _bAsyncOperation = false;
	let _sSizeBuffer = 'nStartPlayback';
	let _bWaitFillingBuffer = true;
	let _nOffsetBroadcast = NaN;
	let _bSkipWaiting;
	const _oLiveBroadcast = {
		HandleSourceOpen() {
			Check(_oMediaElement.paused);
			_nPlaybackBegan = Math.max(_nPlaybackBegan, 1);
			AddNextSegment();
		},
		HandleProgress() {
			if (!_bAsyncOperation) {
				BeginPlayback(CheckPositionPlayback(CHECK_ADDING_SEGMENT));
			}
		},
		HandleWaiting() {
			Check(_bSkipWaiting !== void 0);
			if (_bSkipWaiting) {
				_bSkipWaiting = false;
				return;
			}
			if (!_oMediaElement.seeking && !_oMediaElement.paused && !_oMediaElement.ended) {
				switch (CheckPositionPlayback(CHECK_STOPPED_PLAYBACK)) {
				  case PLAYBACK_IMPOSSIBLE:
					AddNextSegment();
					break;

				  case PLAYBACK_POSSIBLE:
					Check(_oMediaSource.readyState === 'ended');
					m_Log.Warn('Extra waiting after endOfStream()');
				}
			}
		},
		HandlePlaying() {
			if (m_Control.GetState() === STATE_START_PLAYBACK && !_oMediaElement.paused) {
				m_Control.ChangeState(STATE_PLAYBACK);
			}
		},
		HandleSeeking: STUB,
		HandleSeeked: BeginPlayback,
		HandleEnded() {
			ReloadPlayer(STATE_DOWNLOAD);
		},
		HandleTimeUpdate() {}
	};
	const _oReplay = {
		bPause: true,
		HandleSourceOpen() {
			Check(_oMediaElement.paused);
			_nPlaybackBegan = Math.max(_nPlaybackBegan, 1);
		},
		HandleProgress: STUB,
		HandleWaiting: STUB,
		HandlePlaying: STUB,
		HandleSeeked: STUB,
		HandleSeeking() {
			m_Seekbar.SetWatched(_oMediaElement.currentTime);
		},
		HandleEnded() {
			if (!this.bPause) {
				_oMediaElement.play();
			}
		},
		HandleTimeUpdate() {
			if (!this.bPause && !_oMediaElement.seeking) {
				this.CheckPositionPlayback(CHECK_PLAYBACK);
			}
			m_Seekbar.SetWatched(_oMediaElement.currentTime);
		},
		CheckPositionPlayback(nTime) {
			Check(Number.isFinite(nTime));
			Check(nTime === CHECK_START_PLAYBACK || nTime === CHECK_PLAYBACK || nTime >= 0);
			const oBuffer = _oMediaElement.buffered;
			oBuffer.length;
			const nCurrentTime = _oMediaElement.currentTime + 1e-4;
			let nSeekTo = nTime >= 0 ? nTime : nCurrentTime;
			let sReasonSeek = '';
			for (let bBeginInitially = false; ;) {
				if (this.bPause || nSeekTo < m_Seekbar.GetEnd()) {
					break;
				}
				if (bBeginInitially) {
					ShowState('Warn', `Endless seeking Time=${nTime}`);
					return;
				}
				nSeekTo = m_Seekbar.GetStart();
				sReasonSeek += 'Starting over. ';
				bBeginInitially = true;
			}
			if (nSeekTo !== nCurrentTime) {
				ShowState('Notice', `${sReasonSeek}Seeking to ${nSeekTo}`);
				_oMediaElement.currentTime = nSeekTo;
			}
		}
	};
	let _oBehavior = _oLiveBroadcast;
	function ShowState(sSeverity, sRecord) {
		const oBuffer = _oMediaSource.sourceBuffers.length !== 0 ? _oMediaSource.sourceBuffers[0] : null;
		const sAreaBuffer = TranslateAreaInString(oBuffer ? oBuffer.buffered : null);
		const sArea = TranslateAreaInString(_oMediaElement.buffered);
		const bAreaEqual = sAreaBuffer === sArea;
		if (sSeverity === 'Info' && (oBuffer && oBuffer.buffered.length > 1 || _oMediaElement.buffered.length > 1)) {
			sSeverity = 'Notice';
		}
		if (_oMediaElement.error || !bAreaEqual) {
			sSeverity = 'Warn';
		}
		m_Log[sSeverity](`${sRecord.charAt(0) === '[' ? '' : '[Player] '}${sRecord} •••` + (oBuffer && oBuffer.updating ? ' [U]' : '') + (_oMediaElement.paused ? ' [P]' : '') + (_oMediaElement.seeking ? ' [S]' : '') + (_oMediaElement.ended ? ' [E]' : '') + (_oMediaElement.error ? ` error=${_oMediaElement.error.code}` : '') + (_oMediaElement.src.startsWith('blob:') || _oMediaElement.src.startsWith('mediasource:') ? '' : ` src=${_oMediaElement.src}`) + (_oMediaSource.readyState === 'open' ? '' : ` MSE.readyState=${_oMediaSource.readyState}`) + (_oMediaSource.sourceBuffers.length === 1 ? '' : ` MSE.buffers=${_oMediaSource.sourceBuffers.length}`) + (_oMediaElement.networkState === HTMLMediaElement.NETWORK_LOADING ? '' : ` networkState=${_oMediaElement.networkState}`) + ` readyState=${_oMediaElement.readyState}` + ` currentTime=${_oMediaElement.currentTime}` + (bAreaEqual ? ` buffered=${sArea}` : ` MSE.buffered=${sAreaBuffer} buffered=${sArea}`) + (_oMediaElement.duration === Infinity ? '' : ` duration=${_oMediaElement.duration}`) + ` seekable=${TranslateAreaInString(_oMediaElement.seekable)}` + ` played=${TranslateAreaInString(_oMediaElement.played)}`);
	}
	function TranslateAreaInString(oArea) {
		let sResult = '';
		if (oArea && oArea.length !== 0) {
			let nArea = Math.max(oArea.length - 5, 0);
			if (nArea !== 0) {
				sResult = `[${nArea}]`;
			}
			for (;nArea < oArea.length; ++nArea) {
				if (nArea !== 0) {
					sResult += `(${(oArea.start(nArea) - oArea.end(nArea - 1)).toFixed(3)})`;
				}
				sResult += `${oArea.start(nArea)}-${oArea.end(nArea)}`;
			}
		}
		return sResult;
	}
	function GetFullnessBuffer(oBuffer = _oMediaElement.buffered) {
		let nWatched = 0;
		let nNotWatched = 0;
		if (oBuffer.length !== 0) {
			const nStart = oBuffer.start(0);
			const nEnd = oBuffer.end(oBuffer.length - 1);
			const nCurrentTime = Limit(_oMediaElement.currentTime, nStart, nEnd);
			nWatched = nCurrentTime - nStart;
			nNotWatched = nEnd - nCurrentTime;
		}
		return {
			nWatched,
			nNotWatched
		};
	}
	function GetCountSkippedFrames() {
		return _oMediaElement.getVideoPlaybackQuality ? _oMediaElement.getVideoPlaybackQuality() : {
			totalVideoFrames: _oMediaElement.webkitDecodedFrameCount,
			droppedVideoFrames: _oMediaElement.webkitDroppedFrameCount
		};
	}
	function GetPositionPlaybackBroadcast(bForClip) {
		if (Number.isNaN(_nOffsetBroadcast)) {
			return -1;
		}
		WatchInErrors();
		let nPosition = _oMediaElement.currentTime;
		if (bForClip && m_Control.GetState() === STATE_REPLAY) {
			nPosition = m_Seekbar.GetEnd();
		}
		if (!bForClip && nPosition === 0 && _oMediaSourceBuffer !== null) {
			if (_oMediaSourceBuffer.buffered.length !== 0) {
				nPosition = _oMediaSourceBuffer.buffered.start(0);
			}
		}
		return nPosition === 0 ? -1 : Math.max(nPosition + _nOffsetBroadcast, 0);
	}
	function CalcOffsetBroadcast(oSegment) {
		if (Number.isFinite(oSegment.vData.nPositionEncoding) && Number.isFinite(oSegment.vData.nPositionBroadcast)) {
			const nOffsetBroadcast = oSegment.vData.nPositionBroadcast - oSegment.vData.nPositionEncoding;
			m_Log[Math.abs(nOffsetBroadcast - _nOffsetBroadcast) > 2 ? 'Warn' : 'Info'](`[Player] Broadcast offset: ${m_Log.F1(nOffsetBroadcast)}s`);
			_nOffsetBroadcast = nOffsetBroadcast;
		}
	}
	function ShowDelayBroadcast(oSegment) {
		if (m_Stats.WindowOpen() && Number.isFinite(oSegment.vData.nPositionEncoding) && Number.isFinite(oSegment.vData.nTimeEncoding) && _oMediaElement.currentTime !== 0) {
			const nReceiving = (performance.now() + g_nExactTime - oSegment.vData.nTimeEncoding) / 1e3;
			const nPlayback = oSegment.vData.nPositionEncoding - _oMediaElement.currentTime;
			const sDelay = `${nReceiving.toFixed(1)} + ${nPlayback.toFixed(1)} = ${(nReceiving + nPlayback).toFixed(1)}`;
			m_Log[nReceiving > 0 && nPlayback > -.1 ? 'Info' : 'Warn'](`[Player] Broadcast delay: ${sDelay}s`);
			NodeById('stats-delaybroadcast').textContent = sDelay;
		}
	}
	function ApplyVolume() {
		_oMediaElement.volume = m_Settings.Get('nVolume2') / MAX_VOLUME;
		_oMediaElement.muted = m_Settings.Get('bMute');
	}
	function ReloadAndWaitFillingBuffer(nNewState) {
		_bWaitFillingBuffer = true;
		ReloadPlayer(nNewState);
	}
	function ReloadPlayer(nNewState) {
		ShowState('Notice', 'Reloading the player');
		m_Control.ChangeState(nNewState);
		_oBehavior = _oLiveBroadcast;
		_oMediaSourceBuffer = null;
		_sCodecsBuffer = '';
		connectMediaSourceToMediaElement();
	}
	function WatchInErrors() {
		if (_oMediaElement.error) {
			m_Debug.FinishWorkAndShowMessage('J0206');
		}
	}
	const WatchInEventsMediaSource = AddHandlerExceptions(oEvent => {
		WatchInErrors();
		const sRecord = `[MediaSource] ${oEvent.type}`;
		switch (oEvent.type) {
		  case 'sourceopen':
			ShowState('Info', sRecord);
			_oBehavior.HandleSourceOpen();
			break;

		  case 'sourceended':
		  case 'sourceclose':
			ShowState('Info', sRecord);
			break;

		  default:
			m_Log.Info(sRecord);
		}
	});
	const WatchInEventsMediaElement = AddHandlerExceptions(oEvent => {
		WatchInErrors();
		const sRecord = `[MediaElement] ${oEvent.type}`;
		switch (oEvent.type) {
		  case 'loadstart':
			ShowState('Info', `${sRecord} src=${_oMediaElement.src} currentSrc=${_oMediaElement.currentSrc}`);
			break;

		  case 'progress':
			ShowState('Info', sRecord);
			_oBehavior.HandleProgress();
			break;

		  case 'abort':
			ShowState('Info', sRecord);
			break;

		  case 'waiting':
			ShowState('Notice', sRecord);
			_oBehavior.HandleWaiting();
			break;

		  case 'playing':
			ShowState('Info', sRecord);
			_oBehavior.HandlePlaying();
			break;

		  case 'seeking':
			ShowState('Info', sRecord);
			_oBehavior.HandleSeeking();
			break;

		  case 'seeked':
			ShowState('Info', sRecord);
			_oBehavior.HandleSeeked();
			break;

		  case 'ended':
			ShowState('Info', sRecord);
			_oBehavior.HandleEnded();
			break;

		  case 'timeupdate':
			m_Log.Info(`${sRecord} readyState=${_oMediaElement.readyState} currentTime=${_oMediaElement.currentTime} NotWatched=${m_Log.F2(GetFullnessBuffer().nNotWatched)}`);
			_oBehavior.HandleTimeUpdate();
			break;

		  default:
			m_Log.Info(sRecord);
		}
	});
	function CheckPositionPlayback(nSourceCheck, nWillAdded = 0) {
		const oBuffer = _oMediaElement.buffered;
		const nLastArea = oBuffer.length - 1;
		if (nLastArea === -1) {
			return false;
		}
		const nCurrentTime = _oMediaElement.currentTime + 1e-4;
		let nSeekTo = Math.max(nCurrentTime, oBuffer.start(0));
		let sReasonSeek = '';
		const nNotWatched = oBuffer.end(nLastArea) - nSeekTo;
		if (nSourceCheck === CHECK_ADDING_SEGMENT) {
			const nSizeBuffer = m_Settings.Get('nMaxSizeBuffer');
			const nOverflow = nSizeBuffer + m_Settings.Get('nStretchBuffer');
			if (nNotWatched <= nOverflow) {
				return;
			}
			if (_nPlaybackBegan === 2) {
				m_Event.PostEvent('playerbox-overflowedbuffer', nNotWatched - nSizeBuffer);
			}
			sReasonSeek += `Player buffer overflow ${nNotWatched.toFixed(2)}s > ${nOverflow}s. `;
			nSeekTo = oBuffer.end(nLastArea) - nSizeBuffer - .1;
		}
		if (nSourceCheck === CHECK_START_PLAYBACK && _nPlaybackBegan !== 2) {
			_nPlaybackBegan = 2;
			const nOverflow = m_Settings.Get('nMaxSizeBuffer') + m_Stats.GetTargetDuration() / 2;
			if (nNotWatched > nOverflow) {
				sReasonSeek += `Broadcast delay exceeded ${nNotWatched.toFixed(2)}s > ${nOverflow}s. `;
				nSeekTo = oBuffer.end(nLastArea) - nOverflow;
			}
		}
		Check(UNDERRUN_BUFFER < MIN_SIZE_BUFFER);
		let nShouldForPlayback = nSourceCheck === CHECK_PLAYBACK ? UNDERRUN_BUFFER : nSourceCheck === CHECK_STOPPED_PLAYBACK ? Infinity : MIN_SIZE_BUFFER;
		let bPlaybackPossible = _oMediaSource.readyState === 'ended';
		let nToEndArea;
		for (let nArea = 0; nArea <= nLastArea; ++nArea) {
			if (nSeekTo < oBuffer.start(nArea)) {
				nShouldForPlayback = MIN_SIZE_BUFFER;
				sReasonSeek += 'Jumping over a gap. ';
				nSeekTo = oBuffer.start(nArea);
			}
			nToEndArea = oBuffer.end(nArea) - nSeekTo;
			if (nToEndArea >= nShouldForPlayback) {
				bPlaybackPossible = true;
				break;
			}
		}
		if (!bPlaybackPossible && !_oMediaElement.paused) {
			BufferExhausted(nToEndArea, nNotWatched, nWillAdded);
		}
		if ((bPlaybackPossible || nSourceCheck === CHECK_ADDING_SEGMENT) && nSeekTo !== nCurrentTime) {
			ShowState(sReasonSeek ? 'Warn' : 'Notice', `${sReasonSeek}Seeking to ${nSeekTo}`);
			_bSkipWaiting = !_oMediaElement.paused && _oMediaElement.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
			_oMediaElement.currentTime = nSeekTo;
			return PLAYBACK_POSSIBLE_AFTER_SEEK;
		}
		return bPlaybackPossible ? PLAYBACK_POSSIBLE : PLAYBACK_IMPOSSIBLE;
	}
	function BeginPlayback(nCheck) {
		if (_oMediaElement.seeking || nCheck === PLAYBACK_POSSIBLE_AFTER_SEEK || !_oMediaElement.paused || _oMediaElement.ended) {
			return;
		}
		if (_bWaitFillingBuffer && _oMediaSource.readyState !== 'ended') {
			const {nNotWatched} = GetFullnessBuffer();
			const nSizeBuffer = m_Settings.Get(_sSizeBuffer);
			if (nNotWatched < nSizeBuffer) {
				m_Log.Info(`[Player] Not watched in buffer ${m_Log.F3(nNotWatched)}s < ${nSizeBuffer}s`);
				return;
			}
			m_Log.Notice(`[Player] Not watched in buffer ${m_Log.F3(nNotWatched)}s >= ${nSizeBuffer}s`);
		} else {
			m_Log.Notice('[Player] No need to wait for the buffer to fill');
		}
		switch (CheckPositionPlayback(CHECK_START_PLAYBACK)) {
		  case PLAYBACK_IMPOSSIBLE:
			ShowState('Warn', `No area found >= ${MIN_SIZE_BUFFER}s to start playback`);
			_bWaitFillingBuffer = true;
			break;

		  case PLAYBACK_POSSIBLE:
			ShowState('Notice', 'Playback start');
			_bWaitFillingBuffer = true;
			_bSkipWaiting = _oMediaElement.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
			_oMediaElement.play();
			m_Control.ChangeState(STATE_START_PLAYBACK);
		}
	}
	function StopPlayback(nNewState) {
		if (nNewState !== void 0) {
			m_Control.ChangeState(nNewState);
		}
		_oMediaElement.pause();
	}
	function BufferExhausted(nToEndLastArea, nNotWatched, nWillAdded) {
		Check(_oMediaSource.readyState !== 'ended');
		const bEarly = nNotWatched > 1;
		m_Stats.ExhaustedBufferPlayer(bEarly);
		_sSizeBuffer = 'nMaxSizeBuffer';
		const nSizeBuffer = m_Settings.Get(_sSizeBuffer);
		if (nToEndLastArea + nWillAdded >= MIN_SIZE_BUFFER && nNotWatched + nWillAdded >= nSizeBuffer) {
			ShowState(bEarly ? 'Warn' : 'Notice', `Buffer exhausted, no need to stop WillBeAdded=${m_Log.F3(nWillAdded)}s ToEndOfLastArea=${m_Log.F3(nToEndLastArea)}s NotWatched=${m_Log.F3(nNotWatched)}s BufferSize=${nSizeBuffer}s`);
		} else {
			ShowState(bEarly ? 'Warn' : 'Notice', `Pausing playback to fill the buffer ToEndOfLastArea=${m_Log.F3(nToEndLastArea)}s NotWatched=${m_Log.F3(nNotWatched)}s BufferSize=${nSizeBuffer}s`);
			StopPlayback(STATE_DOWNLOAD);
		}
	}
	function FinishStream(oSegment) {
		ShowState('Notice', `Segment ${oSegment.nNumber} caused end of stream`);
		if (_oMediaElement.buffered.length === 0 || _oMediaElement.paused && GetFullnessBuffer().nNotWatched < UNDERRUN_BUFFER + .1) {
			ReloadAndWaitFillingBuffer(STATE_DOWNLOAD);
		} else {
			_bWaitFillingBuffer = typeof oSegment.vData == 'number' || !_oMediaElement.seeking && _oMediaElement.paused;
			_oMediaSource.endOfStream();
			BeginPlayback();
		}
	}
	function RemoveWatchedVideo(oSegment) {
		const MAX_DURATION_REPLAY_SOUND = 640;
		WatchInErrors();
		let nDurationReplay = m_Settings.Get('nDurationReplay2');
		if (nDurationReplay === AUTO_SETTING) {
			if (_bHasVideoTrack) {
				return Promise.resolve(oSegment);
			}
			nDurationReplay = MAX_DURATION_REPLAY_SOUND;
		}
		const {nWatched} = GetFullnessBuffer(_oMediaSourceBuffer.buffered);
		if (nWatched < nDurationReplay + INTERVAL_REMOVAL_VIDEO) {
			return Promise.resolve(oSegment);
		}
		const nRemoveTo = _oMediaElement.currentTime - nDurationReplay;
		return new Promise((fnResolve, fnReject) => {
			ShowState('Info', `Removing watched video Watched=${m_Log.F3(nWatched)}s RemoveTo=${m_Log.F3(nRemoveTo)}s`);
			_oMediaSourceBuffer.addEventListener('updateend', Removed);
			let nElapsedTime = -performance.now();
			_oMediaSourceBuffer.remove(0, nRemoveTo);
			function Removed() {
				try {
					if (_oMediaSourceBuffer === null) {
						fnReject(CancelPromise.REASON);
					} else {
						nElapsedTime += performance.now();
						_oMediaSourceBuffer.removeEventListener('updateend', Removed);
						const {nWatched} = GetFullnessBuffer(_oMediaSourceBuffer.buffered);
						ShowState(nElapsedTime > 100 || nWatched < MIN_SIZE_BUFFER ? 'Warn' : 'Info', `Watched video removed in ${m_Log.F0(nElapsedTime)}ms Watched=${m_Log.F0(nWatched)}s`);
						fnResolve(oSegment);
					}
				} catch (vException) {
					fnReject(vException);
				}
			}
		});
	}
	function AddSegmentInit(oSegment) {
		// Switching quality can switch codecs (e.g. 1440p HEVC/AV1 <-> 720p H.264).
		const sCodecs = oSegment.vData.sCodecs;
		if (sCodecs && sCodecs !== _sCodecsBuffer) {
			m_Log.Notice(`[Player] Changing codecs ${_sCodecsBuffer} ==> ${sCodecs}`);
			try {
				_oMediaSourceBuffer.changeType(sCodecs);
			} catch (vException) {
				if (IsObject(vException) && vException.name === 'NotSupportedError') {
					m_Debug.FinishWorkAndShowMessage('J0201');
				}
				throw vException;
			}
			_sCodecsBuffer = sCodecs;
		}
		return AddSegment(oSegment, oSegment.vData.abSegmentInit, 'init segment');
	}
	function AddMediaSegment(oSegment) {
		return AddSegment(oSegment, oSegment.vData.abMediaSegment, 'mediasegment');
	}
	function AddSegment(oSegment, abAdd, sAdd) {
		WatchInErrors();
		return new Promise((fnResolve, fnReject) => {
			ShowState('Info', `Adding ${sAdd} ${oSegment.nNumber}`);
			_oMediaSourceBuffer.addEventListener('updateend', Added);
			let nElapsedTime = -performance.now();
			try {
				_oMediaSourceBuffer.appendBuffer(abAdd);
			} catch (vException) {
				if (!IsObject(vException) || vException.name !== 'QuotaExceededError') {
					throw vException;
				}
				ShowState('Warn', 'Error QuotaExceededError');
				setTimeout(oMediaSourceBuffer => {
					try {
						if (oMediaSourceBuffer === _oMediaSourceBuffer) {
							ShowState('Warn', 'Retrying add');
							WatchInErrors();
							_oMediaSourceBuffer.appendBuffer(abAdd);
						} else {
							ShowState('Warn', 'After QuotaExceededError the player was reloaded');
							_oMediaSourceBuffer.removeEventListener('updateend', Added);
							fnReject(CancelPromise.REASON);
						}
					} catch (vException) {
						if (!IsObject(vException) || vException.name !== 'QuotaExceededError') {
							fnReject(vException);
						}
						m_Debug.FinishWorkAndShowMessage('J0208');
					}
				}, 200, _oMediaSourceBuffer);
			}
			function Added() {
				try {
					if (_oMediaSourceBuffer === null) {
						fnReject(CancelPromise.REASON);
					} else {
						nElapsedTime += performance.now();
						_oMediaSourceBuffer.removeEventListener('updateend', Added);
						ShowState(nElapsedTime > 100 ? 'Warn' : 'Info', `Added ${sAdd} ${oSegment.nNumber} in ${m_Log.F0(nElapsedTime)}ms`);
						fnResolve(oSegment);
					}
				} catch (vException) {
					fnReject(vException);
				}
			}
		});
	}
	function CheckUnderrunBuffer(oSegment) {
		const {nNotWatched} = GetFullnessBuffer();
		if (!_oMediaElement.seeking && !_oMediaElement.paused && !_oMediaElement.ended && _oMediaElement.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
			const nThreshold = m_Stats.GetDurationFrameInSeconds().nMax * 25 + .05;
			if (nNotWatched < nThreshold) {
				m_Log.Warn(`[Player] Before adding the segment, not watched ${m_Log.F3(nNotWatched)}s < ${m_Log.F3(nThreshold)}s. Adding postponed.`);
				throw 'SEGMENT ADDING POSTPONED';
			}
		}
		if (_oMediaElement.played.length !== 0) {
			m_Stats.updateFullnessBuffer(nNotWatched);
		}
		return oSegment;
	}
	function SegmentWasAdded(oSegment) {
		_bAsyncOperation = false;
		g_aoQueue.Remove(oSegment);
		CalcOffsetBroadcast(oSegment);
		if (!(g_aoQueue[0] && g_aoQueue[0].vData === STATE_REPLAY)) {
			const nCheck = CheckPositionPlayback(CHECK_ADDING_SEGMENT);
			if (!(g_aoQueue[0] && g_aoQueue[0].nProcessing === PROCESSING_CONVERTED)) {
				BeginPlayback(nCheck);
				ShowDelayBroadcast(oSegment);
			}
		}
		AddNextSegment();
	}
	const SegmentNotWasAdded = AddHandlerExceptions(vReason => {
		_bAsyncOperation = false;
		if (vReason === 'SEGMENT ADDING POSTPONED') {
			return;
		}
		if (vReason === CancelPromise.REASON) {
			m_Log.Info('[Player] Segment adding cancelled');
		} else {
			throw vReason;
		}
	});
	function PreventOverflowQueue() {
		const {nDuration} = g_aoQueue.TallyConvertedSegments();
		if (nDuration >= OVERFLOW_BUFFER) {
			m_Log.Warn(`[Player] MediaSource closed for too long ${nDuration}s >= ${OVERFLOW_BUFFER}s`);
			Check(m_Control.GetState() === STATE_START || m_Control.GetState() === STATE_START_BROADCAST);
			m_Control.StopViewBroadcast();
		}
	}
	function FindAndHandleSwapVariantBroadcast() {
		for (let ix = g_aoQueue.length; --ix >= 0; ) {
			if (g_aoQueue[ix].vData === STATE_SWAP_VARIANT && g_aoQueue[ix].nProcessing === PROCESSING_CONVERTED) {
				g_aoQueue.ShowState();
				do {
					if (g_aoQueue[ix].vData === STATE_SWAP_VARIANT || typeof g_aoQueue[ix].vData != 'number') {
						g_aoQueue.Remove(ix);
					}
				} while (--ix >= 0);
				g_aoQueue.ShowState();
				ReloadAndWaitFillingBuffer(STATE_DOWNLOAD);
				break;
			}
		}
	}
	function AddNextSegment() {
		WatchInErrors();
		FindAndHandleSwapVariantBroadcast();
		const oSegment = g_aoQueue[0];
		if (!oSegment || oSegment.nProcessing !== PROCESSING_CONVERTED) {
			return;
		}
		Check(_oBehavior === _oLiveBroadcast);
		if (oSegment.vData === STATE_START_BROADCAST) {
			Check(_oMediaSource.sourceBuffers.length === 0);
			_nOffsetBroadcast = NaN;
			m_Control.ChangeState(oSegment.vData);
			g_aoQueue.Remove(0);
			AddNextSegment();
			return;
		}
		if (_bAsyncOperation) {
			return;
		}
		if (oSegment.vData === STATE_REPLAY) {
			Check(m_Control.GetState() !== STATE_STOPPED && m_Control.GetState() !== STATE_REPLAY);
			StartReplay();
			g_aoQueue.Remove(0);
			AddNextSegment();
			return;
		}
		const sReadiness = _oMediaSource.readyState;
		if (sReadiness !== 'open') {
			m_Log.Info(`[Player] Adding segment ${oSegment.nNumber} postponed MediaSource.readyState=${sReadiness} MediaElement.src=${_oMediaElement.src}`);
			if (sReadiness === 'closed' && _nPlaybackBegan === 0) {
				PreventOverflowQueue();
			}
			return;
		}
		if (oSegment.bDiscontinuity && _oMediaSource.sourceBuffers.length !== 0) {
			FinishStream(oSegment);
			return;
		}
		if (oSegment.vData === STATE_FINISHING_BROADCAST) {
			Check(oSegment.bDiscontinuity && _oMediaSource.sourceBuffers.length === 0);
			m_Control.ChangeState(oSegment.vData);
			g_aoQueue.Remove(0);
			AddNextSegment();
			return;
		}
		if (_oMediaSource.sourceBuffers.length === 0) {
			AddBuffers(oSegment);
			m_Control.UpdateCountTracks(oSegment.vData.bHasVideo, oSegment.vData.bHasSound);
		}
		_bAsyncOperation = true;
		let oPromise = RemoveWatchedVideo(oSegment).then(CheckUnderrunBuffer);
		if (oSegment.vData.abSegmentInit) {
			oPromise = oPromise.then(AddSegmentInit);
		}
		oPromise.then(AddMediaSegment).then(SegmentWasAdded).catch(SegmentNotWasAdded);
	}
	function SeekReplayTo(nSeekTo) {
		Check(m_Control.GetState() === STATE_REPLAY);
		_oReplay.CheckPositionPlayback(nSeekTo);
	}
	function SeekReplayBy(bFrames, nSeekBy) {
		Check(m_Control.GetState() === STATE_REPLAY);
		Check(Number.isFinite(nSeekBy));
		if (bFrames) {
			nSeekBy *= m_Stats.GetDurationFrameInSeconds().nMin;
		}
		if (nSeekBy !== 0) {
			SeekReplayTo(Limit(_oMediaElement.currentTime + nSeekBy, m_Seekbar.GetStart(), m_Seekbar.GetEnd()));
		}
	}
	function TogglePause() {
		Check(m_Control.GetState() === STATE_REPLAY);
		if (_oReplay.bPause = !_oReplay.bPause) {
			m_Log.Notice('[Player] Pausing the replay');
			_oMediaElement.pause();
		} else {
			m_Log.Notice('[Player] Resuming the replay');
			_oReplay.CheckPositionPlayback(CHECK_START_PLAYBACK);
			_oMediaElement.play();
		}
		m_Event.PostEvent('playerbox-pause', _oReplay.bPause);
	}
	function SetSpeedReplay(nSpeed) {
		Check(nSpeed > 0);
		Check(m_Control.GetState() === STATE_REPLAY);
		m_Log.Notice(`[Player] Speed set ${nSpeed}`);
		_oMediaElement.playbackRate = nSpeed;
	}
	function StartReplay() {
		_oReplay.bPause = true;
		_oBehavior = _oReplay;
		StopPlayback();
		if (_oMediaSource.sourceBuffers.length !== 0 && _oMediaSource.readyState === 'open') {
			_oMediaSource.endOfStream();
		}
		if (_oMediaElement.played.length === 0 || GetFullnessBuffer().nWatched < REPLAY_AVAILABLE_IF_WATCHED) {
			ShowState('Notice', 'Nothing to replay');
			m_Control.ChangeState(STATE_STOPPED);
			return;
		}
		ShowState('Notice', 'Starting replay');
		m_Event.PostEvent('playerbox-pause', _oReplay.bPause);
		m_Seekbar.SetStartAndEnd(_oMediaElement.buffered.start(0), _oMediaElement.buffered.end(_oMediaElement.buffered.length - 1));
		m_Seekbar.SetWatched(_oMediaElement.currentTime);
		m_Control.ChangeState(STATE_REPLAY);
		SetSpeedReplay(m_Control.getSpeedReplay());
	}
	function AddBuffers(oSegment) {
		m_Log.Notice(`[Player] Adding buffer ${oSegment.vData.sCodecs}`);
		Check(oSegment.bDiscontinuity && oSegment.vData.sCodecs);
		try {
			_oMediaSourceBuffer = _oMediaSource.addSourceBuffer(oSegment.vData.sCodecs);
			_sCodecsBuffer = oSegment.vData.sCodecs;
		} catch (vException) {
			if (IsObject(vException) && vException.name === 'NotSupportedError') {
				m_Debug.FinishWorkAndShowMessage('J0201');
			} else {
				m_Debug.CaughtException(vException);
			}
		}
		_bHasVideoTrack = oSegment.vData.bHasVideo;
		_oMediaSourceBuffer.addEventListener('updatestart', WatchInEventsMediaSource);
		_oMediaSourceBuffer.addEventListener('update', WatchInEventsMediaSource);
		_oMediaSourceBuffer.addEventListener('updateend', WatchInEventsMediaSource);
		_oMediaSourceBuffer.addEventListener('abort', WatchInEventsMediaSource);
		_oMediaSourceBuffer.addEventListener('error', WatchInEventsMediaSource);
	}
	function connectMediaSourceToMediaElement() {
		if (_oMediaElement.src) {
			URL.revokeObjectURL(_oMediaElement.src);
		}
		_oMediaElement.src = URL.createObjectURL(_oMediaSource);
	}
	function Start() {
		Check(!_oMediaElement);
		try {
			_oMediaSource = new MediaSource();
		} catch (vException) {
			console.error(`MediaSource ${vException}`);
			m_Debug.FinishWorkAndShowMessage('J0221');
		}
		_oMediaSource.addEventListener('sourceopen', WatchInEventsMediaSource);
		_oMediaSource.addEventListener('sourceended', WatchInEventsMediaSource);
		_oMediaSource.addEventListener('sourceclose', WatchInEventsMediaSource);
		_oMediaSource.sourceBuffers.addEventListener('addsourcebuffer', WatchInEventsMediaSource);
		_oMediaSource.sourceBuffers.addEventListener('removesourcebuffer', WatchInEventsMediaSource);
		_oMediaElement = document.getElementById('eye');
		ApplyVolume();
		m_PictureInPicture.launch(_oMediaElement);
		for (let sEvent of [ 'progress', 'error', 'playing', 'seeking', 'seeked', 'ended', 'timeupdate', 'waiting', 'loadstart', 'suspend', 'abort', 'emptied', 'stalled', 'loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough', 'durationchange', 'play', 'pause', 'ratechange', 'resize' ]) {
			_oMediaElement.addEventListener(sEvent, WatchInEventsMediaElement);
		}
		Check(_oMediaElement.paused);
		// Autoplay probe: play() is cancelled right below by pause()/new src, which rejects its promise
		// with AbortError. That's expected, so don't let it show up as an uncaught error.
		const oPlayProbe = _oMediaElement.play();
		if (oPlayProbe) {
			oPlayProbe.catch(() => {});
		}
		if (!_oMediaElement.paused) {
			_oMediaElement.pause();
			connectMediaSourceToMediaElement();
			return true;
		}
		if (m_Magician.GetState().bShown) {
			ShowState('Warn', 'media.autoplay.enabled = false');
			_oMediaElement.pause();
			connectMediaSourceToMediaElement();
			return false;
		}
		ShowState('Notice', 'Playback blocked until the tab is activated');
		_oMediaElement.pause();
		m_Event.AddHandler('magician-changedstate', function HandleTransitionByTab({bShown}, sEvent) {
			if (bShown) {
				m_Event.RemoveHandler(sEvent, HandleTransitionByTab);
				Check(_oMediaElement.paused);
				_oMediaElement.play();
				if (!_oMediaElement.paused) {
					ShowState('Notice', 'Playback unblocked');
					_oMediaElement.pause();
					connectMediaSourceToMediaElement();
				} else {
					ShowState('Warn', 'media.autoplay.enabled = false');
					_oMediaElement.pause();
					connectMediaSourceToMediaElement();
					m_Control.StopViewBroadcast();
				}
			}
		});
		return true;
	}
	function Stop() {
		if (_oMediaElement) {
			URL.revokeObjectURL(_oMediaElement.src);
			_oMediaElement.removeAttribute('src');
			_oMediaElement.load();
		}
	}
	return {
		Start,
		Stop,
		GetFullnessBuffer,
		GetCountSkippedFrames,
		GetPositionPlaybackBroadcast,
		ShowState,
		Reload: ReloadAndWaitFillingBuffer,
		ApplyVolume,
		AddNextSegment,
		SeekReplayTo,
		SeekReplayBy,
		TogglePause,
		SetSpeedReplay
	};
})();

const m_List = (() => {
	const INTERVAL_UPDATE_LIST_WITH_ADS = 2e3;
	const MIN_INTERVAL_UPDATE_LISTS = 500;
	class UpdateLists {
		constructor(bNoAds) {
			this._bNoAds = bNoAds;
			this._oCancelPromise = null;
			this.wipe();
		}
		wipe() {
			this.oListVariants = null;
			this.oListSegments = null;
			this.oSelectedVariant = null;
		}
		launch() {
			Check(!this._oCancelPromise);
			this._oCancelPromise = new CancelPromise();
			this._update(this._oCancelPromise, -Infinity);
		}
		halt() {
			if (this._oCancelPromise) {
				m_Log.Info(`[List] Stopping list updates ${+this._bNoAds}`);
				this._oCancelPromise.Cancel();
				this._oCancelPromise = null;
			}
		}
		saveVariantBroadcast(oVariant) {
			m_Settings.Change('sTitleVariant', oVariant.sIdentifier);
			m_Settings.Change('nBitrateVariant', oVariant.nBitrate);
		}
		selectVariantBroadcast(aoVariants) {
			const sSavedId = m_Settings.Get('sTitleVariant');
			const nSavedBitrate = m_Settings.Get('nBitrateVariant');
			let oSelectedVariant = aoVariants.find(({sIdentifier}) => sIdentifier === sSavedId);
			if (!oSelectedVariant) {
				if (sSavedId === 'chunked' || sSavedId === 'audio_only') {
					oSelectedVariant = aoVariants[0];
				} else {
					oSelectedVariant = aoVariants.find(({sIdentifier, nBitrate}) => sIdentifier !== 'audio_only' && nBitrate <= nSavedBitrate);
					if (!oSelectedVariant) {
						oSelectedVariant = aoVariants.reduceRight((oResult, oVariant) => oResult.sIdentifier === 'audio_only' ? oVariant : oResult);
					}
				}
			}
			m_Log.Info(`[List] For list ${+this._bNoAds} selected broadcast variant ${oSelectedVariant.sIdentifier}/${oSelectedVariant.nBitrate}. Saved ${sSavedId}/${nSavedBitrate}`);
			return oSelectedVariant;
		}
		_update(oCancelPromise, nVia) {
			Check(IsNum(nVia));
			if (nVia >= MIN_INTERVAL_UPDATE_LISTS || nVia === -Infinity) {
				m_Log.Info(`[List] List update ${+this._bNoAds} starts in ${m_Log.F0(nVia)}ms`);
			} else {
				m_Log.Warn(`[List] List update ${+this._bNoAds} starts in ${MIN_INTERVAL_UPDATE_LISTS}ms instead of ${m_Log.F0(nVia)}ms`);
				nVia = MIN_INTERVAL_UPDATE_LISTS;
			}
			let oPromise = Wait(oCancelPromise, nVia);
			let {oListVariants, oSelectedVariant} = this;
			if (oListVariants === null) {
				let sAbsoluteUrlListVariants;
				oPromise = oPromise.then(() => m_Twitch.GetAbsoluteUrlListVariants(oCancelPromise, false, this._bNoAds)).then(sResult => {
					sAbsoluteUrlListVariants = sResult;
					return m_Loader.Load(oCancelPromise, 'GET', sAbsoluteUrlListVariants, LOAD_LIST_VARIANTS_NOT_LONGER, null, null, `variant list ${+this._bNoAds}`, false, 'text');
				}).then(sResult => {
					m_Debug.SaveListVariants(sResult);
					oListVariants = ParseList(true, sAbsoluteUrlListVariants, sResult);
					if (oListVariants.aoVariants.length === 0) {
						throw `Variant list is empty`;
					}
				});
			}
			let nStartUpdate;
			oPromise.then(() => {
				if (oSelectedVariant === null) {
					oSelectedVariant = this.selectVariantBroadcast(oListVariants.aoVariants);
				}
				nStartUpdate = performance.now();
				return m_Loader.Load(oCancelPromise, 'GET', oSelectedVariant.sAbsoluteUrlListSegments, LOAD_LIST_SEGMENTS_NOT_LONGER, null, null, `segment list ${+this._bNoAds}`, false, 'text');
			}).then(sResult => {
				m_Debug.SaveListSegments(sResult);
				const oListSegments = ParseList(false, oSelectedVariant.sAbsoluteUrlListSegments, sResult);
				let nIntervalUpdate;
				if (this._isStaleListSegments(oListVariants, oListSegments, oSelectedVariant)) {
					m_Stats.AddedSegmentsInQueue(0, 0);
					if (oListSegments.bEndList) {
						throw 'END_LIST';
					}
					nIntervalUpdate = INTERVAL_UPDATE_LIST_WITH_ADS;
				} else {
					const bShortenedInterval = nVia === -Infinity || this.oListVariants === null;
					this.oListVariants = oListVariants;
					this.oListSegments = oListSegments;
					this.oSelectedVariant = oSelectedVariant;
					nIntervalUpdate = this._updatedListSegments(bShortenedInterval);
				}
				this._update(oCancelPromise, nStartUpdate + nIntervalUpdate - performance.now());
				m_Loader.LoadNextSegment();
			}).catch(AddHandlerExceptions(vReason => {
				if (typeof vReason == 'string') {
					this._listNotUpdated(oCancelPromise, vReason);
					m_Loader.LoadNextSegment();
				} else if (vReason === CancelPromise.REASON) {
					m_Log.Info(`[List] List update cancelled ${+this._bNoAds}`);
				} else {
					throw vReason;
				}
			}));
		}
		_isStaleListSegments(oListVariants, oListSegments, oSelectedVariant) {
			const THRESHOLD_SWAP_SESSION = 5;
			Check(this.oListVariants === null == (this.oListSegments === null));
			if (oListSegments.aoSegments.length === 0) {
				m_Log.Warn(`[List] Segment list ${+this._bNoAds} empty`);
				return true;
			}
			if (this.oListSegments === null) {
				return false;
			}
			Check(!(this.oListVariants.sIdBroadcast !== oListVariants.sIdBroadcast && this.oListVariants.nIdSession === oListVariants.nIdSession));
			if (this.oListSegments.nTargetDuration !== oListSegments.nTargetDuration) {
				m_Log.Warn(`[List] In list ${+this._bNoAds} changed target duration ${this.oListSegments.nTargetDuration} ==> ${oListSegments.nTargetDuration}`);
			}
			if (this.oSelectedVariant !== null) {
				const nDifference = oListSegments.nSequenceNumber - this.oListSegments.nSequenceNumber;
				const nStart = Math.max(-nDifference, 0);
				const nEnd = Math.min(this.oListSegments.aoSegments.length - nDifference, oListSegments.aoSegments.length);
				for (let nNew = nStart, nOld = nStart + nDifference; nNew < nEnd; nNew++, nOld++) {
					if (oListSegments.aoSegments[nNew].sUrl !== this.oListSegments.aoSegments[nOld].sUrl) {
						m_Log.Warn(`[List] In list ${+this._bNoAds} segment ${oListSegments.nSequenceNumber + nNew} address changed ${LimitLengthString(this.oListSegments.aoSegments[nOld].sUrl, 100)} ==> ${LimitLengthString(oListSegments.aoSegments[nNew].sUrl, 100)}`);
						oListSegments.bChaos = true;
						break;
					}
				}
			}
			const nDifference = this.oListSegments.nSequenceNumber + this.oListSegments.aoSegments.length - oListSegments.nSequenceNumber - oListSegments.aoSegments.length;
			if (nDifference > 0) {
				if (this.oSelectedVariant === null && nDifference <= THRESHOLD_SWAP_SESSION) {
					m_Log.Warn(`[List] While switching variant, in list ${+this._bNoAds} sequence number decreased ${this.oListSegments.nSequenceNumber} + ${this.oListSegments.aoSegments.length} ==> ${oListSegments.nSequenceNumber} + ${oListSegments.aoSegments.length}`);
					return false;
				}
				if (oListSegments.nSequenceNumber === 0 || nDifference > THRESHOLD_SWAP_SESSION) {
					m_Log.Warn(`[List] Changing SessionId: in list ${+this._bNoAds} sequence number decreased ${this.oListSegments.nSequenceNumber} + ${this.oListSegments.aoSegments.length} ==> ${oListSegments.nSequenceNumber} + ${oListSegments.aoSegments.length}`);
					oListVariants.nIdSession = _nIdSession++;
					return false;
				}
				m_Log.Warn(`[List] Got a stale list ${+this._bNoAds}: sequence number ${this.oListSegments.nSequenceNumber} + ${this.oListSegments.aoSegments.length} ==> ${oListSegments.nSequenceNumber} + ${oListSegments.aoSegments.length}`);
				return true;
			}
			if (this.oListSegments.nSequenceNumber > oListSegments.nSequenceNumber) {
				m_Log.Warn(`[List] In list ${+this._bNoAds} sequence number decreased ${this.oListSegments.nSequenceNumber} ==> ${oListSegments.nSequenceNumber}`);
			}
			return false;
		}
	}
	class UpdateListsWithAds extends UpdateLists {
		constructor() {
			super(false);
		}
		_updatedListSegments(bShortenedInterval) {
			const bListEndingAds = thisListEndingAds(this.oListSegments);
			m_Twitch.sendDataWatchingInAds(bListEndingAds ? this.oListSegments : null);
			if (!_bInProgressAds || !bListEndingAds) {
				bShortenedInterval = AddSegmentsInQueue(this.oListVariants, this.oListSegments, this.oSelectedVariant) || bShortenedInterval;
			}
			if (this.oListSegments.bEndList) {
				throw 'END_LIST';
			}
			setStateAds(bListEndingAds);
			return bListEndingAds ? INTERVAL_UPDATE_LIST_WITH_ADS : getIntervalUpdateListSegments(this.oListSegments, bShortenedInterval);
		}
		_listNotUpdated(oCancelPromise, sReason) {
			if (sReason === 'DENIED_IN_ACCESS') {
				m_Control.StopViewBroadcast();
				m_Notification.ShowRear();
			} else {
				m_Log[sReason === 'END_LIST' ? 'Notice' : 'Warn'](`[List] Broadcast finished. ${sReason}`);
				FinishBroadcast();
				this._update(oCancelPromise, getIntervalUpdateListVariants());
			}
		}
	}
	class UpdateListsNoAds extends UpdateLists {
		constructor() {
			super(true);
		}
		halt() {
			super.halt();
			this.wipe();
		}
		_updatedListSegments(bShortenedInterval) {
			if (thisListEndingAds(this.oListSegments)) {
				throw 'Found ads';
			}
			bShortenedInterval = AddSegmentsInQueue(this.oListVariants, this.oListSegments, this.oSelectedVariant) || bShortenedInterval;
			if (this.oListSegments.bEndList) {
				throw 'END_LIST';
			}
			return getIntervalUpdateListSegments(this.oListSegments, bShortenedInterval);
		}
		_listNotUpdated(oCancelPromise, sReason) {
			m_Log.Warn(`[List] List 1 not updated. ${sReason}`);
			this.halt();
		}
	}
	const _oListsWithAds = new UpdateListsWithAds();
	const _oListsNoAds = new UpdateListsNoAds();
	let _nState = STATE_STOPPED;
	let _bInProgressAds = false;
	let _nIntervalUpdateListVariants = -1;
	let _nIdSession = 1;
	function ParseList(bIsListVariants, sAbsoluteUrlList, sParsingList) {
		const MAX_SUPPORTED_VERSION_HLS = 7;
		if (sParsingList.includes('shelblock.proxy')) {
			m_Debug.FinishWorkAndShowMessage('J0220');
		}
		if (!sParsingList.startsWith('#EXTM3U')) {
			throw `Instead of a playlist got some garbage of length ${sParsingList.length}\n${sParsingList}`;
		}
		let nVersion = 1;
		let mapRenditionGroups, aoVariants, oNewVariant, sIdBroadcast;
		let nTargetDuration, nSequenceNumber, bEndList, cAdsSegments, sTypeAds, cRolls, nNumberRoll, nSpanRoll, sTokenAds, sIdRoll1, sIdRoll2, sIdRoll3, sIdRoll4, sIdRoll5, sIdRoll6, nNumberQuartile, aoSegments, oNewSegment;
		let bDiscontinuity, nTime;
		let sUrlInit = '';
		if (bIsListVariants) {
			mapRenditionGroups = new Map();
			aoVariants = [];
			oNewVariant = null;
			sIdBroadcast = '';
		} else {
			nTargetDuration = -1;
			nSequenceNumber = 0;
			bEndList = false;
			cAdsSegments = 0;
			sTypeAds = '';
			aoSegments = [];
			oNewSegment = null;
			bDiscontinuity = false;
			nTime = NaN;
		}
		const reTagOrUrl = /^#EXT([^:\r\n]+)(?::(.*))?$|^[^#\r\n].*$/gm;
		reTagOrUrl.lastIndex = 7;
		for (let asTagOrUrl; asTagOrUrl = reTagOrUrl.exec(sParsingList); ) {
			const [sUrl, sTitleTag = '', sValueTag = ''] = asTagOrUrl;
			try {
				switch (sTitleTag) {
				  case '':
					if (bIsListVariants) {
						Check(oNewVariant !== null);
						oNewVariant.sAbsoluteUrlListSegments = ResolveRelativeUrl(sUrl, sAbsoluteUrlList);
						aoVariants.push(oNewVariant);
						oNewVariant = null;
					} else {
						discard(oNewSegment !== null);
						oNewSegment.sUrl = ResolveRelativeUrl(sUrl, sAbsoluteUrlList);
						oNewSegment.sUrlInit = sUrlInit;
						oNewSegment.bDiscontinuity = bDiscontinuity;
						aoSegments.push(oNewSegment);
						bDiscontinuity = false;
						cAdsSegments += Boolean(oNewSegment.bAds);
						oNewSegment = null;
					}
					break;

				  case 'INF':
					{
						Check(!bIsListVariants);
						Check(nTargetDuration !== -1);
						Check(oNewSegment === null);
						oNewSegment = Object.create(null);
						const {nDuration, sNameSegment} = parseEXTINF(sValueTag);
						oNewSegment.nDuration = nDuration;
						oNewSegment.bAds = m_Twitch.isAdSegment(sNameSegment);
						if (oNewSegment.bAds) {
							nTime = NaN;
						}
						oNewSegment.nTime = nTime;
						nTime++;
						if (oNewSegment.nDuration < 0) {
							m_Log.Warn(`[List] Segment ${nSequenceNumber + aoSegments.length} negative duration ${sValueTag}`);
							oNewSegment.nDuration = 0;
						}
						if (Math.round(oNewSegment.nDuration) > nTargetDuration) {
							m_Log.Warn(`[List] Segment duration ${nSequenceNumber + aoSegments.length} exceeds target duration by ${oNewSegment.nDuration - nTargetDuration}s`);
							if (oNewSegment.nDuration > nTargetDuration * 3) {
								oNewSegment.nDuration = 0;
							}
						}
						break;
					}

				  case '-X-DISCONTINUITY':
					Check(!bIsListVariants);
					Check(!sValueTag);
					bDiscontinuity = true;
					break;

				  case '-X-PROGRAM-DATE-TIME':
					Check(!bIsListVariants);
					break;

				  case '-X-KEY':
					{
						// Only real encryption (METHOD other than NONE) is unsupported.
						Check(!bIsListVariants);
						const mapAttributes = ParseListAttributes(sValueTag);
						if (mapAttributes.get('METHOD') !== 'NONE') {
							m_Debug.FinishWorkAndShowMessage('J0219', 'J0731', m_Twitch.GetUrlChannel(true));
						}
						break;
					}

				  case '-X-MAP':
					{
						// fMP4 (CMAF) segments: remember the initialization segment for the following media segments.
						Check(!bIsListVariants);
						const mapAttributes = ParseListAttributes(sValueTag);
						Check(mapAttributes.get('URI') && !mapAttributes.has('BYTERANGE'));
						sUrlInit = ResolveRelativeUrl(mapAttributes.get('URI'), sAbsoluteUrlList);
						break;
					}

				  case '-X-BYTERANGE':
				  case '-X-GAP':
					Check(false);
					break;

				  case '-X-TARGETDURATION':
					Check(!bIsListVariants);
					Check(nTargetDuration === -1);
					nTargetDuration = ParseIntegerPositiveNum(sValueTag);
					Check(nTargetDuration > 0 && nTargetDuration < 60);
					break;

				  case '-X-MEDIA-SEQUENCE':
					Check(!bIsListVariants);
					Check(nSequenceNumber === 0);
					nSequenceNumber = ParseIntegerPositiveNum(sValueTag);
					break;

				  case '-X-ENDLIST':
					Check(!bIsListVariants);
					Check(!sValueTag);
					bEndList = true;
					break;

				  case '-X-DISCONTINUITY-SEQUENCE':
					Check(!bIsListVariants);
					break;

				  case '-X-PLAYLIST-TYPE':
				  case '-X-I-FRAMES-ONLY':
					Check(false);
					break;

				  case '-X-TWITCH-LIVE-SEQUENCE':
					Check(!bIsListVariants);
					nTime = ParseIntegerPositiveNum(sValueTag);
					break;

				  case '-X-DATERANGE':
					{
						Check(!bIsListVariants);
						const mapAttributes = ParseListAttributes(sValueTag);
						try {
							switch (mapAttributes.get('CLASS')) {
							  case 'twitch-stitched-ad':
								sTypeAds = mapAttributes.get('X-TV-TWITCH-AD-ROLL-TYPE');
								cRolls = ParseIntegerPositiveNum(mapAttributes.get('X-TV-TWITCH-AD-POD-LENGTH'));
								nNumberRoll = ParseIntegerPositiveNum(mapAttributes.get('X-TV-TWITCH-AD-POD-POSITION'));
								nSpanRoll = ParsePositiveNum(mapAttributes.get('DURATION') || '0');
								sTokenAds = mapAttributes.get('X-TV-TWITCH-AD-RADS-TOKEN') || '';
								sIdRoll1 = mapAttributes.get('X-TV-TWITCH-AD-ADVERTISER-ID') || '';
								sIdRoll2 = mapAttributes.get('X-TV-TWITCH-AD-CREATIVE-ID') || '';
								sIdRoll3 = mapAttributes.get('X-TV-TWITCH-AD-LINE-ITEM-ID') || '';
								sIdRoll4 = mapAttributes.get('X-TV-TWITCH-AD-ORDER-ID') || '';
								sIdRoll5 = mapAttributes.get('X-TV-TWITCH-AD-AD-SESSION-ID') || '';
								sIdRoll6 = mapAttributes.get('X-TV-TWITCH-AD-AD-FORMAT') || '';
								Check(sTypeAds);
							}
						} catch (vException) {
							sTypeAds = '';
							m_Log.Warn(`[List] Error parsing ads: ${sValueTag}`);
						}
						break;
					}

				  case '-X-MEDIA':
					{
						Check(bIsListVariants);
						const mapAttributes = ParseListAttributes(sValueTag);
						const sType = mapAttributes.get('TYPE');
						Check(sType);
						Check(sType !== 'VIDEO' && sType !== 'AUDIO' || !mapAttributes.has('URI'));
						if (sType === 'VIDEO') {
							const sGroup = mapAttributes.get('GROUP-ID');
							const sName = mapAttributes.get('NAME');
							Check(sGroup && sName);
							Check(!mapRenditionGroups.has(sGroup));
							mapRenditionGroups.set(sGroup, sName);
						} else {
							m_Log.Warn(`[List] Found #EXT-X-MEDIA TYPE=${sType}`);
						}
						break;
					}

				  case '-X-STREAM-INF':
					{
						Check(bIsListVariants);
						Check(oNewVariant === null);
						oNewVariant = Object.create(null);
						const mapAttributes = ParseListAttributes(sValueTag);
						oNewVariant.nBitrate = ParseIntegerPositiveNum(mapAttributes.get('BANDWIDTH'));
						Check(!mapAttributes.has('AUDIO') && !mapAttributes.has('SUBTITLES') && !mapAttributes.has('CLOSED-CAPTIONS'));
						oNewVariant.sIdentifier = mapAttributes.get('VIDEO') || '';
						break;
					}

				  case '-X-I-FRAME-STREAM-INF':
				  case '-X-SESSION-DATA':
				  case '-X-SESSION-KEY':
					Check(bIsListVariants);
					break;

				  case '-X-TWITCH-INFO':
					{
						Check(bIsListVariants);
						const mapAttributes = ParseListAttributes(sValueTag);
						const nSeconds = ParsePositiveNum(mapAttributes.get('SERVER-TIME'));
						Check(nSeconds > 1531267200 && nSeconds < 1846886400);
						const nMilliseconds = nSeconds * 1e3 + 50;
						g_nExactTime = nMilliseconds - performance.now();
						sIdBroadcast = mapAttributes.get('BROADCAST-ID');
						Check(sIdBroadcast);
						const nDesyncTime = nMilliseconds - Date.now();
						m_Log[Math.abs(nDesyncTime) > 5e3 ? 'Warn' : 'Notice'](`[List] TimeDesync=${nDesyncTime}ms BroadcastId=${sIdBroadcast}`);
						break;
					}

				  case '-X-VERSION':
					Check(nVersion === 1);
					nVersion = ParseIntegerPositiveNum(sValueTag);
					Check(nVersion >= 2 && nVersion <= MAX_SUPPORTED_VERSION_HLS);
					break;

				  case '-X-START':
					m_Log.Warn(`[List] Found #EXT-X-START=${sValueTag}`);
					break;

				  case 'M3U':
				  case '-X-DEFINE':
					Check(false);
				}
			} catch (vException) {
				if (vException instanceof Error && vException.message === 'DISCARD') {
					throw `Error parsing playlist line:\n${TranslateExceptionInString(vException)}\n${sUrl}`;
				}
			}
		}
		if (bIsListVariants) {
			Check(oNewVariant === null);
			for (let oVariant of aoVariants) {
				if (oVariant.sIdentifier) {
					Check(mapRenditionGroups.has(oVariant.sIdentifier));
					oVariant.sTitle = mapRenditionGroups.get(oVariant.sIdentifier);
				} else {
					oVariant.sIdentifier = `CoolCmd${oVariant.nBitrate}`;
					oVariant.sTitle = `${m_i18n.FormatNum(oVariant.nBitrate / 1e6, 1)} ${Text('J0114')}`;
				}
			}
			m_Log.Info(`[List] Number of variants in the list: ${aoVariants.length}`);
			return m_Twitch.sortListVariants({
				sIdBroadcast,
				nIdSession: _nIdSession++,
				aoVariants
			});
		} else {
			Check(oNewSegment === null);
			Check(nTargetDuration !== -1);
			const oListSegments = {
				nTargetDuration,
				nSequenceNumber,
				bEndList,
				bChaos: false,
				cAdsSegments,
				sTypeAds,
				cRolls,
				nNumberRoll,
				nSpanRoll,
				sTokenAds,
				sIdRoll1,
				sIdRoll2,
				sIdRoll3,
				sIdRoll4,
				sIdRoll5,
				sIdRoll6,
				aoSegments
			};
			m_Log.Info(`[List] Parsed segment list TargetDuration=${nTargetDuration} SequenceNumber=${nSequenceNumber} EndList=${bEndList} SegmentCount=${aoSegments.length} AdSegments=${cAdsSegments}`);
			if (sTypeAds) {
				m_Log.Notice(`[List] Found ads AdType=${sTypeAds} AdsToken=${sTokenAds.slice(-10)} Rolls=${cRolls} RollNumber=${nNumberRoll} RollDuration=${nSpanRoll} QuartileNumber=${nNumberQuartile} EndsWithAds=${thisListEndingAds(oListSegments)}`);
			}
			m_Stats.ParsedListSegments(oListSegments);
			return oListSegments;
		}
	}
	function discard(vCondition) {
		if (!vCondition) {
			throw new Error('DISCARD');
		}
	}
	function ParseListAttributes(sRawText) {
		const mapAttributes = new Map();
		const reAttribute = /([A-Z0-9-]+)=(?:"([^"]*)"|([^",]+))(?:,|$)/g;
		while (reAttribute.lastIndex !== sRawText.length) {
			const {lastIndex} = reAttribute;
			const asAttribute = reAttribute.exec(sRawText);
			Check(asAttribute.index === lastIndex);
			Check(!mapAttributes.has(asAttribute[1]));
			mapAttributes.set(asAttribute[1], asAttribute[3] || asAttribute[2]);
		}
		return mapAttributes;
	}
	function ParseIntegerPositiveNum(sRawText) {
		const nResult = parseFloat(sRawText);
		Check(Number.isSafeInteger(nResult) && nResult >= 0);
		return nResult;
	}
	function ParsePositiveNum(sRawText) {
		const nResult = parseFloat(sRawText);
		Check(Number.isFinite(nResult) && nResult >= 0);
		return nResult;
	}
	function ParseAnyNum(sRawText) {
		const nResult = parseFloat(sRawText);
		Check(Number.isFinite(nResult));
		return nResult;
	}
	function parseEXTINF(sRawText) {
		let nComma = sRawText.indexOf(',');
		if (nComma === -1) {
			nComma = sRawText.length;
		}
		return {
			nDuration: ParseAnyNum(sRawText.slice(0, nComma)),
			sNameSegment: sRawText.slice(nComma + 1)
		};
	}
	function thisListEndingAds(oList) {
		return oList !== null && oList.aoSegments.length !== 0 && oList.aoSegments[oList.aoSegments.length - 1].bAds;
	}
	function setStateAds(bInProgressAds) {
		if (_bInProgressAds !== bInProgressAds) {
			_bInProgressAds = bInProgressAds;
			if (bInProgressAds) {
				_oListsNoAds.launch();
				m_Event.PostEvent('list-startads');
			} else {
				_oListsNoAds.halt();
				m_Event.PostEvent('list-endads');
			}
		}
		if (!bInProgressAds) {
			m_Twitch.sendDataWatchingInAds(null);
		}
	}
	let _sAddedIdBroadcast;
	let _nAddedIdSession;
	let _sAddedIdVariant;
	let _nAddedSequenceNumber;
	let _nAddedTime;
	let _bAddDiscontinuity;
	function clearStatsAdding() {
		_sAddedIdBroadcast = '';
		_nAddedIdSession = NaN;
		_sAddedIdVariant = '';
		_nAddedSequenceNumber = -1;
		_nAddedTime = -1;
		_bAddDiscontinuity = false;
	}
	clearStatsAdding();
	function AddSegmentsInQueue(oNewVariants, oNewSegments, oSelectedVariant) {
		Check(!(_sAddedIdBroadcast !== oNewVariants.sIdBroadcast && _nAddedIdSession === oNewVariants.nIdSession));
		if (oNewSegments.bChaos) {
			_bAddDiscontinuity = true;
			m_Stats.AddedSegmentsInQueue(0, 0);
			return false;
		}
		let cSegmentsAdded = 0;
		let cSecondsAdded = 0;
		let nIndexToAddSegment = oNewSegments.aoSegments.length;
		let cAddSegments = _sAddedIdBroadcast !== oNewVariants.sIdBroadcast ? 1 : 3;
		let nAddSeconds = m_Settings.Get('nSizeBuffer');
		while (--nIndexToAddSegment > 0) {
			if (!oNewSegments.aoSegments[nIndexToAddSegment].bAds && oNewSegments.aoSegments[nIndexToAddSegment].nDuration !== 0) {
				cAddSegments--;
				nAddSeconds -= oNewSegments.aoSegments[nIndexToAddSegment].nDuration;
				if (cAddSegments <= 0 && nAddSeconds <= 0) {
					break;
				}
			}
		}
		if (_sAddedIdBroadcast !== oNewVariants.sIdBroadcast) {
			m_Log.Notice(`[List] BroadcastId changed ${_sAddedIdBroadcast} ==> ${oNewVariants.sIdBroadcast}`);
			_nAddedTime = -1;
			_bAddDiscontinuity = true;
			for (let oToAddSegment; oToAddSegment = oNewSegments.aoSegments[nIndexToAddSegment]; nIndexToAddSegment++) {
				addSegmentInQueue(oToAddSegment, oNewSegments.nSequenceNumber + nIndexToAddSegment);
			}
		} else if (_nAddedIdSession !== oNewVariants.nIdSession) {
			m_Log.Notice(`[List] SessionId changed ${_nAddedIdSession} ==> ${oNewVariants.nIdSession}`);
			_bAddDiscontinuity = true;
			for (let oToAddSegment; oToAddSegment = oNewSegments.aoSegments[nIndexToAddSegment]; nIndexToAddSegment++) {
				if (oToAddSegment.nTime > _nAddedTime) {
					addSegmentInQueue(oToAddSegment, oNewSegments.nSequenceNumber + nIndexToAddSegment);
				}
			}
		} else {
			if (_sAddedIdVariant !== oSelectedVariant.sIdentifier) {
				m_Log.Notice(`[List] VariantId changed ${_sAddedIdVariant} ==> ${oSelectedVariant.sIdentifier}`);
				_bAddDiscontinuity = true;
			}
			for (let oToAddSegment; oToAddSegment = oNewSegments.aoSegments[nIndexToAddSegment]; nIndexToAddSegment++) {
				if (oNewSegments.nSequenceNumber + nIndexToAddSegment > _nAddedSequenceNumber) {
					addSegmentInQueue(oToAddSegment, oNewSegments.nSequenceNumber + nIndexToAddSegment);
				}
			}
		}
		m_Stats.AddedSegmentsInQueue(cSegmentsAdded, cSecondsAdded);
		return cSegmentsAdded === 0;
		function addSegmentInQueue(oSegment, nSequenceNumber) {
			beginBroadcast();
			if (oSegment.bAds) {
				m_Log.Info(`[List] Not adding ad SequenceNumber=${nSequenceNumber}`);
				return;
			}
			if (oSegment.nDuration === 0) {
				m_Log.Warn(`[List] Not adding segment SequenceNumber=${nSequenceNumber} Time=${oSegment.nTime} Duration=0`);
				return;
			}
			if (_nAddedIdSession === oNewVariants.nIdSession && _nAddedSequenceNumber + 1 < nSequenceNumber) {
				m_Log.Warn(`[List] Skipped segments from ${_nAddedSequenceNumber + 1} to ${nSequenceNumber - 1}`);
				m_Stats.skippedSegments(nSequenceNumber - _nAddedSequenceNumber - 1);
				_bAddDiscontinuity = true;
			}
			const oAdded = g_aoQueue.Add(new Segment(PROCESSING_WAITING_DOWNLOAD, oSegment.sUrl, oSegment.nDuration, oSegment.bDiscontinuity || _bAddDiscontinuity));
			oAdded.sUrlInit = oSegment.sUrlInit;
			m_Log[oAdded.bDiscontinuity ? 'Notice' : 'Info'](`[List] Segment added ${oAdded.nNumber} SequenceNumber=${nSequenceNumber} Time=${oSegment.nTime} Duration=${oAdded.nDuration} Discontinuity=${oAdded.bDiscontinuity}`);
			cSegmentsAdded++;
			cSecondsAdded += oAdded.nDuration;
			_sAddedIdBroadcast = oNewVariants.sIdBroadcast;
			_nAddedIdSession = oNewVariants.nIdSession;
			_sAddedIdVariant = oSelectedVariant.sIdentifier;
			_nAddedSequenceNumber = nSequenceNumber;
			if (!Number.isNaN(oSegment.nTime)) {
				_nAddedTime = oSegment.nTime;
			}
			_bAddDiscontinuity = false;
		}
	}
	function getIntervalUpdateListSegments(oListSegments, bShortenedInterval) {
		let cSegments = 0, nDurationList = 0;
		let nAvgDurationSegment, nMinDurationSegment = Infinity, nMaxDurationSegment = -Infinity;
		for (const {bAds, nDuration} of oListSegments.aoSegments) {
			if (!bAds && nDuration > 0) {
				cSegments++;
				nDurationList += nDuration;
				nMinDurationSegment = Math.min(nMinDurationSegment, nDuration);
				nMaxDurationSegment = Math.max(nMaxDurationSegment, nDuration);
			}
		}
		if (cSegments !== 0) {
			nAvgDurationSegment = nDurationList / cSegments;
			m_Log.Info(`[List] SegmentsDuration=${m_Log.F2(nMinDurationSegment)}<${m_Log.F2(nAvgDurationSegment)}<${m_Log.F2(nMaxDurationSegment)} ListDuration=${m_Log.F1(nDurationList)} DoNotLoad=${oListSegments.aoSegments.length - cSegments}`);
		} else {
			nAvgDurationSegment = nMinDurationSegment = nMaxDurationSegment = Math.max(oListSegments.nTargetDuration / 3, 1);
			m_Log.Warn(`[List] Expected segment duration ${m_Log.F1(nAvgDurationSegment)}`);
		}
		return bShortenedInterval ? nAvgDurationSegment / 2 * 1e3 : nAvgDurationSegment * 1e3 - 16;
	}
	function getIntervalUpdateListVariants() {
		Check(_nState === STATE_FINISHING_BROADCAST);
		if (_nIntervalUpdateListVariants === -1) {
			_nIntervalUpdateListVariants = 1e3;
		} else {
			_nIntervalUpdateListVariants = Math.min(_nIntervalUpdateListVariants + 1e3, 3e4);
		}
		return _nIntervalUpdateListVariants;
	}
	function beginBroadcast() {
		if (_nState !== STATE_START_BROADCAST) {
			_nState = STATE_START_BROADCAST;
			g_aoQueue.Add(new Segment(PROCESSING_LOADED, STATE_START_BROADCAST));
			m_Event.PostEvent('list-selectedvariantbroadcast', [ _oListsWithAds.oListVariants.aoVariants, _oListsWithAds.oSelectedVariant ]);
		}
	}
	function FinishBroadcast() {
		if (_nState !== STATE_FINISHING_BROADCAST) {
			_nState = STATE_FINISHING_BROADCAST;
			_nIntervalUpdateListVariants = -1;
			g_aoQueue.Add(new Segment(PROCESSING_LOADED, STATE_FINISHING_BROADCAST));
			m_Event.PostEvent('list-selectedvariantbroadcast', [ null, null ]);
		}
		_oListsWithAds.wipe();
		setStateAds(false);
	}
	function ChangeVariantBroadcast(nSelectedVariant) {
		if (_oListsWithAds.oListVariants !== null) {
			_oListsWithAds.saveVariantBroadcast(_oListsWithAds.oListVariants.aoVariants[nSelectedVariant]);
			_oListsWithAds.oSelectedVariant = null;
			if (_nState === STATE_START_BROADCAST) {
				_oListsWithAds.halt();
				_oListsWithAds.launch();
				if (!_bInProgressAds) {
					clearStatsAdding();
					g_aoQueue.Add(new Segment(PROCESSING_LOADED, STATE_SWAP_VARIANT));
					m_Loader.LoadNextSegment();
				}
			}
		}
	}
	function Stop() {
		_nState = STATE_STOPPED;
		_oListsWithAds.halt();
		clearStatsAdding();
		setStateAds(false);
	}
	function Start() {
		Check(_nState === STATE_STOPPED);
		_oListsWithAds.launch();
	}
	return {
		Start,
		Stop,
		ChangeVariantBroadcast
	};
})();

const m_Converter = (() => {
	let _oWorkerStream = null;
	let _nLastLoaded = -1;
	function ConvertNextSegment() {
		let nRemove, cRemove = 0;
		for (let oSegment, nSegment = 0; oSegment = g_aoQueue[nSegment]; ++nSegment) {
			if (oSegment.nProcessing > PROCESSING_LOADED) {
				continue;
			}
			if (oSegment.nProcessing < PROCESSING_LOADED) {
				break;
			}
			if (_nLastLoaded !== -1 && _nLastLoaded + 1 !== oSegment.nNumber) {
				m_Log.Warn(`[Conversion] Segments not loaded between ${_nLastLoaded} and ${oSegment.nNumber}`);
				oSegment.bDiscontinuity = true;
			}
			_nLastLoaded = oSegment.nNumber;
			if (typeof oSegment.vData == 'number' && _oWorkerStream === null) {
				m_Log.Info(`[Conversion] Skipping segment ${oSegment.nNumber} State=${oSegment.vData}`);
				oSegment.nProcessing = PROCESSING_CONVERTED;
				if (oSegment.vData === STATE_START_BROADCAST) {
					CreateWorkerStream();
				}
			} else {
				if (typeof oSegment.vData == 'number') {
					m_Log.Info(`[Conversion] Sending segment ${oSegment.nNumber} State=${oSegment.vData}`);
					_oWorkerStream.postMessage(oSegment);
				} else {
					m_Debug.SaveTransportStream(oSegment);
					m_Stats.ReceivedRawSegment();
					m_Log.Info(`[Conversion] Sending segment ${oSegment.nNumber}`);
					_oWorkerStream.postMessage(oSegment, [ oSegment.vData ]);
				}
				if (++cRemove == 1) {
					nRemove = nSegment;
				}
			}
		}
		if (cRemove !== 0) {
			g_aoQueue.Remove(nRemove, cRemove);
		}
		m_Player.AddNextSegment();
	}
	const HandleCompletionConversion = AddHandlerExceptions(oEvent => {
		const aData = oEvent.data;
		Check(Array.isArray(aData));
		switch (aData[0]) {
		  case 1:
			Check(aData.length === 2 && IsObject(aData[1]));
			const oSegment = new Segment(PROCESSING_CONVERTED, aData[1].vData, aData[1].nDuration, aData[1].bDiscontinuity, aData[1].nNumber);
			m_Log.Info(`[Conversion] Segment received ${oSegment.nNumber} ConvertedIn=${m_Log.F0(oSegment.vData.nConvertedIn)}ms`);
			if (typeof oSegment.vData != 'number') {
				m_Stats.ReceivedConvertedSegment(oSegment);
				if (!oSegment.vData.hasOwnProperty('abMediaSegment')) {
					return;
				}
				m_Debug.SaveConvertedSegment(oSegment);
			}
			g_aoQueue.Add(oSegment);
			m_Player.AddNextSegment();
			return;

		  case 2:
			const asSeverity = aData[1], asRecords = aData[2];
			Check(aData.length === 3 && Array.isArray(asSeverity) && Array.isArray(asRecords) && asSeverity.length === asRecords.length);
			for (let ix = 0; ix < asSeverity.length; ++ix) {
				Check((asSeverity[ix] === 'Info' || asSeverity[ix] === 'Notice' || asSeverity[ix] === 'Warn') && typeof asRecords[ix] == 'string');
				m_Log[asSeverity[ix]](asRecords[ix]);
			}
			return;

		  case 3:
			Check(aData.length === 3 && typeof aData[1] == 'string' && typeof aData[2] == 'object');
			m_Debug.FinishWorkAndSendReport(aData[1], aData[2]);
			return;

		  case 4:
			Check(aData.length === 2 && typeof aData[1] == 'string');
			m_Debug.FinishWorkAndShowMessage(aData[1]);
			return;

		  case 5:
			Check(aData.length === 2 && aData[1].byteLength);
			m_Trash.Dump(aData[1]);
			return;

		  default:
			Check(false);
		}
	});
	function HandleErrorConversion(oEvent) {
		m_Debug.FinishWorkAndSendReport(`Event occurred ${oEvent.type} in the worker at line ${oEvent.lineno}. ${oEvent.message}`);
	}
	function CreateWorkerStream() {
		m_Log.Info('[Conversion] Creating the worker');
		_oWorkerStream = new Worker('/worker.js');
		_oWorkerStream.addEventListener('message', HandleCompletionConversion);
		_oWorkerStream.addEventListener('error', HandleErrorConversion);
		_oWorkerStream.addEventListener('messageerror', HandleErrorConversion);
	}
	function Stop() {
		_nLastLoaded = -1;
		if (_oWorkerStream) {
			m_Log.Info('[Conversion] Terminating the worker');
			_oWorkerStream.terminate();
			_oWorkerStream = null;
		}
	}
	return {
		Stop,
		ConvertNextSegment
	};
})();

const m_Loader = (() => {
	const MAX_COUNT_ATTEMPTS = 2;
	function Load(oCancelPromise, sMethod, sUrl, nNotLonger, oHeaders, vBody, sTitle, bLog, vTypeData) {
		if (g_bWorkFinished) {
			throw void 0;
		}
		Check(sMethod === 'GET' || sMethod === 'PUT' || sMethod === 'DELETE' || sMethod === 'POST');
		Check(typeof sUrl == 'string');
		Check(Number.isFinite(nNotLonger) && (nNotLonger === 0 || nNotLonger > 1e3));
		Check(vBody === null || sMethod !== 'GET' && (vBody instanceof URLSearchParams || typeof vBody == 'string' && oHeaders && IsNonEmptyString(oHeaders['Content-Type'])));
		Check(typeof oHeaders == 'object' && typeof sTitle == 'string' && typeof bLog == 'boolean');
		Check(vTypeData === 'none' || vTypeData === 'text' || vTypeData === 'json' || Number.isFinite(vTypeData));
		if (oCancelPromise && oCancelPromise.bCancelled) {
			return Promise.reject(CancelPromise.REASON);
		}
		m_Log.Info(`[Loader] ${sMethod} ${sTitle} no longer than ${m_Log.F0(nNotLonger)}ms`);
		m_Twitch.checkAvailabilityUrl(sUrl);
		const oRequest = new XMLHttpRequest();
		oRequest._sMethod = sMethod;
		oRequest._sUrl = sUrl;
		oRequest._nNotLonger = nNotLonger;
		oRequest._oHeaders = oHeaders;
		oRequest._vBody = vBody;
		oRequest._sTitle = sTitle;
		oRequest._bLog = bLog;
		oRequest._vTypeData = vTypeData;
		oRequest._cRemainingAttempts = typeof vTypeData == 'number' ? 1 : MAX_COUNT_ATTEMPTS;
		oRequest._nTimeSendingRequest = performance.now();
		oRequest._nWaitingResponse = NaN;
		oRequest.addEventListener('timeout', HandleError);
		oRequest.addEventListener('error', HandleError);
		oRequest.addEventListener('abort', HandleError);
		oRequest.addEventListener('load', HandleCompletionDownload);
		if (bLog && typeof vTypeData == 'number') {
			oRequest.addEventListener('readystatechange', HandleReceivingResponse);
		}
		return new Promise((fnResolve, fnReject) => {
			oRequest._fnResolve = fnResolve;
			oRequest._fnReject = fnReject;
			if (oCancelPromise) {
				oRequest._oCancelPromise = oCancelPromise;
				oCancelPromise.ReplaceHandler(GetHandlerCancelPromise(oRequest));
			}
			PostRequest(oRequest, false);
		});
	}
	function PostRequest(oRequest, bAgain) {
		if (oRequest._cRemainingAttempts === 0) {
			return false;
		}
		if (bAgain) {
			m_Log.Warn(`[Loader] Reloading ${oRequest._sTitle}`);
		}
		oRequest._cRemainingAttempts--;
		oRequest.open(oRequest._sMethod, oRequest._sUrl);
		oRequest.responseType = typeof oRequest._vTypeData == 'number' ? 'arraybuffer' : 'text';
		oRequest.timeout = oRequest._nNotLonger;
		if (oRequest._oHeaders) {
			for (let sHeader of Object.keys(oRequest._oHeaders)) {
				oRequest.setRequestHeader(sHeader, oRequest._oHeaders[sHeader]);
			}
		}
		if (oRequest._vBody instanceof URLSearchParams) {
			oRequest.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded; charset=UTF-8');
			oRequest.send(oRequest._vBody.toString());
		} else {
			oRequest.send(oRequest._vBody);
		}
		return true;
	}
	function GetHandlerCancelPromise(oRequest) {
		return () => {
			m_Log.Info(`[Loader] Cancelling download ${oRequest._sTitle} readyState=${oRequest.readyState}`);
			oRequest.removeEventListener('abort', HandleError);
			oRequest.abort();
			oRequest._fnReject(CancelPromise.REASON);
		};
	}
	const HandleReceivingResponse = AddHandlerExceptions(({target: oRequest}) => {
		if (oRequest.readyState >= XMLHttpRequest.HEADERS_RECEIVED) {
			oRequest.removeEventListener('readystatechange', HandleReceivingResponse);
			Check(Number.isNaN(oRequest._nWaitingResponse));
			oRequest._nWaitingResponse = Math.round(performance.now() - oRequest._nTimeSendingRequest);
		}
	});
	const HandleError = AddHandlerExceptions(({target: oRequest, type: sTypeEvent}) => {
		m_Log.Warn(`[Loader] Failed to load ${oRequest._sTitle}. Event occurred ${sTypeEvent}` + ` readyState=${oRequest.readyState}` + (oRequest._bLog && typeof oRequest._vTypeData == 'number' ? ` WaitingForResponse=${oRequest._nWaitingResponse}ms` : ``));
		if (sTypeEvent === 'abort' || !PostRequest(oRequest, true)) {
			if (oRequest.responseType === 'arraybuffer') {
				m_Stats.LoadedSegment(NaN, NaN, NaN, oRequest._nWaitingResponse);
			}
			oRequest._oCancelPromise && oRequest._oCancelPromise.ReplaceHandler(null);
			oRequest._fnReject(`Event occurred ${sTypeEvent}`);
		}
	});
	const HandleCompletionDownload = AddHandlerExceptions(({target: oRequest}) => {
		Check(oRequest.readyState === XMLHttpRequest.DONE);
		const nCode = oRequest.status;
		if (nCode >= 200 && nCode <= 299 && (oRequest._vTypeData === 'none' || oRequest.response !== null)) {
			const nDurationDownload = Math.round(performance.now() - oRequest._nTimeSendingRequest);
			oRequest._oCancelPromise && oRequest._oCancelPromise.ReplaceHandler(null);
			m_Log.Info(`[Loader] Loaded ${oRequest._sTitle} in ${nDurationDownload}ms` + (oRequest._bLog && typeof oRequest._vTypeData == 'number' ? ` WaitingForResponse=${oRequest._nWaitingResponse}ms` : ``) + (typeof oRequest._vTypeData == 'number' ? ` Ratio=${m_Log.F1(nDurationDownload / oRequest._vTypeData / 1e3)}` : ``) + (nCode === 200 ? `` : ` Code=${nCode} ${oRequest.statusText}`) + (oRequest._vTypeData === 'none' ? '' : oRequest._bLog && IsNonEmptyString(oRequest.response) ? `\n${oRequest.response}` : oRequest.responseType === 'arraybuffer' ? ` Size=${oRequest.response.byteLength}bytes` : ` Size=${oRequest.response.length}characters`));
			if (oRequest._nNotLonger !== 0) {
				m_Stats.DownloadedSomething(GetSizeResponse(oRequest));
			}
			switch (oRequest._vTypeData) {
			  case 'none':
				oRequest._fnResolve();
				break;

			  case 'text':
				oRequest._fnResolve(oRequest.response);
				break;

			  case 'json':
				try {
					oRequest._fnResolve(JSON.parse(oRequest.response));
				} catch (vException) {
					m_Log.Warn(`[Loader] Failed to parse ${oRequest._sTitle}. ${vException}`);
					oRequest._fnReject('Failed to parse JSON');
				}
				break;

			  default:
				m_Stats.LoadedSegment(oRequest.response.byteLength, oRequest._vTypeData, nDurationDownload, oRequest._nWaitingResponse);
				oRequest._fnResolve(oRequest.response);
			}
		} else {
			m_Log.Warn(`[Loader] Failed to load ${oRequest._sTitle}. ${CODE_RESPONSE + nCode} ${oRequest.statusText}` + (oRequest._bLog && typeof oRequest._vTypeData == 'number' ? ` WaitingForResponse=${oRequest._nWaitingResponse}ms` : ``) + (IsNonEmptyString(oRequest.response) ? `\n${oRequest.response}` : oRequest.response === null ? ' response=null' : oRequest.responseType === 'arraybuffer' ? ` Size=${oRequest.response.byteLength}bytes` : ` Size=${oRequest.response.length}characters`));
			if (nCode >= 400 && nCode <= 499 || oRequest.response === null || !PostRequest(oRequest, true)) {
				if (oRequest.responseType === 'arraybuffer') {
					m_Stats.LoadedSegment(NaN, NaN, NaN, oRequest._nWaitingResponse);
				}
				oRequest._oCancelPromise && oRequest._oCancelPromise.ReplaceHandler(null);
				oRequest._fnReject(CODE_RESPONSE + nCode);
			}
		}
	});
	function GetSizeResponse(oRequest) {
		let cbSizeHeaders = 17 + oRequest.statusText.length + oRequest.getAllResponseHeaders().length;
		if (IsHTTP2(oRequest)) {
			cbSizeHeaders = Math.round(cbSizeHeaders * .5);
		}
		let cbSizeBody;
		let sHeader = oRequest.getResponseHeader('Content-Length');
		if (sHeader) {
			cbSizeBody = Number.parseInt(sHeader, 10);
		} else if (oRequest.responseType === 'arraybuffer') {
			cbSizeBody = oRequest.response.byteLength;
		} else {
			cbSizeBody = oRequest.response.length;
			sHeader = oRequest.getResponseHeader('Content-Encoding');
			if (sHeader && sHeader !== 'identity') {
				cbSizeBody = Math.round(cbSizeBody * .35);
			}
		}
		return cbSizeHeaders + cbSizeBody;
	}
	function IsHTTP2(oRequest) {
		return oRequest.getResponseHeader('X-Firefox-Spdy') === 'h2';
	}
	function LoadNextSegment() {
		let num = g_aoQueue.length - 1;
		if (num >= 0 && g_aoQueue[num].vData === STATE_SWAP_VARIANT && g_aoQueue[num].nProcessing === PROCESSING_LOADED) {
			g_aoQueue.ShowState();
			while (--num >= 0 && g_aoQueue[num].nProcessing <= PROCESSING_LOADED) {
				if (typeof g_aoQueue[num].vData != 'number') {
					g_aoQueue.Remove(num);
				}
			}
			g_aoQueue.ShowState();
		} else {
			let cConcurrentDownloads = m_Settings.Get('cConcurrentDownloads');
			let nDurationAllDownloads = 0;
			for (let oSegment of g_aoQueue) {
				if (oSegment.nProcessing <= PROCESSING_LOADED) {
					nDurationAllDownloads += oSegment.nDuration;
					if (oSegment.nProcessing <= PROCESSING_LOADING) {
						--cConcurrentDownloads;
						if (oSegment.nProcessing === PROCESSING_WAITING_DOWNLOAD && cConcurrentDownloads >= 0) {
							LoadSegment(oSegment);
						}
					}
				}
			}
			const nOverflowQueue = m_Settings.Get('nMaxSizeBuffer') + m_Settings.Get('nStretchBuffer');
			if (nDurationAllDownloads > nOverflowQueue) {
				m_Log.Warn(`[Loader] Duration of all downloads in the queue ${m_Log.F1(nDurationAllDownloads)}s > ${m_Log.F1(nOverflowQueue)}s`);
				HandleFailedDownloadSegment(null);
				LoadNextSegment();
				return;
			}
		}
		m_Converter.ConvertNextSegment();
	}
	// fMP4 initialization segments (#EXT-X-MAP), cached by URL: address -> Promise<ArrayBuffer>.
	const _mapSegmentsInit = new Map();
	const MAX_SEGMENTS_INIT = 8;
	function LoadSegmentInit(sUrl) {
		let oPromise = _mapSegmentsInit.get(sUrl);
		if (!oPromise) {
			oPromise = Load(null, 'GET', sUrl, 1e4, null, null, 'init segment', false, 1);
			oPromise.catch(() => {
				_mapSegmentsInit.delete(sUrl);
			});
			_mapSegmentsInit.set(sUrl, oPromise);
			if (_mapSegmentsInit.size > MAX_SEGMENTS_INIT) {
				_mapSegmentsInit.delete(_mapSegmentsInit.keys().next().value);
			}
		}
		return oPromise;
	}
	function LoadSegment(oSegment) {
		const sUrl = oSegment.vData;
		oSegment.vData = new CancelPromise();
		oSegment.nProcessing = PROCESSING_LOADING;
		Promise.all([
			Load(oSegment.vData, 'GET', sUrl, LoadSegmentNotLonger(oSegment), null, null, `segment ${oSegment.nNumber}`, m_Stats.WindowOpen(), oSegment.nDuration),
			oSegment.sUrlInit ? LoadSegmentInit(oSegment.sUrlInit) : null
		]).then(([bufData, bufInit]) => {
			Check(g_aoQueue.includes(oSegment));
			if (bufInit) {
				// A copy: the cached buffer must stay usable for the next segments.
				oSegment.bufInit = bufInit.slice(0);
			}
			oSegment.vData = bufData;
			oSegment.nProcessing = PROCESSING_LOADED;
			LoadNextSegment();
		}).catch(AddHandlerExceptions(vReason => {
			if (typeof vReason == 'string' && oSegment.nProcessing === PROCESSING_LOADING) {
				Check(g_aoQueue.includes(oSegment));
				HandleFailedDownloadSegment(vReason.sReason === CODE_RESPONSE + 404 || vReason.sReason === CODE_RESPONSE + 410 ? null : oSegment);
				Check(!g_aoQueue.includes(oSegment));
				LoadNextSegment();
			} else if (vReason === CancelPromise.REASON) {
				m_Log.Info(`[Loader] Segment download cancelled ${oSegment.nNumber}`);
				Check(!g_aoQueue.includes(oSegment));
			} else {
				throw vReason;
			}
		}));
	}
	function LoadSegmentNotLonger(oSegment) {
		const nVariable = oSegment.nDuration * m_Settings.Get('cConcurrentDownloads') * 1.15;
		const nConstant = 8;
		return (nVariable + nConstant) * 1e3;
	}
	function HandleFailedDownloadSegment(oNotLoadedSegment) {
		g_aoQueue.ShowState();
		const cInQueue = g_aoQueue.length;
		if (oNotLoadedSegment) {
			g_aoQueue.Remove(oNotLoadedSegment);
		} else {
			let nSizeBuffer = m_Settings.Get('nSizeBuffer');
			for (let oSegment, ix = cInQueue; oSegment = g_aoQueue[--ix]; ) {
				if (oSegment.nProcessing === PROCESSING_WAITING_DOWNLOAD) {
					if (nSizeBuffer > 0) {
						nSizeBuffer -= oSegment.nDuration;
					} else {
						g_aoQueue.Remove(ix);
					}
				} else if (oSegment.nProcessing === PROCESSING_LOADING) {
					g_aoQueue.Remove(ix);
				}
			}
		}
		g_aoQueue.ShowState();
		m_Stats.SegmentsNotLoaded(cInQueue - g_aoQueue.length);
	}
	const handleChangeNetwork = AddHandlerExceptions(oEvent => {
		m_Log.Warn(`[Loader] Event ${oEvent.type} navigator.onLine=${navigator.onLine} connection.type=${navigator.connection && navigator.connection.type}`);
	});
	if (navigator.connection) {
		navigator.connection.addEventListener('onchange' in navigator.connection ? 'change' : 'typechange', handleChangeNetwork);
	} else {
		window.addEventListener('online', handleChangeNetwork);
		window.addEventListener('offline', handleChangeNetwork);
	}
	if (!navigator.onLine) {
		m_Log.Warn('[Loader] navigator.onLine=false');
	}
	return {
		Load,
		LoadNextSegment
	};
})();

const m_Twitch = (() => {
	const LOAD_GQL_NOT_LONGER = 3e4;
	const INTERVAL_UPDATE_METADATA_BROADCAST = 6e4;
	const INTERVAL_WATCHING_IN_VIEW = 6e4;
	let _sCodeChannel = '';
	let _sIdChannel = '';
	let _sIdBroadcast = '';
	let _sUrlRecords = '';
	let _sIdDevice = '';
	let _sIdViewer = '';
	let _sCodeViewer = '';
	let _sTokenViewer = '';
	let _sNameViewer = '';
	let _sTokenGql = '';
	let _nTokenGqlExpiresAfter = 0;
	let _playSessionId = '';
	let _sIdGame = '';
	let _sNameGame = '';
	let _oCancelUpdateMetadata = null;
	let _nTimerWatchingInView = 0;
	function GetUrlChannel(bNotRedirect) {
		return bNotRedirect ? `https://www.twitch.tv/${encodeURIComponent(_sCodeChannel)}?${URL_NOT_REDIRECT}` : `https://www.twitch.tv/${encodeURIComponent(_sCodeChannel)}`;
	}
	function GetUrlPanelChat(sCodeChannel = _sCodeChannel) {
		if (m_Settings.Get('bFullFeaturedChat')) {
			return `https://www.twitch.tv/popout/${encodeURIComponent(sCodeChannel)}/chat?no-mobile-redirect=true&popout=`;
		}
		return `https://www.twitch.tv/embed/${encodeURIComponent(sCodeChannel)}/chat?${m_Settings.Get('bDimChat') ? 'darkpopout&' : ''}parent=localhost`;
	}
	function GetUrlRecords(sIdRecords) {
		Check(IsNonEmptyString(sIdRecords));
		return `https://www.twitch.tv/videos/${encodeURIComponent(sIdRecords)}`;
	}
	function getUrlCategory(sNameCategory) {
		Check(IsNonEmptyString(sNameCategory));
		return `https://www.twitch.tv/directory/category/${encodeURIComponent(sNameCategory)}`;
	}
	function getUrlTeam(sNameTeam) {
		Check(IsNonEmptyString(sNameTeam));
		return `https://www.twitch.tv/team/${encodeURIComponent(sNameTeam)}`;
	}
	function checkAvailabilityUrl(sUrl) {
		if (!/^https?:\/\/(?:[^/]+\.)?(?:twitch\.tv|twitchcdn\.net|ttvnw\.net|jtvnw\.net|live-video\.net|akamaized\.net|cloudfront\.net)\//.test(sUrl)) {
			throw new Error(`Unknown address: ${sUrl}`);
		}
	}
	function createUniqueIdentifier(cLength) {
		Check(Number.isInteger(cLength) && cLength > 0);
		const sAlphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
		let sResult = '';
		while (sResult.length !== cLength) {
			sResult += sAlphabet[Math.floor(Math.random() * sAlphabet.length)];
		}
		return sResult;
	}
	getTokenGql._oPromise = null;
	getTokenGql.fnChangedTokenGql = null;
	function getTokenGql() {
		const WAIT_RECEIVING_TOKEN = 3e4;
		if (getTokenGql._oPromise === null) {
			getTokenGql._oPromise = new Promise((fnResolve, fnReject) => {
				m_Log.Notice('[Twitch] Inserting frame to intercept the GQL token');
				const elemIframe = document.createElement('iframe');
				elemIframe.src = 'https://www.twitch.tv/popout/';
				elemIframe.id = 'tokengql';
				elemIframe.hidden = true;
				Check(!document.getElementById(elemIframe.id));
				document.body.appendChild(elemIframe);
				const nTimer = setTimeout(AddHandlerExceptions(() => {
					m_Log.Warn('[Twitch] Timed out getting the GQL token');
					elemIframe.remove();
					getTokenGql._oPromise = getTokenGql.fnChangedTokenGql = null;
					fnReject('DENIED_IN_ACCESS');
				}), WAIT_RECEIVING_TOKEN);
				getTokenGql.fnChangedTokenGql = (() => {
					if (_sTokenGql !== '') {
						clearTimeout(nTimer);
						elemIframe.remove();
						getTokenGql._oPromise = getTokenGql.fnChangedTokenGql = null;
						fnResolve(_sTokenGql);
					}
				});
			});
		}
		return getTokenGql._oPromise;
	}
	function sendRequestGql(oCancelPromise, sRequest, oVariables, bPostTokenViewer, bPostTokenGql, bRepeatRequest, sTitleDownload, nLoadNotLonger = LOAD_GQL_NOT_LONGER) {
		const REPEAT_REQUEST_VIA = 5e3;
		Check(IsNonEmptyString(_sIdDevice));
		if (oVariables !== null) {
			sRequest = createBodyRequestGql(sRequest, oVariables);
		}
		const oHeadersRequest = {
			'Accept-Language': 'en-US',
			'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
			'Content-Type': 'text/plain; charset=UTF-8',
			'X-Device-ID': _sIdDevice
		};
		if (bPostTokenViewer && _sTokenViewer) {
			oHeadersRequest.Authorization = `OAuth ${_sTokenViewer}`;
		}
		let bFreshToken = false;
		let oPromise;
		if (bPostTokenGql) {
			if (_sTokenGql !== '' && _nTokenGqlExpiresAfter > Date.now()) {
				m_Log.Info(`[Twitch] Token GQL expires in ${m_Log.F0((_nTokenGqlExpiresAfter - Date.now()) / 1e3)}s`);
				oHeadersRequest['Client-Integrity'] = _sTokenGql;
				oPromise = Promise.resolve();
			} else {
				bFreshToken = true;
				oPromise = getTokenGql().then(sToken => {
					oHeadersRequest['Client-Integrity'] = sToken;
				});
			}
		} else {
			oPromise = Promise.resolve();
		}
		return oPromise.then(() => m_Loader.Load(oCancelPromise, 'POST', 'https://gql.twitch.tv/gql', nLoadNotLonger, oHeadersRequest, sRequest, sTitleDownload, true, 'json')).then(oResult => {
			if (!oResult.errors) {
				return oResult;
			}
			let oPromise;
			if (oResult.errors.some(({message}) => message === 'failed integrity check')) {
				m_Log.Warn('[Twitch] The server did not like the GQL token');
				if (oHeadersRequest['Client-Integrity'] === _sTokenGql && _sTokenGql !== '') {
					clearTokenGql();
				}
				if (!bPostTokenGql || bFreshToken) {
					throw 'DENIED_IN_ACCESS';
				}
				if (oHeadersRequest['Client-Integrity'] !== _sTokenGql && _sTokenGql !== '') {
					oHeadersRequest['Client-Integrity'] = _sTokenGql;
					oPromise = Promise.resolve();
				} else {
					oPromise = getTokenGql().then(sToken => {
						oHeadersRequest['Client-Integrity'] = sToken;
					});
				}
			} else if (oResult.errors.some(({message}) => message === 'service timeout')) {
				if (!bRepeatRequest) {
					m_Log.Warn('[Twitch] GQL server busy');
					return oResult;
				}
				const retryVia = REPEAT_REQUEST_VIA + REPEAT_REQUEST_VIA / 2 * Math.random();
				m_Log.Warn(`[Twitch] GQL server busy. The request will be resent in ${retryVia.toFixed()}ms`);
				oPromise = Wait(oCancelPromise, retryVia);
			} else {
				m_Log.Warn('[Twitch] The GQL response has unknown errors');
				return oResult;
			}
			return oPromise.then(() => m_Loader.Load(oCancelPromise, 'POST', 'https://gql.twitch.tv/gql', nLoadNotLonger, oHeadersRequest, sRequest, sTitleDownload, true, 'json')).then(oResult => {
				if (oResult.errors) {
					if (oResult.errors.some(({message}) => message === 'failed integrity check')) {
						m_Log.Warn('[Twitch] The server did not like the GQL token');
						if (oHeadersRequest['Client-Integrity'] === _sTokenGql && _sTokenGql !== '') {
							clearTokenGql();
						}
						throw 'DENIED_IN_ACCESS';
					}
					m_Log.Warn(oResult.errors.some(({message}) => message === 'service timeout') ? '[Twitch] GQL server busy' : '[Twitch] The GQL response has unknown errors');
				}
				return oResult;
			});
		});
	}
	function ChangeSubscriptionViewerByChannel(nSubscription) {
		Check(_sIdChannel && _sIdViewer && _sTokenViewer);
		Check(_sIdChannel !== _sIdViewer);
		switch (nSubscription) {
		  case SUBSCRIPTION_UNSTYLED:
			notMonitorChannel();
			break;

		  case SUBSCRIPTION_NOT_NOTIFY:
		  case SUBSCRIPTION_NOTIFY:
			monitorChannel(nSubscription);
			break;

		  default:
			Check(false);
		}
	}
	function notMonitorChannel() {
		sendRequestGql(null, `mutation($input: UnfollowUserInput!) {\n\t\t\t\tunfollowUser(input: $input) {\n\t\t\t\t\t__typename\n\t\t\t\t}\n\t\t\t}`, {
			input: {
				targetID: _sIdChannel
			}
		}, true, true, true, 'unfollow channel').then(oResult => {
			if (oResult.errors || !oResult.data || !oResult.data.unfollowUser) {
				throw 'The server could not perform the operation';
			}
			m_Event.PostEvent('twitch-receivedmetadataviewer', {
				nSubscription: SUBSCRIPTION_UNSTYLED
			});
		}).catch(vReason => {
			if (typeof vReason == 'string') {
				m_Log.Warn(`[Twitch] Failed to unfollow the channel. ${vReason}`);
				m_Notification.ShowRear();
				m_Event.PostEvent('twitch-receivedmetadataviewer', {
					nSubscription: SUBSCRIPTION_UNAVAILABLE
				});
			} else {
				m_Debug.CaughtException(vReason);
			}
		});
	}
	function monitorChannel(nSubscription) {
		sendRequestGql(null, `mutation($input: FollowUserInput!) {
				followUser(input: $input) {
					error {
						code
					}
					follow {
						user {
							id
						}
					}
				}
			}`, {
			input: {
				disableNotifications: nSubscription === SUBSCRIPTION_NOT_NOTIFY,
				targetID: _sIdChannel
			}
		}, true, true, true, 'follow channel').then(oResult => {
			if (oResult.errors || !oResult.data || !oResult.data.followUser || !oResult.data.followUser.follow || !oResult.data.followUser.follow.user || oResult.data.followUser.error) {
				throw 'The server could not perform the operation';
			}
			m_Event.PostEvent('twitch-receivedmetadataviewer', {
				nSubscription
			});
		}).catch(vReason => {
			if (typeof vReason == 'string') {
				m_Log.Warn(`[Twitch] Failed to follow the channel. ${vReason}`);
				m_Notification.ShowRear();
				m_Event.PostEvent('twitch-receivedmetadataviewer', {
					nSubscription: SUBSCRIPTION_UNAVAILABLE
				});
			} else {
				m_Debug.CaughtException(vReason);
			}
		});
	}
	function isAdSegment(sNameSegment) {
		return sNameSegment !== '' && sNameSegment !== 'live';
	}
	let _oShouldSend = null;
	function sendDataWatchingInAds(oListSegments) {
		if (_oShouldSend !== null && (oListSegments === null || _oShouldSend.sTokenAds !== oListSegments.sTokenAds)) {
			sendViewAdBlock(_oShouldSend);
			_oShouldSend = null;
		}
		if (_oShouldSend === null && oListSegments !== null && oListSegments.sTypeAds) {
			_oShouldSend = oListSegments;
		}
	}
	function sendViewAdBlock(oListSegments) {
		Wait(null, 3e3).then(() => {
			return sendRequestGql(null, mergeRequestsGql([ createEventAds('video_ad_impression', oListSegments), createEventAds('video_ad_quartile_complete', oListSegments, 1), createEventAds('video_ad_quartile_complete', oListSegments, 2), createEventAds('video_ad_quartile_complete', oListSegments, 3), createEventAds('video_ad_quartile_complete', oListSegments, 4), createEventAds('video_ad_pod_complete', oListSegments) ]), null, true, false, false, `${oListSegments.sTypeAds} ${oListSegments.sTokenAds.slice(-10)}`);
		}).then(aoResults => {
			for (const oResult of aoResults) {
				if (oResult.errors || !oResult.data || !oResult.data.recordAdEvent || oResult.data.recordAdEvent.error) {
					throw `The server could not perform the operation: ${m_Log.O(oResult)}`;
				}
			}
		}).catch(vReason => {
			if (typeof vReason == 'string') {
				m_Log.Warn(`[Twitch] Failed to send ad tracking data. ${vReason}`);
			} else {
				m_Debug.CaughtException(vReason);
			}
		});
	}
	function createEventAds(sNameEvent, oListSegments, nNumberQuartile) {
		const oDetails = {
			stitched: true,
			player_mute: true,
			player_volume: .5,
			visible: true,
			roll_type: oListSegments.sTypeAds.toLowerCase()
		};
		switch (sNameEvent) {
		  case 'video_ad_quartile_complete':
			oDetails.quartile = nNumberQuartile;

		  case 'video_ad_impression':
			oDetails.total_ads = oListSegments.cRolls;
			oDetails.ad_position = oListSegments.nNumberRoll + 1;
			oDetails.duration = Math.round(oListSegments.nSpanRoll);
			oDetails.ad_id = oListSegments.sIdRoll1;
			oDetails.creative_id = oListSegments.sIdRoll2;
			oDetails.line_item_id = oListSegments.sIdRoll3;
			oDetails.order_id = oListSegments.sIdRoll4;
			break;

		  case 'video_ad_pod_complete':
			oDetails.ad_session_id = oListSegments.sIdRoll5;
			oDetails.format_name = oListSegments.sIdRoll6;
			break;

		  default:
			Check(false);
		}
		return createBodyRequestGql(`mutation($input: RecordAdEventInput!) {
				recordAdEvent(input: $input) {
					error {
						code
					}
				}
			}`, {
			input: {
				eventName: sNameEvent,
				eventPayload: JSON.stringify(oDetails),
				radToken: oListSegments.sTokenAds
			}
		});
	}
	GetAbsoluteUrlListVariants._nExpiresAfter = -1;
	GetAbsoluteUrlListVariants._sUrl = '';
	function GetAbsoluteUrlListVariants(oCancelPromise, bWithoutHttps, bNoAds) {
		const TOKEN_EXPIRES_VIA = 15 * 60 * 1e3;
		if (!bNoAds) {
			const nExpiresVia = GetAbsoluteUrlListVariants._nExpiresAfter - performance.now();
			if (nExpiresVia > 0) {
				m_Log.Info(`[Twitch] Time left until the broadcast token expires ${m_Log.F0(nExpiresVia / 1e3)}s`);
				return Promise.resolve(`${GetAbsoluteUrlListVariants._sUrl}&p=${Math.floor(Math.random() * 9999999)}`);
			}
		}
		return sendRequestGql(oCancelPromise, `query(
				$login: String!
				$playerType: String!
				$disableHTTPS: Boolean!
			) {
				streamPlaybackAccessToken(
					channelName: $login
					params: {
						disableHTTPS: $disableHTTPS
						playerType: $playerType
						platform: "web"
						playerBackend: "mediaplayer"
					}
				) {
					value
					signature
				}
			}`, {
			login: _sCodeChannel,
			playerType: bNoAds ? 'picture-by-picture' : 'site',
			disableHTTPS: bWithoutHttps
		}, true, false, true, `broadcast token ${+bNoAds}`).then(oResult => {
			const sToken = chain(oResult.data, 'streamPlaybackAccessToken', 'value');
			const sSignature = chain(oResult.data, 'streamPlaybackAccessToken', 'signature');
			m_Debug.saveTokenBroadcast(`IdDevice=${_sIdDevice} ViewerToken=${Boolean(_sTokenViewer)}\n${sToken}`, bNoAds);
			if (!IsNonEmptyString(sToken) || !IsNonEmptyString(sSignature)) {
				if (oResult.errors) {
					throw 'The server could not perform the operation';
				}
				m_Debug.FinishWorkAndShowMessage('J0203');
			}
			const oToken = JSON.parse(sToken);
			Check(oToken.channel === _sCodeChannel);
			if (oToken.ci_gb) {
				m_Debug.FinishWorkAndShowMessage('J0217');
			}
			if (_sIdChannel === '') {
				Check(oToken.channel_id);
				_sIdChannel = String(oToken.channel_id);
				setTimeout(AddHandlerExceptions(updateMetadataViewerAndChannel));
			} else {
				Check(_sIdChannel === String(oToken.channel_id));
			}
			let sUrl = `${bWithoutHttps ? 'http' : 'https'}://usher.ttvnw.net/api/channel/hls/${encodeURIComponent(_sCodeChannel)}.m3u8` + '?allow_audio_only=true' + '&allow_source=true' + '&cdm=wv' + '&platform=web' + '&player_backend=mediaplayer' + '&reassignments_supported=true' + '&supported_codecs=' + getSupportedCodecs() + '&transcode_mode=cbr_v1' + `&token=${encodeURIComponent(sToken)}` + `&sig=${encodeURIComponent(sSignature)}`;
			if (!bNoAds) {
				_playSessionId = createUniqueIdentifier(32);
				sUrl += `&play_session_id=${_playSessionId}`;
				GetAbsoluteUrlListVariants._sUrl = sUrl;
				GetAbsoluteUrlListVariants._nExpiresAfter = performance.now() + TOKEN_EXPIRES_VIA;
			}
			return sUrl;
		});
	}
	function getSupportedCodecs() {
		// Ask Twitch for AV1/HEVC (used for 1440p and Enhanced Broadcasting) only if this browser can play them through MSE.
		if (!getSupportedCodecs._sCodecs) {
			const asCodecs = [];
			const bSupported = sCodec => {
				try {
					return MediaSource.isTypeSupported(`video/mp4;codecs="${sCodec}"`);
				} catch (vException) {
					return false;
				}
			};
			if (bSupported('av01.0.08M.08')) {
				asCodecs.push('av1');
			}
			if (bSupported('hvc1.1.6.L120.90') || bSupported('hev1.1.6.L120.90')) {
				asCodecs.push('h265');
			}
			asCodecs.push('h264');
			getSupportedCodecs._sCodecs = asCodecs.join(',');
			m_Log.Notice(`[Twitch] Supported codecs: ${getSupportedCodecs._sCodecs}`);
		}
		return getSupportedCodecs._sCodecs;
	}
	function clearTokenGql() {
		_sTokenGql = '';
		removeCookie('tw5~gqltoken', 'https://www.twitch.tv/tw5~storage/').catch(m_Debug.CaughtException);
	}
	function getUniqueIdentifierDevice() {
		return '0000000000000000' + (m_Settings.Get('nRandomNum') || .1).toFixed(16).slice(2);
	}
	function parseCookieAuth(sCookie) {
		if (sCookie) {
			try {
				const obj = JSON.parse(decodeURIComponent(sCookie));
				Check(IsObject(obj) && IsNonEmptyString(obj.id) && IsNonEmptyString(obj.login) && IsNonEmptyString(obj.authToken));
				return obj;
			} catch (_) {}
			m_Log.Warn(`[Twitch] Failed to parse the auth cookie: ${sCookie}`);
		}
		return {
			id: '',
			login: '',
			authToken: '',
			displayName: ''
		};
	}
	function parseCookieTokenGql(sCookie) {
		if (sCookie) {
			try {
				const obj = JSON.parse(decodeURIComponent(sCookie));
				Check(IsNonEmptyString(obj.sToken) && Number.isSafeInteger(obj.nExpiresAfter));
				return [ obj.sToken, obj.nExpiresAfter ];
			} catch (_) {
				m_Log.Warn(`[Twitch] Failed to parse the GQL token cookie: ${sCookie}`);
			}
		}
		return [ '', 0 ];
	}
	function parseCookie(nAction, {name, domain, path, value}) {
		if (nAction === 3 || typeof value != 'string') {
			value = '';
		}
		switch (name) {
		  case 'twilight-user':
			if (domain === '.twitch.tv' && path === '/') {
				const {id, login, authToken, displayName} = parseCookieAuth(value);
				if (nAction !== 1 && (_sIdViewer !== id || _sCodeViewer !== login || _sTokenViewer !== authToken)) {
					m_Debug.FinishWorkAndShowMessage('J0222');
				}
				_sIdViewer = id;
				_sCodeViewer = login;
				_sTokenViewer = authToken;
				_sNameViewer = IsNonEmptyString(displayName) ? displayName : login;
			}
			break;

		  case 'unique_id':
			if (domain === '.twitch.tv' && path === '/' && nAction === 1 && _sIdDevice === '') {
				_sIdDevice = value;
			}
			break;

		  case 'tw5~gqltoken':
			if (domain === 'www.twitch.tv' && path === '/tw5~storage/') {
				[_sTokenGql, _nTokenGqlExpiresAfter] = parseCookieTokenGql(value);
				if (getTokenGql.fnChangedTokenGql) {
					getTokenGql.fnChangedTokenGql();
				}
			}
		}
	}
	function launch(sCodeChannel) {
		Check(IsNonEmptyString(sCodeChannel));
		_sCodeChannel = sCodeChannel;
		return getAllCookies('https://www.twitch.tv/tw5~storage/').then(aoCookies => {
			for (const oCookie of aoCookies) {
				parseCookie(1, oCookie);
			}
			if (_sIdDevice === '') {
				m_Log.Warn('[Twitch] Device identifier not found');
				_sIdDevice = getUniqueIdentifierDevice();
			}
			chrome.cookies.onChanged.addListener(AddHandlerExceptions(({removed, cause, cookie}) => {
				if (!(removed && cause === 'overwrite')) {
					parseCookie(removed ? 3 : 2, cookie);
				}
			}));
		});
	}
	function updateMetadataViewerAndChannel() {
		Check(_sIdChannel);
		sendRequestGql(null, `query($login: String!, $skip: Boolean!) {
				user(login: $login) {
					broadcastSettings {
						language
					}
					createdAt
					description
					displayName
					followers {
						totalCount
					}
					id
					lastBroadcast {
						startedAt
					}
					primaryTeam {
						displayName
						name
					}
					profileImageURL(width: 70)
					self @skip(if: $skip) {
						canFollow
						follower {
							disableNotifications
						}
					}
				}
			}`, {
			login: _sCodeChannel,
			skip: _sCodeChannel === _sCodeViewer
		}, true, false, true, 'channel metadata').then(oResult => {
			if (!oResult.data) {
				throw 'No metadata in the server response';
			}
			const oUser = oResult.data.user;
			if (!oUser) {
				m_Debug.FinishWorkAndShowMessage('J0203');
			}
			Check(oUser.id === _sIdChannel);
			const sCodeLanguage = chain(oUser.broadcastSettings, 'language');
			const aoTeam = [];
			if (oUser.primaryTeam) {
				aoTeam.push({
					sUrl: getUrlTeam(oUser.primaryTeam.name),
					sName: oUser.primaryTeam.displayName || oUser.primaryTeam.name
				});
			}
			const nSubscription = !chain(oUser.self, 'canFollow') ? SUBSCRIPTION_UNAVAILABLE : !oUser.self.follower ? SUBSCRIPTION_UNSTYLED : oUser.self.follower.disableNotifications ? SUBSCRIPTION_NOT_NOTIFY : SUBSCRIPTION_NOTIFY;
			m_Event.PostEvent('twitch-receivedmetadatachannel', {
				sName: oUser.displayName || _sCodeChannel,
				sAvatar: oUser.profileImageURL || 'player.svg#svg-missingavatar',
				sDescription: oUser.description,
				sCodeLanguage: sCodeLanguage && sCodeLanguage !== 'OTHER' ? sCodeLanguage : null,
				cSubscribers: chain(oUser.followers, 'totalCount'),
				nChannelCreated: Date.parse(oUser.createdAt),
				aoTeam
			});
			m_Event.PostEvent('twitch-receivedmetadataviewer', {
				sName: _sNameViewer,
				nSubscription
			});
		}).catch(vReason => {
			if (typeof vReason == 'string') {
				m_Log.Warn(`[Twitch] Failed to get channel metadata. ${vReason}`);
				m_Event.PostEvent('twitch-receivedmetadatachannel', {
					sName: _sCodeChannel,
					sAvatar: 'player.svg#svg-missingavatar',
					sCodeLanguage: null,
					cSubscribers: null,
					nChannelCreated: null
				});
				m_Event.PostEvent('twitch-receivedmetadataviewer', {
					sName: _sNameViewer,
					nSubscription: SUBSCRIPTION_UNAVAILABLE
				});
			} else {
				m_Debug.CaughtException(vReason);
			}
		});
	}
	function UpdateMetadataBroadcast(oCancelPromise, nVia) {
		Check(_sIdChannel);
		m_Log.Info(`[Twitch] Broadcast metadata loading starts in ${m_Log.F0(nVia)}ms`);
		Wait(oCancelPromise, nVia).then(() => {
			return sendRequestGql(oCancelPromise, `query($id: ID!, $all: Boolean!) {
					user(id: $id) {
						broadcastSettings {
							game {
								id
								name
								displayName
								slug
							}
							title
						}
						login
						stream {
							archiveVideo @include(if: $all) {
								id
							}
							createdAt
							id
							type
							viewersCount
						}
					}
				}`, {
				id: _sIdChannel,
				all: _sIdBroadcast === ''
			}, false, false, true, 'broadcast metadata');
		}).then(oResult => {
			const oUser = chain(oResult.data, 'user');
			const sCodeChannel = chain(oUser, 'login');
			_sIdGame = String(chain(oUser, 'broadcastSettings', 'game', 'id') || '');
			_sNameGame = String(chain(oUser, 'broadcastSettings', 'game', 'name') || '');
			if (sCodeChannel !== _sCodeChannel && IsNonEmptyString(sCodeChannel)) {
				m_Log.Warn(`[Twitch] New channel code ${sCodeChannel}`);
				location.replace(`?channel=${encodeURIComponent(sCodeChannel)}${g_sSplitPane ? `&split=${g_sSplitPane}` : ''}`);
				return;
			}
			const oMetadata = {
				cViewers: chain(oUser, 'stream', 'viewersCount')
			};
			const sIdBroadcast = chain(oUser, 'stream', 'id');
			if (_sIdBroadcast === '' && IsNonEmptyString(sIdBroadcast)) {
				m_Log.Notice(`[Twitch] Broadcast id ${sIdBroadcast}`);
				_sIdBroadcast = sIdBroadcast;
				beginWatchingInView();
				const sIdRecords = chain(oUser, 'stream', 'archiveVideo', 'id');
				_sUrlRecords = IsNonEmptyString(sIdRecords) ? GetUrlRecords(sIdRecords) : '';
				const sTypeBroadcast = chain(oUser, 'stream', 'type');
				oMetadata.sTypeBroadcast = sTypeBroadcast === 'live' ? 'livestream' : sTypeBroadcast === 'rerun' ? 'replay' : null;
			}
			if (_sIdBroadcast === '' || _sIdBroadcast === sIdBroadcast) {
				const sTitleBroadcast = chain(oUser, 'broadcastSettings', 'title');
				if (typeof sTitleBroadcast == 'string') {
					oMetadata.sTitleBroadcast = sTitleBroadcast.trim() || Text('J0103');
				}
				oMetadata.sTitleGame = chain(oUser, 'broadcastSettings', 'game', 'displayName');
				const sUrlGame = chain(oUser, 'broadcastSettings', 'game', 'slug');
				if (sUrlGame) {
					oMetadata.sUrlGame = getUrlCategory(sUrlGame);
				}
				oMetadata.nDurationBroadcast = performance.now() + g_nExactTime - Date.parse(chain(oUser, 'stream', 'createdAt'));
			}
			m_Event.PostEvent('twitch-receivedmetadatabroadcast', oMetadata);
			UpdateMetadataBroadcast(oCancelPromise, INTERVAL_UPDATE_METADATA_BROADCAST);
		}).catch(AddHandlerExceptions(vReason => {
			if (typeof vReason == 'string') {
				m_Log.Warn(`[Twitch] Failed to load broadcast metadata. ${vReason}`);
				UpdateMetadataBroadcast(oCancelPromise, INTERVAL_UPDATE_METADATA_BROADCAST / 2);
			} else if (vReason === CancelPromise.REASON) {
				m_Log.Info('[Twitch] Broadcast metadata update cancelled');
			} else {
				throw vReason;
			}
		}));
	}
	function BeginCollectMetadataBroadcast() {
		_sIdBroadcast = _sUrlRecords = '';
		Check(!_oCancelUpdateMetadata);
		_oCancelUpdateMetadata = new CancelPromise();
		UpdateMetadataBroadcast(_oCancelUpdateMetadata, 0);
	}
	function FinishCollectMetadataBroadcast(bBroadcastFinished) {
		if (bBroadcastFinished) {
			_sIdBroadcast = '';
		}
		if (_oCancelUpdateMetadata) {
			m_Log.Info(`[Twitch] Cancelling broadcast metadata update chain BroadcastFinished=${bBroadcastFinished}`);
			_oCancelUpdateMetadata.Cancel();
			_oCancelUpdateMetadata = null;
		}
		finishWatchingInView();
	}
	function beginWatchingInView() {
		if (_sIdViewer !== '') {
			m_Log.Info('[Twitch] Starting watch tracking');
			Check(_nTimerWatchingInView === 0);
			_nTimerWatchingInView = setInterval(sendDataWatchingInView, INTERVAL_WATCHING_IN_VIEW);
			sendDataWatchingInView();
		}
	}
	function finishWatchingInView() {
		if (_nTimerWatchingInView !== 0) {
			m_Log.Info('[Twitch] Finishing watch tracking');
			clearInterval(_nTimerWatchingInView);
			_nTimerWatchingInView = 0;
		}
	}
	const sendDataWatchingInView = AddHandlerExceptions(() => {
		Check(_sIdBroadcast && _sIdChannel && _playSessionId && _sIdViewer);
		sendRequestGql(null, `mutation($input: SendSpadeEventsInput!) {
				sendSpadeEvents(input: $input) {
					statusCode
				}
			}`, {
			input: {
				repository: 'twilight',
				encoding: 'JSON',
				data: JSON.stringify([ {
					event: 'minute-watched',
					properties: Object.assign({
						broadcast_id: _sIdBroadcast,
						channel_id: _sIdChannel,
						channel: _sCodeChannel,
						hidden: document.hidden,
						live: true,
						location: 'channel',
						logged_in: true,
						muted: m_Settings.Get('bMute'),
						player: 'site',
						play_session_id: _playSessionId,
						user_id: Number(_sIdViewer) || _sIdViewer
					}, _sIdGame ? {
						game: _sNameGame,
						game_id: _sIdGame
					} : {})
				} ])
			}
		}, false, false, true, 'watch tracking', INTERVAL_WATCHING_IN_VIEW / 2).then(oResult => {
			if (chain(oResult.data, 'sendSpadeEvents', 'statusCode') !== 204) {
				throw 'The server returned an unknown code';
			}
		}).catch(vReason => {
			if (typeof vReason == 'string') {
				m_Log.Warn(`[Twitch] Failed to send watch tracking data. ${vReason}`);
			} else {
				m_Debug.CaughtException(vReason);
			}
		});
	});
	function GetUrlRecordsForCurrentPosition() {
		if (_sUrlRecords === '') {
			m_Log.Warn('[Twitch] Recording address unknown');
			return '';
		}
		const nPosition = m_Player.GetPositionPlaybackBroadcast(false);
		if (nPosition === -1) {
			m_Log.Info('[Twitch] Recording address created without playback position');
			return _sUrlRecords;
		}
		return `${_sUrlRecords}?t=${Math.floor(nPosition / 60 / 60)}h${Math.floor(nPosition / 60 % 60)}m${Math.floor(nPosition % 60)}s`;
	}
	function CreateClip() {
		const nPosition = m_Player.GetPositionPlaybackBroadcast(true);
		if (_sIdBroadcast === '' || nPosition <= 0) {
			m_Log.Warn(`[Twitch] Not enough data to create a clip BroadcastId=${_sIdBroadcast} Position=${nPosition}`);
			m_Notification.ShowRear();
		} else {
			m_Log.Notice(`[Twitch] Creating clip BroadcastId=${_sIdBroadcast} Position=${nPosition} ViewerId=${_sIdViewer}`);
			m_Notification.Show('svg-cut', false);
			OpenUrlInNewTab(`https://clips.twitch.tv/create?${new URLSearchParams({
				broadcastID: _sIdBroadcast,
				broadcasterLogin: _sCodeChannel,
				offsetSeconds: Math.ceil(nPosition)
			})}`);
		}
	}
	function GetAbsoluteUrlListSegments(sAbsoluteUrlListSegments) {
		return sAbsoluteUrlListSegments;
	}
	function sortListVariants(oListVariants) {
		oListVariants.aoVariants.sort((oVariant1, oVariant2) => {
			switch (oVariant1.sIdentifier) {
			  case 'chunked':
				return -1;

			  case 'audio_only':
				return 1;

			  default:
				return oVariant2.nBitrate - oVariant1.nBitrate;
			}
		});
		return oListVariants;
	}
	function getFollowedLive(oCancelPromise) {
		const WAIT_LIST = 25e3;
		if (!_sTokenViewer) {
			return Promise.resolve(null);
		}
		return new Promise((fnResolve, fnReject) => {
			const elIframe = document.createElement('iframe');
			let nTimer = 0;
			function finish() {
				clearTimeout(nTimer);
				window.removeEventListener('message', handleMessage);
				elIframe.remove();
			}
			const handleMessage = AddHandlerExceptions(oEvent => {
				if (oEvent.origin !== 'https://www.twitch.tv' || oEvent.source !== elIframe.contentWindow || !oEvent.data || oEvent.data.tw5followed !== true || !Array.isArray(oEvent.data.users)) {
					return;
				}
				finish();
				fnResolve(oEvent.data.users.filter(oUser => oUser && IsNonEmptyString(oUser.login)).map(oUser => ({
					sCode: oUser.login.toLowerCase(),
					sName: String(oUser.displayName || oUser.login),
					sAvatar: IsNonEmptyString(oUser.profileImageURL) && oUser.profileImageURL.startsWith('https://') ? oUser.profileImageURL : 'player.svg#svg-missingavatar',
					sTitle: String(oUser.title || ''),
					sCategory: String(oUser.game || ''),
					cViewers: Number.isFinite(oUser.viewers) ? oUser.viewers : 0
				})).sort((o1, o2) => o2.cViewers - o1.cViewers));
			});
			window.addEventListener('message', handleMessage);
			nTimer = setTimeout(AddHandlerExceptions(() => {
				finish();
				fnReject('Twitch page did not deliver the followed list in time');
			}), WAIT_LIST);
			if (oCancelPromise) {
				oCancelPromise.ReplaceHandler(() => {
					finish();
					fnReject(CancelPromise.REASON);
				});
			}
			elIframe.src = 'https://www.twitch.tv/directory/following/live?tw5followed=1';
			elIframe.className = 'followed-grabber';
			elIframe.setAttribute('aria-hidden', 'true');
			elIframe.tabIndex = -1;
			document.body.appendChild(elIframe);
		});
	}
	function getCodeChannel() {
		return _sCodeChannel;
	}
	function openChat() {
		return GetUrlPanelChat();
	}
	function closeChat() {}
	return {
		isAdSegment,
		getFollowedLive,
		getCodeChannel,
		GetUrlPanelChat,
		sendDataWatchingInAds,
		GetAbsoluteUrlListVariants,
		GetAbsoluteUrlListSegments,
		GetUrlChannel,
		checkAvailabilityUrl,
		BeginCollectMetadataBroadcast,
		FinishCollectMetadataBroadcast,
		ChangeSubscriptionViewerByChannel,
		GetUrlRecordsForCurrentPosition,
		CreateClip,
		sortListVariants,
		openChat,
		closeChat,
		launch
	};
})();

const m_Followed = (() => {
	const REFRESH_AFTER = 3e4;
	const PREFETCH_AFTER_START = 6e3;
	let _aoChannels = null;
	let _nLoadedAt = 0;
	let _oLoading = null;
	let _sError = '';
	function windowOpen() {
		return document.body.getAttribute('data-wnd-opened') === 'followed';
	}
	function showMessage(sCode, sDetail) {
		const elList = NodeById('followed-list');
		elList.textContent = '';
		for (const sText of [ Text(sCode), sDetail ]) {
			if (sText) {
				const elMsg = document.createElement('div');
				elMsg.className = 'followed-msg';
				elMsg.textContent = sText;
				elList.appendChild(elMsg);
			}
		}
	}
	function render(aoChannels) {
		const elList = NodeById('followed-list');
		const nScroll = elList.scrollTop;
		elList.textContent = '';
		NodeById('followed-count').textContent = aoChannels.length ? m_i18n.FormatNum(aoChannels.length) : '';
		if (!aoChannels.length) {
			showMessage('F0736');
			return;
		}
		const sCurrent = m_Twitch.getCodeChannel();
		const elFragment = document.createDocumentFragment();
		for (const {sCode, sName, sAvatar, sTitle, sCategory, cViewers} of aoChannels) {
			const elRow = document.createElement('div');
			elRow.className = 'followed-row';
			const elItem = document.createElement('a');
			elItem.className = sCode === sCurrent ? 'followed-item followed-current' : 'followed-item';
			elItem.href = GetUrlOurPlayer(sCode) + (g_sSplitPane ? `&split=${g_sSplitPane}` : '');
			elItem.title = sCategory ? `${sTitle}\n${sCategory}` : sTitle;
			const elAvatar = document.createElement('img');
			elAvatar.className = 'followed-avatar';
			elAvatar.decoding = 'async';
			elAvatar.src = sAvatar;
			const elInfo = document.createElement('div');
			elInfo.className = 'followed-info';
			const elName = document.createElement('div');
			elName.className = 'followed-name';
			elName.textContent = sName;
			const elCategory = document.createElement('div');
			elCategory.className = 'followed-game';
			elCategory.textContent = sCategory || sTitle;
			elInfo.append(elName, elCategory);
			const elViewers = document.createElement('div');
			elViewers.className = 'followed-viewers';
			elViewers.textContent = m_i18n.FormatNum(cViewers);
			elItem.append(elAvatar, elInfo, elViewers);
			elRow.appendChild(elItem);
			if (!g_sSplitPane && sCode !== sCurrent && sCurrent) {
				const elSplit = document.createElement('a');
				elSplit.className = 'followed-split';
				elSplit.href = GetUrlSplit(sCurrent, sCode);
				elSplit.title = Text('A0738');
				elRow.appendChild(elSplit);
			}
			elFragment.appendChild(elRow);
		}
		elList.appendChild(elFragment);
		elList.scrollTop = nScroll;
	}
	function show() {
		if (_aoChannels) {
			render(_aoChannels);
		} else if (_sError) {
			NodeById('followed-count').textContent = '';
			if (_sError === 'NOT_LOGGED_IN') {
				showMessage('F0735');
			} else {
				showMessage('F0737', _sError);
			}
		} else {
			showMessage('F0734');
		}
	}
	function load() {
		if (_oLoading) {
			return _oLoading;
		}
		_oLoading = m_Twitch.getFollowedLive(null).then(aoChannels => {
			if (aoChannels === null) {
				_aoChannels = null;
				_sError = 'NOT_LOGGED_IN';
			} else {
				_aoChannels = aoChannels;
				_sError = '';
				_nLoadedAt = Date.now();
			}
		}, vReason => {
			if (typeof vReason != 'string') {
				m_Debug.CaughtException(vReason);
			}
			m_Log.Warn(`[Twitch] Failed to load followed channels. ${vReason}`);
			if (!_aoChannels) {
				_sError = vReason;
			}
		}).then(() => {
			_oLoading = null;
			if (windowOpen()) {
				show();
			}
		});
		return _oLoading;
	}
	function loadIfStale() {
		if (!g_bWorkFinished && Date.now() - _nLoadedAt > REFRESH_AFTER) {
			load();
		}
	}
	function GetUrlSplit(sLeft, sRight) {
		return `${chrome.runtime.getURL('split.html')}?left=${encodeURIComponent(sLeft)}&right=${encodeURIComponent(sRight)}`;
	}
	if (g_sSplitPane) {
		const elExit = document.createElement('a');
		elExit.className = 'followed-exitsplit';
		elExit.target = '_top';
		elExit.textContent = Text('F0739');
		elExit.title = Text('A0740');
		elExit.href = GetUrlOurPlayer((new URLSearchParams(location.search.slice(1)).get('channel') || '').toLowerCase());
		NodeById('followed').insertBefore(elExit, NodeById('followed-list'));
		m_Event.AddHandler('twitch-receivedmetadatachannel', () => {
			elExit.href = GetUrlOurPlayer(m_Twitch.getCodeChannel());
		});
	}
	// Box at the top of the popup: open or split any channel by name or twitch.tv link.
	function parseChannel(sText) {
		let sCode = sText.trim();
		const oMatch = /(?:^|\/\/|\b)(?:www\.|m\.)?twitch\.tv\/(?:popout\/)?([^/?#\s]+)/i.exec(sCode);
		if (oMatch) {
			sCode = oMatch[1];
		}
		sCode = sCode.replace(/^@/, '').toLowerCase();
		return /^[a-z0-9_]{1,25}$/.test(sCode) ? sCode : '';
	}
	function goToChannel(bSplit) {
		const elInput = NodeById('followed-input');
		const sCode = parseChannel(elInput.value);
		const sCurrent = m_Twitch.getCodeChannel();
		if (!sCode || bSplit && (!sCurrent || sCode === sCurrent)) {
			elInput.classList.add('followed-input-invalid');
			elInput.focus();
			return;
		}
		m_Window.doClose(false);
		if (bSplit) {
			location.href = GetUrlSplit(sCurrent, sCode);
		} else {
			location.href = GetUrlOurPlayer(sCode) + (g_sSplitPane ? `&split=${g_sSplitPane}` : '');
		}
	}
	{
		const elInput = NodeById('followed-input');
		elInput.placeholder = Text('F0741');
		NodeById('followed-open').textContent = Text('F0742');
		NodeById('followed-open').title = Text(g_sSplitPane ? 'A0745' : 'A0743');
		const elSplitGo = NodeById('followed-splitgo');
		elSplitGo.title = Text('A0744');
		elSplitGo.hidden = !!g_sSplitPane;
		NodeById('followed-search').addEventListener('submit', oEvent => oEvent.preventDefault());
		NodeById('followed-open').addEventListener('click', AddHandlerExceptions(() => goToChannel(false)));
		elSplitGo.addEventListener('click', AddHandlerExceptions(() => goToChannel(true)));
		const stopKeys = AddHandlerExceptions(oEvent => {
			// Keep the player's keyboard shortcuts (space, F, M...) out of the text box, except Esc.
			if (oEvent.keyCode === 27) {
				return;
			}
			oEvent.stopPropagation();
			if (oEvent.keyCode === 13 && oEvent.type === 'keydown') {
				oEvent.preventDefault();
				// Enter: split view from the normal player, switch this pane inside split view.
				goToChannel(!g_sSplitPane);
			}
		});
		elInput.addEventListener('keydown', stopKeys);
		elInput.addEventListener('keyup', stopKeys);
		elInput.addEventListener('input', () => elInput.classList.remove('followed-input-invalid'));
	}
	m_Event.AddHandler('wnd-opened-followed', () => {
		show();
		loadIfStale();
	});
	NodeById('togglefollowed').addEventListener('mouseenter', AddHandlerExceptions(loadIfStale));
	let bPrefetchScheduled = false;
	m_Event.AddHandler('twitch-receivedmetadatachannel', () => {
		if (!bPrefetchScheduled && g_sSplitPane !== 'right') {
			bPrefetchScheduled = true;
			setTimeout(AddHandlerExceptions(loadIfStale), PREFETCH_AFTER_START);
		}
	});
	m_Event.AddHandler('control-leftclick', oEvent => {
		if (oEvent.target.classList.contains('followed-item') || oEvent.target.classList.contains('followed-split') || oEvent.target.classList.contains('followed-exitsplit')) {
			m_Window.doClose(false);
		}
	});
	return {};
})();

function FinishWork(bFast) {
	try {
		g_bWorkFinished = true;
		m_Log.Notice('[Launcher] Finishing work');
		window.stop();
		if (!bFast) {
			m_Converter.Stop();
			m_Player.Stop();
			m_Trash.Burn();
		}
		m_Log.Notice('[Launcher] Work finished');
	} catch (_) {}
}

AddHandlerExceptions(() => {
	function ThisChannelAlreadyOpen(sChannel) {
		Check(IsNonEmptyString(sChannel));
		chrome.runtime.sendMessage({
			sRequest: 'ThisChannelAlreadyOpen',
			sChannel
		}, vResponse => {
			chrome.runtime.lastError;
			if (vResponse === true) {
				m_Debug.FinishWorkAndShowMessage('J0211');
			}
		});
		chrome.runtime.onMessage.addListener(AddHandlerExceptions((oMessage, _, fnReply) => {
			if (oMessage.sRequest === 'ThisChannelAlreadyOpen') {
				m_Log.Warn(`[Launcher] Channel is open in another tab ${oMessage.sChannel}`);
				if (oMessage.sChannel === sChannel) {
					fnReply(true);
				}
			}
		}));
	}
	function HandleUnloadPage(oEvent) {
		m_Log.Notice(`[Launcher] window.on${oEvent.type}`);
		FinishWork(true);
	}
	function BeginWork() {
		Check(!g_bWorkFinished);
		m_Log.Info(`[Launcher] Start of work ${performance.now().toFixed()}ms`);
		window.addEventListener('beforeunload', HandleUnloadPage);
		m_Control.Start();
		if (m_Player.Start()) {
			m_List.Start();
		} else {
			m_Control.StopViewBroadcast();
		}
		m_Stats.Start();
	}
	if (window.top !== window && !g_sSplitPane) {
		return;
	}
	if (!navigator.userAgent.includes('Firefox/')) {
		m_Debug.FinishWorkAndShowMessage('J0204');
	}
	const sChannel = (new URLSearchParams(location.search.slice(1)).get('channel') || 'channel').toLowerCase();
	ThisChannelAlreadyOpen(sChannel);
	Promise.all([ checkPermissionsExtension(), m_Settings.Restore(), getCurrentTab() ]).then(() => {
		if (g_sSplitPane) {
			if (g_sSplitPane === 'right') {
				// Two streams with sound at once is a mess; the right pane starts muted (not saved).
				m_Settings.Change('bMute', true, true);
			}
			postToSplit({
				tw5split: 'hello',
				channel: sChannel,
				chatUrl: m_Twitch.GetUrlPanelChat(sChannel)
			});
		}
		return m_Twitch.launch(sChannel);
	}).then(BeginWork).catch(m_Debug.CaughtException);
})();