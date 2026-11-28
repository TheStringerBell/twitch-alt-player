'use strict';

const IS_CONTENT_SCRIPT = !document.currentScript;

const URL_NOT_REDIRECT = 'twitch5=0';

const LEFT_BUTTON = 0;

const AVG_BUTTON = 1;

const RIGHT_BUTTON = 2;

const PRESSED_LEFT_BUTTON = 1;

const PRESSED_RIGHT_BUTTON = 2;

const PRESSED_AVG_BUTTON = 4;

const PASSIVE_HANDLER = {
	passive: true
};

const MIN_VALUE_SETTINGS = Number.MIN_SAFE_INTEGER + 1e3;

const MAX_VALUE_SETTINGS = Number.MAX_SAFE_INTEGER - 1e3;

const AUTO_SETTING = Number.MIN_SAFE_INTEGER;

const MIN_VOLUME = 1;

const MAX_VOLUME = 100;

const STEP_INCREASE_VOLUME_KEYBOARD = 4;

const STEP_DECREASE_VOLUME_KEYBOARD = 2;

const CHAT_UNLOADED = 0;

const CHAT_HIDDEN = 1;

const CHAT_PANEL = 2;

const TOP_SIDE = 1;

const RIGHT_SIDE = 2;

const BOTTOM_SIDE = 3;

const LEFT_SIDE = 4;

const MIN_DURATION_REPLAY = 30;

const MAX_DURATION_REPLAY = 300;

const MIN_SIZE_BUFFER = 1.5;

const MAX_SIZE_BUFFER = 30;

const MIN_STRETCH_BUFFER = 9;

const MAX_STRETCH_BUFFER = 30;

const OVERFLOW_BUFFER = MAX_SIZE_BUFFER + MAX_STRETCH_BUFFER;

let g_bWorkFinished = false;

if (!NodeList.prototype[Symbol.iterator]) {
	NodeList.prototype[Symbol.iterator] = Array.prototype[Symbol.iterator];
}

if (!HTMLCollection.prototype[Symbol.iterator]) {
	HTMLCollection.prototype[Symbol.iterator] = Array.prototype[Symbol.iterator];
}

if (!IS_CONTENT_SCRIPT && !window.PointerEvent) {
	const elScript = document.createElement('script');
	elScript.src = 'pointerevent.js';
	document.currentScript.parentNode.appendChild(elScript);
}

const STUB = () => {};

function Check(vCondition) {
	if (!vCondition) {
		throw new Error('Проверка не пройдена');
	}
}

function AddHandlerExceptions(fnFunction) {
	return function() {
		if (g_bWorkFinished) {
			return;
		}
		try {
			return fnFunction.apply(this, arguments);
		} catch (vException) {
			m_Debug.CaughtException(vException);
		}
	};
}

function TranslateExceptionInString(vException) {
	return vException instanceof Error ? `${vException}\n${vException.stack}` : `[typeof ${typeof vException}] ${vException}\n${new Error().stack}`;
}

function Type(vValue) {
	return vValue === null ? 'null' : typeof vValue;
}

function IsNum(vValue) {
	return typeof vValue == 'number' && vValue == vValue;
}

function IsObject(vValue) {
	return typeof vValue == 'object' && vValue !== null;
}

function IsNonEmptyString(vValue) {
	return typeof vValue == 'string' && vValue !== '';
}

function LimitLengthString(sString, nMaxLength) {
	return sString.length <= nMaxLength ? sString : `${sString.slice(0, nMaxLength)}---8<---${sString.length - nMaxLength}`;
}

function getVersionBrowser() {
	if (!getVersionBrowser._nResult) {
		getVersionBrowser._nResult = Number(/Firefox\/(\d+)/.exec(navigator.userAgent)[1]);
	}
	return getVersionBrowser._nResult;
}

function isMobileDevice() {
	if (!isMobileDevice.hasOwnProperty('_bResult')) {
		isMobileDevice._bResult = navigator.userAgentData ? navigator.userAgentData.mobile : navigator.userAgent.includes('Android');
	}
	return isMobileDevice._bResult;
}

function NodeById(vElement) {
	const elemElement = typeof vElement == 'string' ? document.getElementById(vElement) : vElement;
	Check(elemElement.nodeType === 1);
	return elemElement;
}

function createBodyRequestGql(sRequest, oVariables) {
	Check(IsNonEmptyString(sRequest) && IsObject(oVariables));
	return `{"query":${JSON.stringify(sRequest)},"variables":${JSON.stringify(oVariables)}}`;
}

function mergeRequestsGql(asBodyRequests) {
	Check(asBodyRequests[0][0] === '{');
	return `[${asBodyRequests.join(',')}]`;
}

function GetUrlOurPlayer(sCodeChannel) {
	const sParams = '?channel=' + encodeURIComponent(sCodeChannel);
	if (IS_CONTENT_SCRIPT) {
		return sParams;
	}
	return chrome.runtime.getURL('player.html') + sParams;
}

const m_Log = (() => {
	const MAX_LENGTH_RECORDS = 1500;
	let _asLog = null;
	let _nLastRecord = -1;
	function Add(sSeverity, sRecord) {
		if (_asLog) {
			Check(typeof sSeverity == 'string' && typeof sRecord == 'string');
			sRecord = LimitLengthString(`${sSeverity} ${(performance.now() / 1e3).toFixed(3)} ${sRecord}`, MAX_LENGTH_RECORDS);
			if (++_nLastRecord === _asLog.length) {
				_nLastRecord = 0;
			}
			_asLog[_nLastRecord] = sRecord;
		}
	}
	function GetDataForReport() {
		if (!_asLog) {
			return null;
		}
		const nNextRecord = _nLastRecord + 1;
		if (nNextRecord === _asLog.length) {
			return _asLog;
		}
		if (_asLog[nNextRecord] === void 0) {
			return _asLog.slice(0, nNextRecord);
		}
		return _asLog.slice(nNextRecord).concat(_asLog.slice(0, nNextRecord));
	}
	function Info(sRecord) {
		Check(arguments.length === 1);
		Add(' ', sRecord);
	}
	function Notice(sRecord) {
		Check(arguments.length === 1);
		Add('~', sRecord);
	}
	function Warn(sRecord) {
		Check(arguments.length === 1);
		Add('@', sRecord);
	}
	function O(vObject) {
		switch (Type(vObject)) {
		  case 'object':
			return JSON.stringify(vObject);

		  case 'function':
			return `[function ${vObject.name}]`;

		  case 'symbol':
			return '[symbol]';

		  default:
			return String(vObject);
		}
	}
	function F(nPrecision) {
		return nValue => typeof nValue == 'number' ? nValue.toFixed(nPrecision) : 'NaN';
	}
	if (!IS_CONTENT_SCRIPT) {
		_asLog = new Array(1500);
		Info(`[Журнал] Журнал запущен ${performance.now().toFixed()}мс`);
	}
	return {
		Info,
		Notice,
		Warn,
		O,
		F0: F(0),
		F1: F(1),
		F2: F(2),
		F3: F(3),
		GetDataForReport
	};
})();

const m_i18n = (() => {
	const TITLE_LANGUAGES = {
		AR: 'العربية',
		ASE: 'American Sign Language',
		ASL: 'American Sign Language',
		BG: 'Български',
		CA: 'Català',
		CS: 'Čeština',
		DA: 'Dansk',
		DE: 'Deutsch',
		EL: 'Ελληνικά',
		EN: 'English',
		EN_GB: 'English (UK)',
		ES: 'Español',
		ES_MX: 'Español (Latinoamérica)',
		FI: 'Suomi',
		FR: 'Français',
		HI: 'हिन्दी',
		HU: 'Magyar',
		ID: 'Bahasa Indonesia',
		IT: 'Italiano',
		JA: '日本語',
		KO: '한국어',
		MS: 'بهاس ملايو',
		NL: 'Nederlands',
		NO: 'Norsk',
		PL: 'Polski',
		PT: 'Português',
		PT_BR: 'Português (Brasil)',
		RO: 'Română',
		RU: 'Русский',
		SK: 'Slovenčina',
		SV: 'Svenska',
		TH: 'ภาษาไทย',
		TL: 'Tagalog',
		TR: 'Türkçe',
		UK: 'Українська',
		VI: 'Tiếng Việt',
		ZH: '中文',
		ZH_HK: '中文（香港）',
		ZH_CN: '简体中文',
		ZH_TW: '繁體中文'
	};
	const _mapFormatNum = new Map();
	let _fnFormatDate = null;
	function GetMessage(sMessageName, sSubstitution) {
		Check(IsNonEmptyString(sMessageName));
		Check(sSubstitution === void 0 || typeof sSubstitution == 'string');
		const sMessageText = chrome.i18n.getMessage(sMessageName, sSubstitution);
		if (!sMessageText) {
			throw new Error(`Не найден текст ${sMessageName}`);
		}
		return sMessageText;
	}
	function FastInsertAdjacentHtmlMessage(elInsertTo, sPosition, sMessageName) {
		
		//! HTML content is taken from the file messages.json. See GetMessage().
		elInsertTo.insertAdjacentHTML(sPosition, GetMessage(sMessageName));
	}
	function InsertAdjacentHtmlMessage(vInsertTo, sPosition, sMessageName) {
		const elInsertTo = NodeById(vInsertTo);
		if (sPosition === 'content') {
			sPosition = 'beforeend';
			elInsertTo.textContent = '';
		}
		FastInsertAdjacentHtmlMessage(elInsertTo, sPosition, sMessageName);
		return elInsertTo;
	}
	function TranslateDocument(oDocument) {
		m_Log.Info('[i18n] Перевод документа');
		for (let elTranslate, celTranslate = oDocument.querySelectorAll('*[data-i18n]'), i = 0; elTranslate = celTranslate[i]; ++i) {
			const sNames = elTranslate.getAttribute('data-i18n');
			const sNamesDelimiter = sNames.indexOf('^');
			if (sNamesDelimiter !== 0) {
				FastInsertAdjacentHtmlMessage(elTranslate, 'afterbegin', sNamesDelimiter === -1 ? sNames : sNames.slice(0, sNamesDelimiter));
			}
			if (sNamesDelimiter !== -1) {
				elTranslate.title = GetMessage(sNames.slice(sNamesDelimiter + 1));
			}
		}
	}
	function FormatNum(vNum, cFractionalDigits) {
		Check(cFractionalDigits === void 0 || typeof cFractionalDigits == 'number' && cFractionalDigits >= 0);
		let fnFormat = _mapFormatNum.get(cFractionalDigits);
		if (!fnFormat) {
			fnFormat = new Intl.NumberFormat([], cFractionalDigits === void 0 ? void 0 : {
				minimumFractionDigits: cFractionalDigits,
				maximumFractionDigits: cFractionalDigits
			}).format;
			_mapFormatNum.set(cFractionalDigits, fnFormat);
		}
		return fnFormat(vNum);
	}
	function FormatDate(vDate) {
		Check(Number.isFinite(vDate) || Number.isFinite(vDate.getTime()));
		if (!_fnFormatDate) {
			_fnFormatDate = new Intl.DateTimeFormat([], {
				timeZone: 'UTC'
			}).format;
		}
		return _fnFormatDate(vDate);
	}
	function TranslateSecondsInString(cSeconds, bNeededSeconds) {
		let num = Math.floor(cSeconds / 60 % 60);
		let str = Math.floor(cSeconds / 60 / 60) + (num < 10 ? ' : 0' : ' : ') + num;
		if (bNeededSeconds) {
			num = Math.floor(cSeconds % 60);
			str += (num < 10 ? ' : 0' : ' : ') + num;
		}
		return str;
	}
	function GetTitleLanguage(sCodeLanguage) {
		const sTitleLanguage = TITLE_LANGUAGES[sCodeLanguage.toUpperCase()];
		if (!sTitleLanguage) {
			throw new Error(`Неизвестный код языка: ${sCodeLanguage}`);
		}
		return sTitleLanguage;
	}
	return {
		GetMessage,
		InsertAdjacentHtmlMessage,
		TranslateDocument,
		FormatNum,
		FormatDate,
		TranslateSecondsInString,
		GetTitleLanguage
	};
})();

const m_Settings = (() => {
	const VERSION_SETTINGS = 2;
	const _mapPresetsBuffering = new Map([ [ 'J0126', {
		cConcurrentDownloads: 1,
		nStartPlayback: 3,
		nSizeBuffer: 5,
		nStretchBuffer: 15
	} ], [ 'J0127', {
		cConcurrentDownloads: 2,
		nStartPlayback: 3,
		nSizeBuffer: 8.5,
		nStretchBuffer: 20
	} ], [ 'J0128', {
		cConcurrentDownloads: 2,
		nStartPlayback: 17,
		nSizeBuffer: 9.5,
		nStretchBuffer: 30
	} ] ]);
	const _mapPresetsLook = new Map([ [ 'J0122', {
		sColorBackground: '#282828',
		sColorGradient: '#d4d4d4',
		sColorButtons: '#d3be96',
		sColorHeader: '#cdbdec',
		sColorSelection: '#ffd862',
		nTransparency: 25
	} ], [ 'J0121', {
		sColorBackground: '#405b77',
		sColorGradient: '#aaccf2',
		sColorButtons: '#ffffff',
		sColorHeader: '#c2e4ff',
		sColorSelection: '#fef17c',
		nTransparency: 30
	} ], [ 'J0138', {
		sColorBackground: '#4b4b4b',
		sColorGradient: '#aaaaaa',
		sColorButtons: '#bad4f8',
		sColorHeader: '#e2ebb4',
		sColorSelection: '#75a9f0',
		nTransparency: 5
	} ], [ 'J0125', {
		sColorBackground: '#161616',
		sColorGradient: '#a0a0a0',
		sColorButtons: '#f0f0f0',
		sColorHeader: '#baccda',
		sColorSelection: '#6cb6ff',
		nTransparency: 20
	} ] ]);
	const _aoMetadataPresets = [ {
		mapData: _mapPresetsBuffering,
		sCustom: 'J0129',
		sSelected: 'sPresetSelected_Buffering',
		sFilled: 'bPresetFilled_Buffering',
		sList: 'preset-buffering',
		sEvent: 'prefs-changedpreset-buffering'
	}, {
		mapData: _mapPresetsLook,
		sCustom: 'J0123',
		sSelected: 'sPresetSelected_Look',
		sFilled: 'bPresetFilled_Look',
		sList: 'preset-look',
		sEvent: 'prefs-changedpreset-look'
	} ];
	const _setConstantSettings = new Set([ 'nVersionSettings', 'nRandomNum', 'sPreviousVersion', 'nCheckVersion', 'bAutoRedirectionNoticed' ]);
	const _setNotGlow = new Set();
	class Setting {
		constructor(vInitial, avEnum, nMinValue, nMaxValue, sAutoSetting) {
			this.vCurrent = void 0;
			this.vInitial = vInitial;
			this.avEnum = avEnum;
			this.nMinValue = nMinValue;
			this.nMaxValue = nMaxValue;
			this.sAutoSetting = sAutoSetting;
		}
		static Create(vInitial) {
			return new this(vInitial, null, MIN_VALUE_SETTINGS, MAX_VALUE_SETTINGS, '');
		}
		static CreateEnum(vInitial, avEnum) {
			return new this(vInitial, avEnum, MIN_VALUE_SETTINGS, MAX_VALUE_SETTINGS, '');
		}
		static CreateRange(vInitial, nMinValue, nMaxValue, sAutoSetting = '') {
			return new this(vInitial, null, nMinValue, nMaxValue, sAutoSetting);
		}
		static CheckValue(vValue) {
			Check(vValue == vValue && vValue !== Infinity && vValue !== -Infinity && vValue !== void 0 && typeof vValue != 'function' && typeof vValue != 'symbol' && typeof vValue != 'object');
		}
		FixValue(vValue) {
			Setting.CheckValue(vValue);
			Check(typeof vValue == typeof this.vInitial);
			if (this.avEnum) {
				if (!this.avEnum.includes(vValue)) {
					vValue = this.vInitial;
				}
			} else if (typeof vValue == 'number') {
				if (vValue === AUTO_SETTING) {
					if (this.sAutoSetting === '') {
						vValue = this.vInitial;
					}
				} else if (vValue < this.nMinValue) {
					vValue = this.nMinValue;
				} else if (vValue > this.nMaxValue) {
					vValue = this.nMaxValue;
				}
			}
			return vValue;
		}
	}
	const _oSettings = {
		nVersionSettings: Setting.Create(VERSION_SETTINGS),
		nRandomNum: Setting.Create(Math.random()),
		sPreviousVersion: Setting.Create('2000.1.1'),
		nCheckVersion: Setting.Create(0),
		nVolume2: Setting.CreateRange(MAX_VOLUME / 2, MIN_VOLUME, MAX_VOLUME),
		bMute: Setting.Create(false),
		sIdAudioDevice: Setting.Create(''),
		sTitleVariant: Setting.Create('CoolCmd'),
		nBitrateVariant: Setting.Create(MAX_VALUE_SETTINGS),
		nDurationReplay2: Setting.CreateRange(60, MIN_DURATION_REPLAY, MAX_DURATION_REPLAY, 'J0124'),
		bScaleImage: Setting.Create(true),
		nStateChat: Setting.CreateEnum(CHAT_UNLOADED, [ CHAT_UNLOADED, CHAT_HIDDEN, CHAT_PANEL ]),
		nStateClosedChat: Setting.CreateEnum(CHAT_UNLOADED, [ CHAT_UNLOADED, CHAT_HIDDEN ]),
		bAutoPlacementChat: Setting.Create(isMobileDevice()),
		nHorizontalPlacementChat: Setting.CreateEnum(RIGHT_SIDE, [ RIGHT_SIDE, LEFT_SIDE ]),
		nVerticalPlacementChat: Setting.CreateEnum(BOTTOM_SIDE, [ TOP_SIDE, BOTTOM_SIDE ]),
		nPlacementPanelChat: Setting.CreateEnum(RIGHT_SIDE, [ TOP_SIDE, RIGHT_SIDE, BOTTOM_SIDE, LEFT_SIDE ]),
		nWidthPanelChat: Setting.CreateRange(340, 100, MAX_VALUE_SETTINGS),
		nHeightPanelChat: Setting.CreateRange(250, 100, MAX_VALUE_SETTINGS),
		bFullFeaturedChat: Setting.Create(true),
		bDimChat: Setting.Create(false),
		nSizeInterface: Setting.CreateRange(isMobileDevice() ? 115 : 100, 50, 200),
		nIntervalAutoHide: Setting.CreateRange(4, .5, 60),
		bAnimationInterface: Setting.Create(!isMobileDevice()),
		bChangeVolumeWheel: Setting.Create(true),
		nStepChangeVolumeWheel: Setting.CreateRange(5, -10, 10),
		bShowStats: Setting.Create(false),
		sPresetSelected_Buffering: Setting.Create('J0127'),
		bPresetFilled_Buffering: Setting.Create(false),
		cConcurrentDownloads: Setting.CreateRange(0, 1, 3),
		nStartPlayback: Setting.CreateRange(0, MIN_SIZE_BUFFER, MAX_SIZE_BUFFER),
		nSizeBuffer: Setting.CreateRange(0, MIN_SIZE_BUFFER, MAX_SIZE_BUFFER),
		nStretchBuffer: Setting.CreateRange(0, MIN_STRETCH_BUFFER, MAX_STRETCH_BUFFER),
		sPresetSelected_Look: Setting.Create('J0122'),
		bPresetFilled_Look: Setting.Create(false),
		sColorBackground: Setting.Create(''),
		sColorGradient: Setting.Create('#ffffff'),
		sColorButtons: Setting.Create(''),
		sColorHeader: Setting.Create(''),
		sColorSelection: Setting.Create(''),
		nTransparency: Setting.CreateRange(0, 0, 80),
		bAutoRedirectionAllowed: Setting.Create(true),
		bAutoRedirectionNoticed: Setting.Create(false)
	};
	const POSTPONE_SAVING_BY = IS_CONTENT_SCRIPT ? 50 : 500;
	let _nTimerDeferredSaving = 0;
	let _oDeferredSaving = null;
	let _bDeferredRemoval = false;
	function Restore() {
		m_Log.Info('[Настройки] Восстанавливаю настройки');
		return new Promise((fnResolve, fnReject) => {
			chrome.storage.local.get(null, oRestoredSettings => {
				if (g_bWorkFinished) {
					return;
				}
				try {
					if (chrome.runtime.lastError) {
						console.error('storage.local.get', chrome.runtime.lastError.message);
						m_Debug.FinishWorkAndShowMessage('J0221');
					}
					m_Log.Info(`[Настройки] Настройки прочитаны из хранилища: ${m_Log.O(oRestoredSettings)}`);
					FinishRestoring(oRestoredSettings);
					fnResolve();
				} catch (vException) {
					fnReject(vException);
				}
			});
		});
	}
	function FinishRestoring(oRestoredSettings) {
		Check(IsObject(oRestoredSettings));
		Check(!_oSettings.nVersionSettings.vCurrent);
		const oSave = {};
		const bRestRemove = CheckVersionSettings(oRestoredSettings, oSave);
		for (let sName of Object.keys(_oSettings)) {
			if (oRestoredSettings.hasOwnProperty(sName)) {
				const vValue = _oSettings[sName].FixValue(oRestoredSettings[sName]);
				if (vValue !== oRestoredSettings[sName]) {
					oSave[sName] = vValue;
				}
				_oSettings[sName].vCurrent = vValue;
			} else {
				if (_setConstantSettings.has(sName)) {
					oSave[sName] = _oSettings[sName].vInitial;
				}
				_oSettings[sName].vCurrent = _oSettings[sName].vInitial;
			}
		}
		BeginSaving(oSave, bRestRemove);
	}
	function CheckVersionSettings(oSettings, oSave) {
		if (!Number.isInteger(oSettings.nVersionSettings) || oSettings.nVersionSettings < 1 || oSettings.nVersionSettings > VERSION_SETTINGS) {
			for (let sName of Object.keys(oSettings)) {
				delete oSettings[sName];
			}
			return true;
		}
		for (let oMetadata of _aoMetadataPresets) {
			let sName = oSettings[oMetadata.sSelected];
			if (sName !== void 0 && sName !== oMetadata.sCustom) {
				for (let sNamePresets of oMetadata.mapData.keys()) {
					if (sName === sNamePresets) {
						sName = void 0;
						break;
					}
				}
				if (sName !== void 0) {
					oSave[oMetadata.sSelected] = oSettings[oMetadata.sSelected] = _oSettings[oMetadata.sSelected].vInitial;
				}
			}
		}
		if (oSettings.nStateClosedChat !== oSettings.nStateChat && (oSettings.nStateChat === CHAT_UNLOADED || oSettings.nStateChat === CHAT_HIDDEN)) {
			oSave.nStateClosedChat = oSettings.nStateClosedChat = oSettings.nStateChat;
		}
		if (oSettings.nVersionSettings === VERSION_SETTINGS) {
			return false;
		}
		oSave.nVersionSettings = oSettings.nVersionSettings = VERSION_SETTINGS;
		return false;
	}
	function BeginSaving(oSave, bRestRemove) {
		Check(IsObject(oSave));
		if (Object.keys(oSave).length !== 0 || bRestRemove) {
			if (_nTimerDeferredSaving === 0) {
				m_Log.Info(`[Настройки] Откладываю сохранение настроек на ${POSTPONE_SAVING_BY}мс`);
				_oDeferredSaving = oSave;
				_bDeferredRemoval = bRestRemove;
				_nTimerDeferredSaving = setTimeout(AddHandlerExceptions(FinishSaving), POSTPONE_SAVING_BY);
			} else if (bRestRemove) {
				_oDeferredSaving = oSave;
				_bDeferredRemoval = bRestRemove;
			} else {
				Object.assign(_oDeferredSaving, oSave);
			}
		}
	}
	function FinishSaving() {
		m_Log.Info('[Настройки] Завершаю отложенное сохранение');
		Check(_nTimerDeferredSaving !== 0);
		_nTimerDeferredSaving = 0;
		Check(IsObject(_oDeferredSaving));
		Save(_oDeferredSaving, _bDeferredRemoval);
		_oDeferredSaving = null;
	}
	function Save(oSave, bRestRemove) {
		if (bRestRemove) {
			chrome.storage.local.clear(CheckResultSaving);
			m_Log.Info('[Настройки] Все настройки удалены из хранилища');
		}
		chrome.storage.local.set(oSave, CheckResultSaving);
		m_Log.Info(`[Настройки] Настройки записаны в хранилище: ${m_Log.O(oSave)}`);
	}
	function CheckResultSaving() {
		if (chrome.runtime.lastError) {
			console.error('storage.local.set', chrome.runtime.lastError.message);
			m_Debug.FinishWorkAndShowMessage('J0221');
		}
	}
	function Reset() {
		m_Log.Notice('[Настройки] Сбрасываю настройки');
		Check(_oSettings.nVersionSettings.vCurrent);
		const oSave = {};
		for (let sName of _setConstantSettings) {
			oSave[sName] = _oSettings[sName].vCurrent;
		}
		BeginSaving(oSave, true);
		window.location.reload(true);
	}
	function Export() {
		m_Log.Notice('[Настройки] Экспортирую настройки');
		Check(_oSettings.nVersionSettings.vCurrent);
		const oExport = {
			nVersionSettings: VERSION_SETTINGS
		};
		for (let sName of Object.keys(_oSettings)) {
			if (!_setConstantSettings.has(sName) && !_setNotGlow.has(sName)) {
				oExport[sName] = _oSettings[sName].vCurrent;
			}
		}
		m_Log.Info(`[Настройки] Отобраны настройки для экспорта: ${m_Log.O(oExport)}`);
		WriteTextInLocalFile(JSON.stringify(oExport), 'application/json', Text('J0133'));
	}
	function Import(oFromFile) {
		m_Log.Notice(`[Настройки] Импортирую настройки из файла ${oFromFile.name}`);
		Check(_oSettings.nVersionSettings.vCurrent);
		if (oFromFile.size === 0 || oFromFile.size > 1e4) {
			m_Log.Warn(`[Настройки] Размер файла: ${oFromFile.size}`);
			m_Notification.ShowRear();
			return;
		}
		const oReader = new FileReader();
		oReader.addEventListener('loadend', AddHandlerExceptions(() => {
			if (!IsNonEmptyString(oReader.result)) {
				m_Log.Warn(`[Настройки] Результат чтения файла: ${oReader.result}`);
				m_Notification.ShowRear();
				return;
			}
			m_Log.Info(`[Настройки] Настройки прочитаны из файла: ${oReader.result}`);
			let oSave;
			try {
				oSave = JSON.parse(oReader.result);
				if (!IsObject(oSave)) {
					throw 1;
				}
				if (CheckVersionSettings(oSave, oSave)) {
					throw 2;
				}
				for (let sName of Object.keys(oSave)) {
					if (!_oSettings.hasOwnProperty(sName) || _setNotGlow.has(sName)) {
						delete oSave[sName];
					} else {
						oSave[sName] = _oSettings[sName].FixValue(oSave[sName]);
						if (oSave[sName] === _oSettings[sName].vInitial) {
							delete oSave[sName];
						}
					}
				}
			} catch (vException) {
				m_Log.Warn(`[Настройки] Поймано исключение во время разбора настроек: ${vException}`);
				m_Notification.ShowRear();
				return;
			}
			for (let sName of _setConstantSettings) {
				oSave[sName] = _oSettings[sName].vCurrent;
			}
			BeginSaving(oSave, true);
			window.location.reload(true);
		}));
		oReader.readAsText(oFromFile);
	}
	function Get2(sName) {
		Check(typeof sName == 'string');
		Check(_oSettings.hasOwnProperty(sName));
		Check(_oSettings.nVersionSettings.vCurrent);
		for (let oMetadata of _aoMetadataPresets) {
			const oPreset = oMetadata.mapData.get(_oSettings[oMetadata.sSelected].vCurrent);
			if (oPreset) {
				const vValue = oPreset[sName];
				if (vValue !== void 0) {
					return vValue;
				}
			}
		}
		return _oSettings[sName].vCurrent;
	}
	function Get(sName) {
		if (sName === 'nMaxSizeBuffer') {
			return Math.max(Get2('nStartPlayback'), Get2('nSizeBuffer'));
		}
		return Get2(sName);
	}
	function Change(sName, vValue, bNotPersist = false) {
		Check(typeof sName == 'string');
		Check(_oSettings[sName].FixValue(vValue) === vValue);
		const oSave = {};
		for (let oMetadata of _aoMetadataPresets) {
			const oPreset = oMetadata.mapData.get(_oSettings[oMetadata.sSelected].vCurrent);
			if (oPreset && oPreset.hasOwnProperty(sName)) {
				if (vValue === oPreset[sName]) {
					return;
				}
				Check(!bNotPersist);
				oSave[oMetadata.sSelected] = _oSettings[oMetadata.sSelected].vCurrent = oMetadata.sCustom;
				oSave[oMetadata.sFilled] = _oSettings[oMetadata.sFilled].vCurrent = true;
				for (let sNamePresets of Object.keys(oPreset)) {
					oSave[sNamePresets] = _oSettings[sNamePresets].vCurrent = oPreset[sNamePresets];
				}
				UpdateListPresets(oMetadata);
				break;
			}
		}
		if (_oSettings[sName].vCurrent !== vValue) {
			oSave[sName] = _oSettings[sName].vCurrent = vValue;
		}
		if (!bNotPersist) {
			BeginSaving(oSave, false);
		}
	}
	function UpdateListPresets(oMetadata) {
		const elList = NodeById(oMetadata.sList);
		elList.length = 0;
		const sSelect = _oSettings[oMetadata.sSelected].vCurrent;
		for (let sName of oMetadata.mapData.keys()) {
			elList.add(new Option(Text(sName), sName, sName === sSelect, sName === sSelect));
		}
		if (_oSettings[oMetadata.sFilled].vCurrent) {
			elList.add(new Option(Text(oMetadata.sCustom), oMetadata.sCustom, oMetadata.sCustom === sSelect, oMetadata.sCustom === sSelect));
		}
		Check(elList.value);
		return elList;
	}
	const HandleChangePresets = AddHandlerExceptions(oEvent => {
		for (let oMetadata of _aoMetadataPresets) {
			if (oMetadata.sList === oEvent.target.id) {
				Check(oEvent.target.value);
				Change(oMetadata.sSelected, oEvent.target.value);
				m_Event.PostEvent(oMetadata.sEvent);
				return;
			}
		}
		Check(false);
	});
	function ConfigureListsPresets() {
		for (let oMetadata of _aoMetadataPresets) {
			UpdateListPresets(oMetadata).addEventListener('change', HandleChangePresets);
		}
	}
	function GetParamsSettings(sName) {
		Check(typeof sName == 'string');
		Check(_oSettings.hasOwnProperty(sName));
		return _oSettings[sName];
	}
	function GetDataForReport() {
		const oReport = {};
		for (let sName of Object.keys(_oSettings)) {
			if (!_setNotGlow.has(sName) && (_setConstantSettings.has(sName) || _oSettings[sName].vCurrent !== _oSettings[sName].vInitial)) {
				oReport[sName] = _oSettings[sName].vCurrent;
			}
		}
		return oReport;
	}
	function SaveChange() {
		if (_nTimerDeferredSaving !== 0) {
			clearTimeout(_nTimerDeferredSaving);
			FinishSaving();
		}
	}
	window.addEventListener('beforeunload', SaveChange);
	return {
		Restore,
		Reset,
		Export,
		Import,
		Get,
		Change,
		SaveChange,
		GetParamsSettings,
		ConfigureListsPresets,
		GetDataForReport
	};
})();