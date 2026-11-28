'use strict';

var DO_FIRST_FRAME_KEY = false;

var STATE_SWAP_VARIANT = 9;

function Check(vCondition) {
	if (!vCondition) {
		throw new Error('Проверка не пройдена');
	}
}

function getVersionBrowser() {
	if (!getVersionBrowser.hasOwnProperty('_nResult')) {
		getVersionBrowser._nResult = Number.parseInt(/Firefox\/(\d+)/.exec(navigator.userAgent)[1], 10);
	}
	return getVersionBrowser._nResult;
}

function isMobileDevice() {
	if (!isMobileDevice.hasOwnProperty('_bResult')) {
		isMobileDevice._bResult = navigator.userAgentData ? navigator.userAgentData.mobile : navigator.userAgent.includes('Android');
	}
	return isMobileDevice._bResult;
}

if (getVersionBrowser() >= 78) {
	var CreateDataView = abBuffer => new DataView(abBuffer.buffer);
} else {
	CreateDataView = (abBuffer => abBuffer);
	Uint8Array.prototype.getUint8 = function(pos) {
		pos |= 0;
		return this[pos];
	};
	Uint8Array.prototype.getInt16 = function(pos) {
		pos |= 0;
		return this[pos] << 24 >> 16 | this[pos + 1 | 0];
	};
	Uint8Array.prototype.getUint16 = function(pos) {
		pos |= 0;
		return this[pos] << 8 | this[pos + 1 | 0];
	};
	Uint8Array.prototype.getInt32 = function(pos) {
		pos |= 0;
		return this[pos] << 24 | this[pos + 1 | 0] << 16 | this[pos + 2 | 0] << 8 | this[pos + 3 | 0];
	};
	Uint8Array.prototype.getUint32 = function(pos) {
		pos |= 0;
		return (this[pos] << 24 | this[pos + 1 | 0] << 16 | this[pos + 2 | 0] << 8 | this[pos + 3 | 0]) >>> 0;
	};
	Uint8Array.prototype.setInt8 = Uint8Array.prototype.setUint8 = function(pos, nValue) {
		pos |= 0;
		nValue |= 0;
		this[pos] = nValue;
	};
	Uint8Array.prototype.setInt16 = Uint8Array.prototype.setUint16 = function(pos, nValue) {
		pos |= 0;
		nValue |= 0;
		this[pos] = nValue >> 8;
		this[pos + 1 | 0] = nValue;
	};
	Uint8Array.prototype.setInt32 = Uint8Array.prototype.setUint32 = function(pos, nValue) {
		pos |= 0;
		nValue |= 0;
		this[pos] = nValue >> 24;
		this[pos + 1 | 0] = nValue >> 16;
		this[pos + 2 | 0] = nValue >> 8;
		this[pos + 3 | 0] = nValue;
	};
}

Uint8Array.prototype.getUint64 = function(pos) {
	pos |= 0;
	return ((this[pos] << 24 | this[pos + 1 | 0] << 16 | this[pos + 2 | 0] << 8 | this[pos + 3 | 0]) >>> 0) * 4294967296 + ((this[pos + 4 | 0] << 24 | this[pos + 5 | 0] << 16 | this[pos + 6 | 0] << 8 | this[pos + 7 | 0]) >>> 0);
};

Uint8Array.prototype.setInt64 = Uint8Array.prototype.setUint64 = function(pos, nValue) {
	pos |= 0;
	var num = Math.trunc(nValue);
	if (num < Number.MIN_SAFE_INTEGER || num > Number.MAX_SAFE_INTEGER) {
		throw new Error(nValue);
	}
	var num32 = num / 4294967296 | 0;
	this[pos] = num32 >> 24;
	this[pos + 1 | 0] = num32 >> 16;
	this[pos + 2 | 0] = num32 >> 8;
	this[pos + 3 | 0] = num32;
	num32 = num | 0;
	this[pos + 4 | 0] = num32 >> 24;
	this[pos + 5 | 0] = num32 >> 16;
	this[pos + 6 | 0] = num32 >> 8;
	this[pos + 7 | 0] = num32;
};

class Wasm {
	constructor() {
		this._oModule = null;
		this._oMemory = null;
		this._oInstance = null;
	}
	_CalculateSizeHeap(cbSize) {
		return Math.ceil(cbSize) + (Wasm.SIZE_PAGE - 1) & ~(Wasm.SIZE_PAGE - 1);
	}
	Compile() {
		return fetch('wasm.wasm').then(oResponse => oResponse.arrayBuffer()).then(bufCode => WebAssembly.compile ? WebAssembly.compile(bufCode) : new WebAssembly.Module(bufCode)).then(oModule => {
			this._oModule = oModule;
		});
	}
	HighlightMemory(cbSize) {
		cbSize = this._CalculateSizeHeap(cbSize);
		if (this._oMemory === null) {
			this._oMemory = new WebAssembly.Memory({
				initial: cbSize / Wasm.SIZE_PAGE
			});
			this._oInstance = new WebAssembly.Instance(this._oModule, {
				i: {
					m: this._oMemory
				}
			});
		} else {
			this._oMemory.grow((cbSize - this._oMemory.buffer.byteLength) / Wasm.SIZE_PAGE);
		}
		return [ this._oMemory.buffer, this._oInstance.exports ];
	}
	FreeMemory() {
		this._oMemory = null;
		this._oInstance = null;
	}
	static Available() {
		return !!self.WebAssembly;
	}
}

Wasm.SIZE_PAGE = 65536;

class Asmjs {
	_CalculateSizeHeap(cbSize) {
		cbSize = Math.ceil(cbSize);
		if (cbSize <= Wasm.SIZE_PAGE) {
			return Wasm.SIZE_PAGE;
		}
		if (cbSize < 1 << 24) {
			return 1 << 32 - Math.clz32(cbSize - 1);
		}
		return cbSize + 16777215 & 4278190080;
	}
	Compile() {
		importScripts('asmjs.js');
		return Promise.resolve();
	}
	HighlightMemory(cbSize) {
		cbSize = this._CalculateSizeHeap(cbSize);
		var bufHeap = new ArrayBuffer(cbSize);
		return [ bufHeap, AsmjsModule(self, null, bufHeap) ];
	}
	FreeMemory() {}
}

class StreamBits {
	constructor(abBuffer, pBegin, pEnd) {
		Check(Number.isInteger(pBegin) && Number.isInteger(pEnd) && pBegin >= 0 && pEnd <= abBuffer.length && pEnd >= pBegin);
		this._abBuffer = abBuffer;
		this._pNextBytes = pBegin;
		this._nNextBits = 7;
		this.cBitsRemaining = (pEnd - pBegin) * 8;
	}
	SkipBits(cBits) {
		Check(Number.isInteger(cBits));
		Check((this.cBitsRemaining -= cBits) >= 0);
		if (cBits === 1) {
			if (--this._nNextBits < 0) {
				this._nNextBits = 7;
				++this._pNextBytes;
			}
		} else {
			var num = this._nNextBits - cBits;
			if (num >= 0) {
				this._nNextBits = num;
			} else {
				num = -num - 1;
				this._nNextBits = 7 - (num & 7);
				this._pNextBytes += (num >>> 3) + 1;
			}
		}
	}
	ReadBits(cBits) {
		Check(Number.isInteger(cBits));
		Check((this.cBitsRemaining -= cBits) >= 0);
		if (cBits === 1) {
			nResult = this._abBuffer[this._pNextBytes] >>> this._nNextBits & 1;
			if (--this._nNextBits < 0) {
				this._nNextBits = 7;
				++this._pNextBytes;
			}
		} else {
			Check(cBits >= 1 && cBits <= 32);
			var nResult = 0;
			var nNextBitsResult = cBits - 1;
			var nMask = (1 << this._nNextBits + 1) - 1;
			do {
				var nBits = this._abBuffer[this._pNextBytes] & nMask;
				nResult |= this._nNextBits < nNextBitsResult ? nBits << nNextBitsResult - this._nNextBits : nBits >>> this._nNextBits - nNextBitsResult;
				var cBitsAdded = Math.min(nNextBitsResult, this._nNextBits) + 1;
				if ((this._nNextBits -= cBitsAdded) < 0) {
					this._nNextBits = 7;
					++this._pNextBytes;
					nMask = 255;
				}
			} while ((nNextBitsResult -= cBitsAdded) >= 0);
		}
		return nResult >>> 0;
	}
	ReadUnsignedEcg() {
		for (var cInitialZeros = 0; this.ReadBits(1) === 0; ++cInitialZeros) {}
		Check(cInitialZeros <= 31);
		return cInitialZeros === 0 ? 0 : (1 << cInitialZeros >>> 0) - 1 + this.ReadBits(cInitialZeros);
	}
	ReadSignedEcg() {
		var num = this.ReadUnsignedEcg();
		return (num & 1) != 0 ? Math.ceil(num / 2) : -num / 2;
	}
	SkipEcg() {
		for (var cInitialZeros = 0; this.ReadBits(1) === 0; ++cInitialZeros) {}
		if (cInitialZeros !== 0) {
			this.SkipBits(cInitialZeros);
		}
	}
}

class IsoBaseMedia {
	constructor(abBuffer, dvBuffer, pBegin) {
		Check(Number.isInteger(pBegin) && pBegin >= 0 && pBegin <= abBuffer.length);
		this.abBuffer = abBuffer;
		this.dvBuffer = dvBuffer;
		this.pBegin = pBegin;
		this.pEnd = pBegin;
	}
	Finish() {
		Check(Number.isInteger(this.pEnd) && this.pEnd >= this.pBegin && this.pEnd <= this.abBuffer.length);
		return this.abBuffer.subarray(this.pBegin, this.pEnd);
	}
	AddFullBox(sType, nVersion, nFlags, vContent) {
		Check(sType.length === 4 && Number.isFinite(nVersion) && Number.isFinite(nFlags));
		Check(this.pEnd >= this.pBegin);
		var pBegin = this.pEnd;
		Check(this.abBuffer.length - this.pEnd >= 8);
		this.abBuffer[pBegin + 4] = sType.charCodeAt(0);
		this.abBuffer[pBegin + 5] = sType.charCodeAt(1);
		this.abBuffer[pBegin + 6] = sType.charCodeAt(2);
		this.abBuffer[pBegin + 7] = sType.charCodeAt(3);
		this.pEnd += 8;
		if (nVersion !== -1) {
			Check(nVersion >= 0 && nVersion <= 255 && nFlags >= 0 && nFlags <= 16777215);
			Check(this.abBuffer.length - this.pEnd >= 4);
			this.dvBuffer.setUint32(pBegin + 8, nVersion << 24 | nFlags);
			this.pEnd += 4;
		}
		if (typeof vContent == 'number') {
			Check(Number.isInteger(vContent) && vContent >= 0);
			this.pEnd += vContent;
			Check(this.pEnd <= this.abBuffer.length);
		} else if (typeof vContent == 'function') {
			var pos = this.pEnd;
			vContent();
			Check(Number.isInteger(this.pEnd) && this.pEnd >= pos && this.pEnd <= this.abBuffer.length);
		} else {
			this.CopyFromArray(this.pEnd, vContent);
		}
		this.dvBuffer.setUint32(pBegin, this.pEnd - pBegin);
	}
	AddBox(sType, vContent) {
		return this.AddFullBox(sType, -1, -1, vContent);
	}
	CopyFromArray(pTarget, anOrigin) {
		Check(Number.isInteger(pTarget) && pTarget >= this.pEnd);
		this.abBuffer.set(anOrigin, pTarget);
		this.pEnd = pTarget + anOrigin.length;
	}
	CopyFromBuffer(pTarget, abOrigin, pBegin, pEnd) {
		Check(Number.isInteger(pTarget) && pTarget >= this.pEnd);
		Check(abOrigin.buffer !== this.abBuffer.buffer);
		if (arguments.length === 2) {
			this.abBuffer.set(abOrigin, pTarget);
			this.pEnd = pTarget + abOrigin.length;
		} else {
			Check(Number.isInteger(pBegin) && Number.isInteger(pEnd) && abOrigin.byteOffset === 0);
			this.abBuffer.set(new Uint8Array(abOrigin.buffer, pBegin, pEnd - pBegin), pTarget);
			this.pEnd = pTarget + pEnd - pBegin;
		}
	}
}

class ID3 {
	constructor(abBuffer, pBegin, pEnd) {
		var SIZE_HEADER_TAG = 10;
		var SIZE_HEADER_FIELD = 10;
		Check(abBuffer.BYTES_PER_ELEMENT === 1 && Number.isInteger(pBegin) && Number.isInteger(pEnd) && pBegin >= 0 && pBegin <= pEnd);
		this._bytes = abBuffer;
		this._pStartTag = -1;
		this._cbSizeTag = -1;
		this._pStartField = -1;
		this._cbSizeField = -1;
		var cbSize = pEnd - pBegin;
		if (cbSize > SIZE_HEADER_TAG + SIZE_HEADER_FIELD && this._bytes[pBegin] === 73 && this._bytes[pBegin + 1] === 68 && this._bytes[pBegin + 2] === 51 && this._bytes[pBegin + 3] === 4 && this._bytes[pBegin + 5] === 0 && this._ParseSynchsafeInteger(pBegin + 6) === cbSize - SIZE_HEADER_TAG) {
			this._pStartTag = pBegin + SIZE_HEADER_TAG;
			this._cbSizeTag = cbSize - SIZE_HEADER_TAG;
		}
	}
	_ParseSynchsafeInteger(pUrl) {
		var nResult = -1;
		var nBytes = this._bytes[pUrl];
		if (nBytes < 128) {
			var num4Byte = nBytes << 24 - 3;
			nBytes = this._bytes[pUrl + 1];
			if (nBytes < 128) {
				num4Byte |= nBytes << 16 - 2;
				nBytes = this._bytes[pUrl + 2];
				if (nBytes < 128) {
					num4Byte |= nBytes << 8 - 1;
					nBytes = this._bytes[pUrl + 3];
					if (nBytes < 128) {
						nResult = num4Byte | nBytes;
					}
				}
			}
		}
		return nResult;
	}
	_GetText() {
		if (this._cbSizeField < 2 || this._bytes[this._pStartField] !== 3) {
			return null;
		}
		if (ID3._oUtf8Decoder === null) {
			ID3._oUtf8Decoder = new TextDecoder('utf-8', {
				fatal: true
			});
		}
		try {
			return ID3._oUtf8Decoder.decode(new Uint8Array(this._bytes.buffer, this._bytes.byteOffset + this._pStartField + 1, this._cbSizeField - 1));
		} catch (_) {
			return null;
		}
	}
	* [Symbol.iterator]() {
		var SIZE_HEADER_FIELD = 10;
		var pTag = this._pStartTag;
		var cbTag = this._cbSizeTag;
		while (cbTag > SIZE_HEADER_FIELD) {
			var nCode1 = this._bytes[pTag];
			var nCode2 = this._bytes[pTag + 1];
			var nCode3 = this._bytes[pTag + 2];
			var nCode4 = this._bytes[pTag + 3];
			if ((nCode1 < 48 || nCode1 > 57) && (nCode1 < 65 || nCode1 > 90) || (nCode2 < 48 || nCode2 > 57) && (nCode2 < 65 || nCode2 > 90) || (nCode3 < 48 || nCode3 > 57) && (nCode3 < 65 || nCode3 > 90) || (nCode4 < 48 || nCode4 > 57) && (nCode4 < 65 || nCode4 > 90)) {
				break;
			}
			if (this._bytes[pTag + 9] !== 0) {
				break;
			}
			var cbField = this._ParseSynchsafeInteger(pTag + 4);
			if (cbField < 1 || cbField > cbTag - SIZE_HEADER_FIELD) {
				break;
			}
			this._pStartField = pTag + SIZE_HEADER_FIELD;
			this._cbSizeField = cbField;
			pTag += SIZE_HEADER_FIELD + cbField;
			cbTag -= SIZE_HEADER_FIELD + cbField;
			yield String.fromCharCode(nCode1, nCode2, nCode3, nCode4);
		}
		this._pStartField = -1;
		this._cbSizeField = -1;
	}
	GetFirstString() {
		var sText = this._GetText();
		if (sText === null) {
			return null;
		}
		var nEndString = sText.indexOf('\0');
		if (nEndString === -1) {
			return null;
		}
		return sText.slice(0, nEndString);
	}
	ParseTXXX() {
		var sText = this._GetText();
		if (sText === null) {
			return null;
		}
		var nEndString = sText.indexOf('\0');
		if (nEndString === -1) {
			return null;
		}
		var sDescription = sText.slice(0, nEndString);
		var sValue = sText.slice(nEndString + 1);
		if (sValue.indexOf('\0') !== -1) {
			return null;
		}
		return {
			sDescription,
			sValue
		};
	}
}

ID3._oUtf8Decoder = null;

class Track {
	constructor(cbStructSample) {
		Check(Number.isInteger(cbStructSample) && cbStructSample >= 0);
		this.pStartMemoryStream = 0;
		this.pEndMemoryStream = 0;
		this.pStartStream = 0;
		this.pEndStream = 0;
		this.pEndMemorySamples = 0;
		this.pStartSamples = 0;
		this.pEndSamples = 0;
		this.cbStructSample = cbStructSample;
		this.nDtsStart = -1;
		this.nContinuityCounter = -1;
		this.pPesPacketEnd = -1;
	}
	Empty() {
		return this.pEndStream === this.pStartStream;
	}
	GetSizeStream() {
		Check(Number.isInteger(this.pStartStream) && Number.isInteger(this.pEndStream) && this.pStartStream >= 0 && this.pStartStream <= this.pEndStream);
		Check(this.pStartStream >= this.pStartMemoryStream && this.pEndStream <= this.pEndMemoryStream);
		return this.pEndStream - this.pStartStream;
	}
	GetSizeSamples() {
		Check(Number.isInteger(this.pStartSamples) && Number.isInteger(this.pEndSamples) && this.pStartSamples >= 0 && this.pStartSamples <= this.pEndSamples);
		Check(this.pEndSamples <= this.pEndMemorySamples);
		Check((this.pEndSamples - this.pStartSamples) % this.cbStructSample == 0);
		return this.pEndSamples - this.pStartSamples;
	}
	GetCountSamples() {
		return this.GetSizeSamples() / this.cbStructSample;
	}
	GetNumberSample(pSample) {
		Check(Number.isInteger(this.pStartSamples) && Number.isInteger(this.pEndSamples) && this.pStartSamples >= 0 && this.pStartSamples <= this.pEndSamples);
		Check(this.pEndSamples <= this.pEndMemorySamples);
		Check(Number.isInteger(pSample));
		if (this.Empty() || pSample < this.pStartSamples) {
			return NaN;
		}
		Check(pSample <= this.pEndSamples - this.cbStructSample);
		Check((pSample - this.pStartSamples) % this.cbStructSample == 0);
		return (pSample - this.pStartSamples) / this.cbStructSample;
	}
}

var m_Log = (() => {
	var _asSeverity = [];
	var _asRecords = [];
	function Add(sSeverity, sRecord) {
		_asSeverity.push(sSeverity);
		_asRecords.push(`[Worker] ${sRecord}`);
	}
	function Info(sRecord) {
		Add('Info', sRecord);
	}
	function Notice(sRecord) {
		Add('Notice', sRecord);
	}
	function Warn(sRecord) {
		Add('Warn', sRecord);
	}
	function Send() {
		if (_asSeverity.length !== 0) {
			postMessage([ 2, _asSeverity, _asRecords ]);
			_asSeverity.length = 0;
			_asRecords.length = 0;
		}
	}
	return {
		Info,
		Notice,
		Warn,
		Send
	};
})();

{
	var SIZE_TRANSPORT_PACKET = 188;
	var TS_TIMESCALE = 9e4;
	var LENGTH_AUDIO_SAMPLE = 1024;
	var RATE_SAMPLING = [ 96e3, 88200, 64e3, 48e3, 44100, 32e3, 24e3, 22050, 16e3, 12e3, 11025, 8e3, 7350 ];
	var NUMBER_VIDEO_TRACK = 1;
	var NUMBER_AUDIO_TRACK = 2;
	var SIZE_STRUCT_AUDIO_SAMPLE = 1 * 4;
	var SIZE_STRUCT_VIDEO_SAMPLE = 4 * 4;
	var DURATION_VIDEO_SAMPLE = 0;
	var SIZE_VIDEO_SAMPLE = 4;
	var FLAGS_VIDEO_SAMPLE = 8;
	var PTS_VIDEO_SAMPLE = 12;
	var _aUnprocessedMessage = [];
	var _oRawSegment = null;
	var _abWorkerHeap = null;
	var _aiWorkerHeap = null;
	var _dvHeap = null;
	var _fnFindPrefix = null;
	var _oAssembler = Wasm.Available() ? new Wasm() : new Asmjs();
	var _bDiscontinuity = true;
	var _oPat = null;
	var _oPmt = null;
	var _trkVideo = new Track(SIZE_STRUCT_VIDEO_SAMPLE);
	var _trkAudio = new Track(SIZE_STRUCT_AUDIO_SAMPLE);
	var _trkMetadata = new Track(0);
	var _apStartMetadata = [];
	var _nDtsLastVideoSample;
	var _nDtsEndVideoSegment;
	var _nDtsEndAudioSegment;
	var _nDtsLastVideoSamplePreviousVideoSegment;
	var _nDtsEndPreviousVideoSegment;
	var _nDtsEndPreviousAudioSegment;
	var _anDecoderSpecificInfo = [ 0, 0 ];
	var _abSequenceParameterSet;
	var _abPictureParameterSet;
	var _abSequenceParameterSetExt;
	var _nProfileIndication;
	var _nConstraintSetFlag;
	var _nLevelIndication;
	var _nChromaFormatIndication;
	var _nBitDepthLumaMinus8;
	var _nBitDepthChromaMinus8;
	var _nMaxNumberReferenceFrames;
	var _nWidthPicture;
	var _nHeightPicture;
	var _nFrameRate;
	var _nRange;
	var _bInterlaced;
	var _nAudioObjectType;
	var _nSampleRate;
	var _nCountChannels;
	var _nConvertedIn = NaN;
	var _bRejected;
	var _bLossVideo;
	var _bLossSound;
	var _nMinDurationVideoSample;
	var _nMaxDurationVideoSample;
	var _nAvgDurationVideoSample;
	var _nBitrateSound;
	var _nPositionEncoding;
	var _nPositionBroadcast;
	var _nTimeEncoding;
	function ClearStats() {
		_bRejected = false;
		_bLossVideo = false;
		_bLossSound = false;
		_nMinDurationVideoSample = +Infinity;
		_nMaxDurationVideoSample = -Infinity;
		_nAvgDurationVideoSample = NaN;
		_nBitrateSound = NaN;
		_nPositionEncoding = NaN;
		_nPositionBroadcast = NaN;
		_nTimeEncoding = NaN;
	}
	function Discard(vCondition) {
		if (!vCondition) {
			throw new Error('DISCARD');
		}
	}
	function Ms(nTimeTs, sUnitsMeasure = 'мс') {
		return `${(nTimeTs / (TS_TIMESCALE / 1e3)).toFixed(2)}${sUnitsMeasure}`;
	}
	function SendResult(abufTransfer) {
		postMessage([ 1, _oRawSegment ], abufTransfer);
	}
	function FinishWorkAndShowMessage(sCodeMessage) {
		postMessage([ 4, sCodeMessage ]);
		throw void 0;
	}
	function FinishWorkAndSendReport(vException) {
		var sReasonFinishingWork = vException instanceof Error ? `Поймано исключение в рабочем потоке: ${vException}\n${vException.stack}` : `Поймано исключение в рабочем потоке: [typeof ${typeof vException}] ${vException}\n${new Error().stack}`;
		if (typeof _oRawSegment == 'object' && _oRawSegment !== null && typeof _oRawSegment.vData == 'object' && _oRawSegment.vData !== null && _oRawSegment.vData.byteLength) {
			postMessage([ 3, sReasonFinishingWork, _oRawSegment.vData ], [ _oRawSegment.vData ]);
		} else {
			postMessage([ 3, sReasonFinishingWork, null ]);
		}
		_oRawSegment = null;
	}
	function DumpInTrash(abJunk) {
		if (isMobileDevice()) {
			return;
		}
		if (abJunk && abJunk.buffer.byteLength) {
			Check(_abWorkerHeap === null || _abWorkerHeap.buffer !== abJunk.buffer);
			postMessage([ 5, abJunk.buffer ], [ abJunk.buffer ]);
		}
	}
	var m_Memory = (() => {
		var MAX_DURATION_SEGMENT = 30;
		var MAX_RATE_FRAMES = 150;
		var MAX_COUNT_NAL_UNITS_IN_FRAME = 10;
		var STASH = 1.4;
		var SIZE_MULTIPLE_OF_BYTES = 1 << 6;
		var SIZE_DATA_ASSEMBLER = Align(4);
		var SIZE_MEMORY_VIDEO_SAMPLES = Align(SIZE_STRUCT_VIDEO_SAMPLE * MAX_RATE_FRAMES * MAX_DURATION_SEGMENT);
		var SIZE_MEMORY_AUDIO_SAMPLES = Align(SIZE_STRUCT_AUDIO_SAMPLE * RATE_SAMPLING[0] / LENGTH_AUDIO_SAMPLE * MAX_DURATION_SEGMENT);
		var SIZE_MEMORY_MEDIA_STREAM = Align(1e4);
		var SIZE_RESERVE_VIDEO_STREAM = Align(MAX_COUNT_NAL_UNITS_IN_FRAME * MAX_RATE_FRAMES * MAX_DURATION_SEGMENT);
		function Align(nUrlOrSize) {
			return Math.ceil(nUrlOrSize) + (SIZE_MULTIPLE_OF_BYTES - 1) & ~(SIZE_MULTIPLE_OF_BYTES - 1);
		}
		function Highlight(abTransportStream) {
			var pHighlight = SIZE_DATA_ASSEMBLER;
			_trkVideo.pStartSamples = _trkVideo.pEndSamples = pHighlight;
			_trkVideo.pEndMemorySamples = pHighlight += SIZE_MEMORY_VIDEO_SAMPLES;
			_trkAudio.pStartSamples = _trkAudio.pEndSamples = pHighlight;
			_trkAudio.pEndMemorySamples = pHighlight += SIZE_MEMORY_AUDIO_SAMPLES;
			_trkMetadata.pStartMemoryStream = _trkMetadata.pStartStream = _trkMetadata.pEndStream = pHighlight;
			_trkMetadata.pEndMemoryStream = pHighlight += SIZE_MEMORY_MEDIA_STREAM;
			_trkVideo.pStartMemoryStream = pHighlight;
			_trkVideo.pStartStream = _trkVideo.pEndStream = pHighlight += SIZE_RESERVE_VIDEO_STREAM;
			var cbConstantSize = pHighlight;
			_trkVideo.pEndMemoryStream = pHighlight += Align(abTransportStream.length);
			_trkAudio.pStartMemoryStream = _trkAudio.pStartStream = _trkAudio.pEndStream = pHighlight;
			_trkAudio.pEndMemoryStream = pHighlight += Align(abTransportStream.length);
			var cbVariableSize = pHighlight - cbConstantSize;
			if (_abWorkerHeap === null || _abWorkerHeap.length < pHighlight) {
				var cbSizeHeap = cbConstantSize + cbVariableSize * STASH;
				if (_abWorkerHeap === null) {
					m_Log.Info(`Создаю кучу ${cbSizeHeap} байт`);
				} else {
					m_Log.Warn(`Увеличиваю кучу с ${_abWorkerHeap.length} до ${cbSizeHeap} байт`);
				}
				var [bufHeap, oExport] = _oAssembler.HighlightMemory(cbSizeHeap);
				_abWorkerHeap = new Uint8Array(bufHeap);
				_aiWorkerHeap = new Int32Array(bufHeap);
				_dvHeap = CreateDataView(_abWorkerHeap);
				_fnFindPrefix = oExport.SearchStartCodePrefix;
			}
		}
		function Free() {
			_oAssembler.FreeMemory();
			_abWorkerHeap = null;
			_aiWorkerHeap = null;
			_dvHeap = null;
			_fnFindPrefix = null;
		}
		return {
			Highlight,
			Free
		};
	})();
	function ParseTransportStream(abTransportStream) {
		Discard(abTransportStream.length !== 0 && abTransportStream.length % SIZE_TRANSPORT_PACKET == 0);
		_trkVideo.nDtsStart = _trkAudio.nDtsStart = -1;
		_trkMetadata.nDtsStart = 0;
		_trkVideo.pPesPacketEnd = _trkAudio.pPesPacketEnd = _trkMetadata.pPesPacketEnd = -1;
		_apStartMetadata.length = 0;
		_nDtsLastVideoSample = -1;
		if (_bDiscontinuity) {
			_trkVideo.nContinuityCounter = _trkAudio.nContinuityCounter = _trkMetadata.nContinuityCounter = -1;
			_oPat = _oPmt = null;
		}
		var nPmtPid = -1, nVideoPid = -1, nAudioPid = -1, nMetadataPid = -1;
		var cPat = 0, cPmt = 0, cChangesDts = 0;
		var pTransportPacket = _trkVideo.pStartStream | 0;
		_abWorkerHeap.set(abTransportStream, pTransportPacket);
		for (var pEndTransportStream = pTransportPacket + abTransportStream.length; pTransportPacket !== pEndTransportStream; pTransportPacket += SIZE_TRANSPORT_PACKET) {
			var nHeaderTransportPacket = _dvHeap.getUint32(pTransportPacket) | 0;
			Discard((nHeaderTransportPacket & 4286578880) == 1191182336);
			var nPid = (nHeaderTransportPacket & 2096896) >> 8;
			var pPayload = pTransportPacket + 4;
			if ((nHeaderTransportPacket & 32) != 0) {
				var cbAdaptationField = _abWorkerHeap[pPayload];
				Check(cbAdaptationField <= SIZE_TRANSPORT_PACKET - 5);
				Check(cbAdaptationField === 0 || (_abWorkerHeap[pPayload + 1] & 128) == 0);
				pPayload += 1 + cbAdaptationField;
			}
			var trkHandle;
			switch (nPid) {
			  case nVideoPid:
				if ((nHeaderTransportPacket & 4194304) != 0) {
					Check((_dvHeap.getUint32(pPayload) & 4294967280) == 480);
				}
				trkHandle = _trkVideo;
				break;

			  case nAudioPid:
				if ((nHeaderTransportPacket & 4194304) != 0) {
					Check((_dvHeap.getUint32(pPayload) & 4294967264) == 448);
				}
				trkHandle = _trkAudio;
				break;

			  case nMetadataPid:
				if ((nHeaderTransportPacket & 4194304) != 0) {
					Check(_dvHeap.getUint32(pPayload) === 445);
					Check((_abWorkerHeap[pPayload + 6] & 4) != 0);
					Check((_abWorkerHeap[pPayload + 7] & 192) == 128);
					_apStartMetadata.push(_trkMetadata.pEndStream);
				}
				trkHandle = _trkMetadata;
				break;

			  case 0:
				Check((nHeaderTransportPacket & 4194320) == 4194320);
				var oPat = new ProgramAssociationTable(pPayload, pTransportPacket + SIZE_TRANSPORT_PACKET);
				if (_oPat === null) {
					_oPat = oPat;
					m_Log.Info(`PatVersion=${oPat.nPatVersion} ProgramNumber=${oPat.nProgramNumber} PmtPid=${oPat.nPmtPid}`);
				} else {
					Check(_oPat.nPatVersion === oPat.nPatVersion && _oPat.nProgramNumber === oPat.nProgramNumber && _oPat.nPmtPid === oPat.nPmtPid);
				}
				nPmtPid = oPat.nPmtPid;
				++cPat;
				continue;

			  case nPmtPid:
				Check((nHeaderTransportPacket & 4194320) == 4194320);
				var oPmt = new ProgramMapTable(pPayload, pTransportPacket + SIZE_TRANSPORT_PACKET, _oPat.nProgramNumber);
				if (_oPmt === null) {
					_oPmt = oPmt;
					m_Log.Info(`PmtVersion=${oPmt.nPmtVersion} VideoPid=${oPmt.nVideoPid} AudioPid=${oPmt.nAudioPid} MetadataPid=${oPmt.nMetadataPid}`);
				} else {
					Check(_oPmt.nPmtVersion === oPmt.nPmtVersion && _oPmt.nVideoPid === oPmt.nVideoPid && _oPmt.nAudioPid === oPmt.nAudioPid && _oPmt.nMetadataPid === oPmt.nMetadataPid);
				}
				({nVideoPid, nAudioPid, nMetadataPid} = oPmt);
				++cPmt;
				continue;

			  default:
				continue;
			}
			if (trkHandle.nContinuityCounter !== (nHeaderTransportPacket & 15) && trkHandle.nContinuityCounter !== -1) {
				m_Log.Warn(`continuity_counter равен ${nHeaderTransportPacket & 15} вместо ${trkHandle.nContinuityCounter} PID=${nPid} СмещениеПакета=${abTransportStream.length - pEndTransportStream + pTransportPacket}`);
				Discard(trkHandle.pEndStream === trkHandle.pStartStream);
			}
			trkHandle.nContinuityCounter = nHeaderTransportPacket + 1 & 15;
			switch (nHeaderTransportPacket & 4194320) {
			  case 16:
				Check(trkHandle.pEndStream !== trkHandle.pStartStream);
				break;

			  case 4194320:
				var cbPesPacket = _dvHeap.getUint16(pPayload + 4);
				var cbPesHeader = _abWorkerHeap[pPayload + 8];
				Check(trkHandle.pPesPacketEnd === trkHandle.pEndStream || trkHandle.pPesPacketEnd === -1);
				if (cbPesPacket !== 0) {
					trkHandle.pPesPacketEnd = trkHandle.pEndStream + cbPesPacket - 3 - cbPesHeader;
				} else {
					Check(nPid === nVideoPid);
					trkHandle.pPesPacketEnd = -1;
				}
				if (nPid === nVideoPid || trkHandle.nDtsStart === -1) {
					var nPts, nDts;
					switch (_dvHeap.getUint16(pPayload + 6) & 61632) {
					  case 32896:
						Check(cbPesHeader >= 5);
						nPts = DecodeTimestamp(pPayload + 9, 33);
						nDts = nPts;
						break;

					  case 32960:
						Check(cbPesHeader >= 10);
						nPts = DecodeTimestamp(pPayload + 9, 49);
						nDts = DecodeTimestamp(pPayload + 14, 17);
						break;

					  default:
						Check(false);
					}
					if (trkHandle.nDtsStart === -1) {
						trkHandle.nDtsStart = nDts;
					}
					if (nPid === nVideoPid) {
						if (nDts === _nDtsLastVideoSample && cbPesPacket !== 0) {
							Check((_abWorkerHeap[pPayload + 6] & 4) == 0);
						} else {
							Check(_trkVideo.pEndSamples <= _trkVideo.pEndMemorySamples - SIZE_STRUCT_VIDEO_SAMPLE);
							if (_nDtsLastVideoSample !== -1) {
								var nDurationVideoSample = nDts - _nDtsLastVideoSample;
								if (nDurationVideoSample <= 0) {
									if (nDurationVideoSample > -10) {
										nDurationVideoSample = 1;
										nDts = _nDtsLastVideoSample + nDurationVideoSample;
										++cChangesDts;
									} else {
										Discard(false);
									}
								}
								Check(nDurationVideoSample < TS_TIMESCALE * 60);
								_nMinDurationVideoSample = Math.min(_nMinDurationVideoSample, nDurationVideoSample);
								_nMaxDurationVideoSample = Math.max(_nMaxDurationVideoSample, nDurationVideoSample);
								_dvHeap.setUint32(_trkVideo.pEndSamples + DURATION_VIDEO_SAMPLE - SIZE_STRUCT_VIDEO_SAMPLE, nDurationVideoSample);
								_dvHeap.setUint32(_trkVideo.pEndSamples + SIZE_VIDEO_SAMPLE - SIZE_STRUCT_VIDEO_SAMPLE, _trkVideo.pEndStream);
							}
							_dvHeap.setInt32(_trkVideo.pEndSamples + PTS_VIDEO_SAMPLE, nPts - nDts);
							_trkVideo.pEndSamples += SIZE_STRUCT_VIDEO_SAMPLE;
							_nDtsLastVideoSample = nDts;
						}
					} else {
						Check(nPts === nDts);
					}
				}
				pPayload += 9 + cbPesHeader;
				break;

			  default:
				Check(false);
			}
			var cbPayload = pTransportPacket + SIZE_TRANSPORT_PACKET - pPayload;
			Check(cbPayload > 0 && cbPayload + trkHandle.pEndStream <= trkHandle.pEndMemoryStream);
			_abWorkerHeap.copyWithin(trkHandle.pEndStream, pPayload, pPayload + cbPayload);
			trkHandle.pEndStream += cbPayload;
		}
		Check(_trkVideo.pPesPacketEnd === _trkVideo.pEndStream || _trkVideo.pPesPacketEnd === -1);
		Check(_trkAudio.pPesPacketEnd === _trkAudio.pEndStream || _trkAudio.pPesPacketEnd === -1);
		Check(_trkMetadata.pPesPacketEnd === _trkMetadata.pEndStream || _trkMetadata.pPesPacketEnd === -1);
		if (cPat !== 1 || cPmt !== 1) {
			m_Log.Warn(`Количество таблиц в сегменте: PAT=${cPat} PMT=${cPmt}`);
		}
		if (cChangesDts !== 0) {
			m_Log.Warn(`Количество видеосемплов с увеличенным ВД: ${cChangesDts}`);
		}
		Check(nVideoPid !== -1 || nAudioPid !== -1);
		_bLossVideo = nVideoPid !== -1 && _trkVideo.Empty();
		_bLossSound = nAudioPid !== -1 && _trkAudio.Empty();
		if (_bLossVideo || _bLossSound) {
			m_Log.Warn(`Сегмент не годится для воспроизведения: нет видео ${_bLossVideo}, нет звука ${_bLossSound}`);
			return false;
		}
		var sSeverity = _apStartMetadata.length > 1 ? 'Warn' : 'Info';
		var sRecord = `Metadata=${_apStartMetadata.length}`;
		if (!_trkVideo.Empty()) {
			_dvHeap.setUint32(_trkVideo.pEndSamples + SIZE_VIDEO_SAMPLE - SIZE_STRUCT_VIDEO_SAMPLE, _trkVideo.pEndStream);
			var cVideoSamples = _trkVideo.GetCountSamples();
			_nAvgDurationVideoSample = (_nDtsLastVideoSample - _trkVideo.nDtsStart) / (cVideoSamples - 1);
			if (cVideoSamples < 25) {
				sSeverity = 'Warn';
			}
			sRecord += ` ВДПервВидСемпла=${(_trkVideo.nDtsStart / TS_TIMESCALE).toFixed(5)}` + ` ВДПослВидСемпла=${(_nDtsLastVideoSample / TS_TIMESCALE).toFixed(5)}` + ` ДлитВидСегмента>${Ms(_nDtsLastVideoSample - _trkVideo.nDtsStart)} ВидСемплов=${cVideoSamples}` + ` ДлитВидСемплов=${Ms(_nMinDurationVideoSample, '')}<${Ms(_nAvgDurationVideoSample, '')}<${Ms(_nMaxDurationVideoSample)}` + `(${(TS_TIMESCALE / _nMinDurationVideoSample).toFixed(2)}` + `<${(TS_TIMESCALE / _nAvgDurationVideoSample).toFixed(2)}` + `<${(TS_TIMESCALE / _nMaxDurationVideoSample).toFixed(2)}к/str)`;
		}
		if (!_trkAudio.Empty()) {
			sRecord += ` ВДПервАудСемпла=${(_trkAudio.nDtsStart / TS_TIMESCALE).toFixed(5)}`;
		}
		if (!_trkVideo.Empty() && !_trkAudio.Empty()) {
			var nOffsetSound = _trkAudio.nDtsStart - _trkVideo.nDtsStart;
			if (nOffsetSound < -TS_TIMESCALE * .1 || nOffsetSound > TS_TIMESCALE * .2) {
				sSeverity = 'Warn';
			}
			sRecord += ` СмещНачалаАудСегмента=${Ms(_trkAudio.nDtsStart - _trkVideo.nDtsStart)}`;
		}
		m_Log[sSeverity](sRecord);
		_nPositionEncoding = (_trkAudio.nDtsStart !== -1 ? _trkAudio.nDtsStart : _trkVideo.nDtsStart) / TS_TIMESCALE;
		return true;
	}
	function DecodeTimestamp(pUrl, nMarkerBits) {
		var num1 = _abWorkerHeap[pUrl] | 0;
		var num2 = _dvHeap.getUint32(pUrl + 1) | 0;
		Check((num1 & 241) == (nMarkerBits | 0) && (num2 & 65537) == 65537);
		return +((num1 & 14) * (1 << 29) + (num2 >> 2 & 1073709056 | num2 >> 1 & 32767));
	}
	function ProgramAssociationTable(pBegin, pEnd) {
		Check(pBegin < pEnd);
		pBegin += 1 + _abWorkerHeap[pBegin];
		Check(pEnd - pBegin >= 16);
		Check(_abWorkerHeap[pBegin] === 0);
		Check((_dvHeap.getUint16(pBegin + 1) & 53247) == 32781);
		Check((_abWorkerHeap[pBegin + 5] & 1) == 1);
		var nPatVersion = _abWorkerHeap[pBegin + 5] & 62;
		Check(_abWorkerHeap[pBegin + 6] === 0);
		Check(_abWorkerHeap[pBegin + 7] === 0);
		var nProgramNumber = _dvHeap.getUint16(pBegin + 8);
		Check(nProgramNumber !== 0);
		var nPmtPid = _dvHeap.getUint16(pBegin + 10) & 8191;
		Check(nPmtPid >= 16 && nPmtPid <= 8190);
		this.nPatVersion = nPatVersion;
		this.nProgramNumber = nProgramNumber;
		this.nPmtPid = nPmtPid;
	}
	function ProgramMapTable(pBegin, pEnd, nProgramNumber) {
		Check(pBegin < pEnd);
		pBegin += 1 + _abWorkerHeap[pBegin];
		Check(pEnd - pBegin >= 12);
		Check(_abWorkerHeap[pBegin] === 2);
		var pEndSection = _dvHeap.getUint16(pBegin + 1);
		Check((pEndSection & 49152) == 32768);
		pEndSection = pBegin + 3 + (pEndSection & 4095) - 4;
		Check(pEndSection >= pBegin + 12 && pEndSection + 4 <= pEnd);
		Check(_dvHeap.getUint16(pBegin + 3) === nProgramNumber);
		Check((_abWorkerHeap[pBegin + 5] & 1) == 1);
		var nPmtVersion = _abWorkerHeap[pBegin + 5] & 62;
		Check(_abWorkerHeap[pBegin + 6] === 0);
		Check(_abWorkerHeap[pBegin + 7] === 0);
		pBegin += 12 + (_dvHeap.getUint16(pBegin + 10) & 4095);
		var nVideoPid = -1, nAudioPid = -1, nMetadataPid = -1;
		while (pBegin !== pEndSection) {
			var pDescriptor = pBegin + 5;
			Check(pDescriptor <= pEndSection);
			var nElementaryPid = _dvHeap.getUint16(pBegin + 1) & 8191;
			Check(nElementaryPid >= 16 && nElementaryPid <= 8190);
			var nEsInfoLength = _dvHeap.getUint16(pBegin + 3) & 4095;
			Check(pDescriptor + nEsInfoLength <= pEndSection);
			switch (_abWorkerHeap[pBegin]) {
			  case 27:
				if (nVideoPid === -1) {
					nVideoPid = nElementaryPid;
				} else {
					m_Log.Warn(`Найден дополнительный видеопоток PID=${nElementaryPid}`);
				}
				break;

			  case 15:
				if (nAudioPid === -1) {
					nAudioPid = nElementaryPid;
				} else {
					m_Log.Warn(`Найден дополнительный аудиопоток PID=${nElementaryPid}`);
				}
				break;

			  case 21:
				if (nEsInfoLength === 15 && _abWorkerHeap[pDescriptor] === 38 && _abWorkerHeap[pDescriptor + 1] === 13 && _abWorkerHeap[pDescriptor + 2] === 255 && _abWorkerHeap[pDescriptor + 3] === 255 && _abWorkerHeap[pDescriptor + 4] === 73 && _abWorkerHeap[pDescriptor + 5] === 68 && _abWorkerHeap[pDescriptor + 6] === 51 && _abWorkerHeap[pDescriptor + 7] === 32 && _abWorkerHeap[pDescriptor + 8] === 255 && _abWorkerHeap[pDescriptor + 9] === 73 && _abWorkerHeap[pDescriptor + 10] === 68 && _abWorkerHeap[pDescriptor + 11] === 51 && _abWorkerHeap[pDescriptor + 12] === 32) {
					if (nMetadataPid === -1) {
						nMetadataPid = nElementaryPid;
					} else {
						m_Log.Warn(`Найден дополнительный метапоток PID=${nElementaryPid} metadata_service_id=${_abWorkerHeap[pDescriptor + 13]}`);
					}
				}
			}
			pBegin = pDescriptor + nEsInfoLength;
		}
		this.nPmtVersion = nPmtVersion;
		this.nVideoPid = nVideoPid;
		this.nAudioPid = nAudioPid;
		this.nMetadataPid = nMetadataPid;
	}
	function ParseMetadata() {
		for (var ix = 0; ix < _apStartMetadata.length; ix++) {
			var oID3 = new ID3(_abWorkerHeap, _apStartMetadata[ix], _apStartMetadata[ix + 1] || _trkMetadata.pEndStream);
			for (var sIdField of oID3) {
				if (sIdField === 'TXXX') {
					var {sDescription, sValue} = oID3.ParseTXXX();
					if (sDescription === 'segmentmetadata') {
						var oMetadata = JSON.parse(sValue);
						if (Number.isFinite(oMetadata.transc_r)) {
							Check(oMetadata.transc_r > 14200704e5 && oMetadata.transc_r < 18468864e5);
							_nTimeEncoding = oMetadata.transc_r;
						}
						if (Number.isFinite(oMetadata.stream_offset)) {
							Check(oMetadata.stream_offset >= 0);
							_nPositionBroadcast = oMetadata.stream_offset;
						}
						return;
					}
				}
			}
		}
	}
	function ParseVideoStream() {
		if (_bDiscontinuity) {
			_abSequenceParameterSet = null;
			_abPictureParameterSet = null;
			_abSequenceParameterSetExt = null;
		}
		if (_trkVideo.Empty()) {
			return true;
		}
		var FLAGS_REGULAR_FRAME = 65536;
		var FLAGS_KEY_FRAME = 0;
		Check(_trkVideo.pStartStream > _trkVideo.pStartMemoryStream && _trkVideo.pEndStream > _trkVideo.pStartStream && _trkVideo.pEndSamples > _trkVideo.pStartSamples);
		var pParsedStream = _trkVideo.pStartMemoryStream;
		var pSampleFirstKeyFrame = -1;
		var cNalUnits = 0, cAccessUnits = 0, cSamplesWithoutVCL = 0, cKeyFrames = 0, pSampleLastKeyFrame = -1;
		var pSample = _trkVideo.pStartSamples;
		var pStartNextSample = -1;
		var pStartParsedSample;
		var nFlagsSample;
		var pNalUnitEnd = _fnFindPrefix(_trkVideo.pStartStream, _trkVideo.pEndStream);
		Check(pNalUnitEnd === _trkVideo.pStartStream);
		Check(_aiWorkerHeap[0] > 3);
		for (;;) {
			var cbSizePrefix = pNalUnitEnd === _trkVideo.pEndStream ? 0 : _aiWorkerHeap[0];
			var bStartSample = pNalUnitEnd + cbSizePrefix - Math.min(4, cbSizePrefix) >= pStartNextSample;
			if (bStartSample && pStartNextSample !== -1) {
				if (nFlagsSample === -1) {
					nFlagsSample = FLAGS_REGULAR_FRAME;
					++cSamplesWithoutVCL;
				}
				Check(pParsedStream > pStartParsedSample);
				_dvHeap.setUint32(pSample + SIZE_VIDEO_SAMPLE, pParsedStream - pStartParsedSample);
				_dvHeap.setUint32(pSample + FLAGS_VIDEO_SAMPLE, nFlagsSample);
				pSample += SIZE_STRUCT_VIDEO_SAMPLE;
			}
			if (pNalUnitEnd === _trkVideo.pEndStream) {
				Check(pSample === _trkVideo.pEndSamples);
				break;
			}
			var pNalUnitBegin = pNalUnitEnd + cbSizePrefix;
			pNalUnitEnd = _fnFindPrefix(pNalUnitBegin, _trkVideo.pEndStream);
			Discard(pNalUnitEnd >= pNalUnitBegin);
			if (bStartSample) {
				Check(pSample < _trkVideo.pEndSamples);
				pStartNextSample = _dvHeap.getUint32(pSample + SIZE_VIDEO_SAMPLE);
				pStartParsedSample = pParsedStream;
				nFlagsSample = -1;
				if (cAccessUnits === 1) {
					cAccessUnits = 0;
				}
			}
			if (pNalUnitBegin === pNalUnitEnd) {
				continue;
			}
			++cNalUnits;
			var nNalRefIdc = _abWorkerHeap[pNalUnitBegin] & 224;
			Discard(nNalRefIdc < 128);
			switch (_abWorkerHeap[pNalUnitBegin] & 31) {
			  case 1:
			  case 2:
			  case 3:
			  case 4:
				Check(nFlagsSample !== FLAGS_KEY_FRAME);
				nFlagsSample = FLAGS_REGULAR_FRAME;
				break;

			  case 5:
				Check(nNalRefIdc !== 0);
				if (nFlagsSample !== FLAGS_KEY_FRAME) {
					Check(nFlagsSample !== FLAGS_REGULAR_FRAME);
					nFlagsSample = FLAGS_KEY_FRAME;
					if (pSampleFirstKeyFrame === -1) {
						pSampleFirstKeyFrame = pSample;
					}
					pSampleLastKeyFrame = pSample;
					++cKeyFrames;
				}
				break;

			  case 6:
				Check(nNalRefIdc === 0);
				break;

			  case 7:
				Check(nNalRefIdc !== 0);
				if (_bDiscontinuity && (pSampleFirstKeyFrame === -1 || _abSequenceParameterSet === null)) {
					_abSequenceParameterSet = _abWorkerHeap.slice(pNalUnitBegin, pNalUnitEnd);
				}
				continue;

			  case 8:
				Check(nNalRefIdc !== 0);
				if (_bDiscontinuity && (pSampleFirstKeyFrame === -1 || _abPictureParameterSet === null)) {
					_abPictureParameterSet = _abWorkerHeap.slice(pNalUnitBegin, pNalUnitEnd);
				}
				continue;

			  case 9:
				Check(nNalRefIdc === 0);
				++cAccessUnits;
				continue;

			  case 10:
				Check(nNalRefIdc === 0);
				continue;

			  case 11:
				Check(nNalRefIdc === 0);
				Check(false);
				continue;

			  case 12:
				Check(nNalRefIdc === 0);
				continue;

			  case 13:
				Check(nNalRefIdc !== 0);
				Check(false);
				if (_bDiscontinuity && (pSampleFirstKeyFrame === -1 || _abSequenceParameterSetExt === null)) {
					_abSequenceParameterSetExt = _abWorkerHeap.slice(pNalUnitBegin, pNalUnitEnd);
				}
				continue;
			}
			var cbNalUnit = pNalUnitEnd - pNalUnitBegin;
			_dvHeap.setUint32(pParsedStream, cbNalUnit);
			pParsedStream += 4;
			Check(pParsedStream < pNalUnitBegin);
			_abWorkerHeap.copyWithin(pParsedStream, pNalUnitBegin, pNalUnitEnd);
			pParsedStream += cbNalUnit;
		}
		_trkVideo.pStartStream = _trkVideo.pStartMemoryStream;
		_trkVideo.pEndStream = pParsedStream;
		m_Log.Info('NalUnits=' + cNalUnits + ' КлючКадров=' + cKeyFrames + ' ПервКлючКадр=' + _trkVideo.GetNumberSample(pSampleFirstKeyFrame) + ' ПослКлючКадр=' + _trkVideo.GetNumberSample(pSampleLastKeyFrame));
		if (cSamplesWithoutVCL !== 0) {
			m_Log.Warn(`Видеосемплов без VCL NAL unit: ${cSamplesWithoutVCL}`);
		}
		if (cAccessUnits > 1) {
			m_Log.Warn('Несколько access unit в одном видеосемпле');
		}
		if (_bDiscontinuity) {
			if (pSampleFirstKeyFrame === -1 || _abSequenceParameterSet === null || _abPictureParameterSet === null) {
				m_Log.Warn(`Сегмент не годится для воспроизведения: не найден IDR ${pSampleFirstKeyFrame === -1}, не найден SPS ${_abSequenceParameterSet === null}, не найден PPS ${_abPictureParameterSet === null}`);
				return false;
			}
			var abCopy = _abSequenceParameterSet.slice();
			var obj = RemoveEmulationPreventionBytesFromNalUnit(abCopy, 0, abCopy.length);
			ParseSequenceParameterSet(abCopy, obj.pStartRBSP, obj.pEndRBSP);
		} else if (DO_FIRST_FRAME_KEY && pSampleFirstKeyFrame !== _trkVideo.pStartSamples) {
			m_Log.Warn('Делаю первый видеосемпл ключевым');
			_dvHeap.setUint32(_trkVideo.pStartSamples + FLAGS_VIDEO_SAMPLE, FLAGS_KEY_FRAME);
		}
		return true;
	}
	function ParseSequenceParameterSet(abStream, pBegin, pEnd) {
		_nProfileIndication = abStream[pBegin];
		_nConstraintSetFlag = abStream[pBegin + 1];
		_nLevelIndication = abStream[pBegin + 2];
		var oStreamBits = new StreamBits(abStream, pBegin + 3, pEnd);
		oStreamBits.SkipEcg();
		var nSeparateColourPlaneFlag = 0;
		_nChromaFormatIndication = 1;
		_nBitDepthLumaMinus8 = 0;
		_nBitDepthChromaMinus8 = 0;
		switch (_nProfileIndication) {
		  case 183:
			_nChromaFormatIndication = 0;
			break;

		  case 100:
		  case 110:
		  case 122:
		  case 244:
		  case 44:
		  case 83:
		  case 86:
		  case 118:
		  case 128:
		  case 138:
		  case 139:
		  case 134:
			_nChromaFormatIndication = oStreamBits.ReadUnsignedEcg();
			Check(_nChromaFormatIndication <= 3);
			if (_nChromaFormatIndication === 3) {
				nSeparateColourPlaneFlag = oStreamBits.ReadBits(1);
			}
			_nBitDepthLumaMinus8 = oStreamBits.ReadUnsignedEcg();
			Check(_nBitDepthLumaMinus8 <= 6);
			_nBitDepthChromaMinus8 = oStreamBits.ReadUnsignedEcg();
			Check(_nBitDepthChromaMinus8 <= 6);
			oStreamBits.SkipBits(1);
			if (oStreamBits.ReadBits(1) !== 0) {
				for (var i = 0, ic = _nChromaFormatIndication !== 3 ? 8 : 12; i < ic; ++i) {
					if (oStreamBits.ReadBits(1) !== 0) {
						var nLastScale = 8, nNextScale = 8;
						for (var j = 0, jc = i < 6 ? 16 : 64; j < jc; ++j) {
							if (nNextScale !== 0) {
								nNextScale = (nLastScale + oStreamBits.ReadSignedEcg() + 256) % 256;
							}
							if (nNextScale !== 0) {
								nLastScale = nNextScale;
							}
						}
					}
				}
			}
		}
		oStreamBits.SkipEcg();
		switch (oStreamBits.ReadUnsignedEcg()) {
		  case 0:
			oStreamBits.SkipEcg();
			break;

		  case 1:
			oStreamBits.SkipBits(1);
			oStreamBits.SkipEcg();
			oStreamBits.SkipEcg();
			for (i = 0, ic = oStreamBits.ReadUnsignedEcg(); i < ic; ++i) {
				oStreamBits.SkipEcg();
			}
		}
		_nMaxNumberReferenceFrames = oStreamBits.ReadUnsignedEcg();
		oStreamBits.SkipBits(1);
		var nPictureWidthInMacroblocks = oStreamBits.ReadUnsignedEcg() + 1;
		var nPictureHeightInMapUnits = oStreamBits.ReadUnsignedEcg() + 1;
		var nFrameMacroblocksOnlyFlag = oStreamBits.ReadBits(1);
		if (nFrameMacroblocksOnlyFlag === 0) {
			oStreamBits.SkipBits(1);
		}
		oStreamBits.SkipBits(1);
		var nFrameCropLeftOffset = 0;
		var nFrameCropRightOffset = 0;
		var nFrameCropTopOffset = 0;
		var nFrameCropBottomOffset = 0;
		if (oStreamBits.ReadBits(1) !== 0) {
			nFrameCropLeftOffset = oStreamBits.ReadUnsignedEcg();
			nFrameCropRightOffset = oStreamBits.ReadUnsignedEcg();
			nFrameCropTopOffset = oStreamBits.ReadUnsignedEcg();
			nFrameCropBottomOffset = oStreamBits.ReadUnsignedEcg();
		}
		_nFrameRate = 0;
		_nRange = -1;
		if (oStreamBits.ReadBits(1) !== 0) {
			var nAspectRatioIndication;
			if (oStreamBits.ReadBits(1) !== 0) {
				nAspectRatioIndication = oStreamBits.ReadBits(8);
				if (nAspectRatioIndication === 255) {
					oStreamBits.ReadBits(16);
					oStreamBits.ReadBits(16);
				}
			}
			if (oStreamBits.ReadBits(1) !== 0) {
				oStreamBits.SkipBits(1);
			}
			if (oStreamBits.ReadBits(1) !== 0) {
				oStreamBits.ReadBits(3);
				_nRange = oStreamBits.ReadBits(1);
				if (oStreamBits.ReadBits(1) !== 0) {
					oStreamBits.SkipBits(8 + 8 + 8);
				}
			}
			if (oStreamBits.ReadBits(1) !== 0) {
				oStreamBits.SkipEcg();
				oStreamBits.SkipEcg();
			}
			var nNumUnitsInTick, nTimeScale, nFixedFrameRateFlag;
			if (oStreamBits.ReadBits(1) !== 0) {
				nNumUnitsInTick = oStreamBits.ReadBits(32);
				nTimeScale = oStreamBits.ReadBits(32);
				nFixedFrameRateFlag = oStreamBits.ReadBits(1);
				_nFrameRate = nTimeScale / nNumUnitsInTick / (nFixedFrameRateFlag === 0 ? -2 : 2);
			}
		}
		var nCropUnitX = 1;
		var nCropUnitY = 1;
		if (nSeparateColourPlaneFlag === 0 && _nChromaFormatIndication !== 0) {
			nCropUnitX = _nChromaFormatIndication === 3 ? 1 : 2;
			nCropUnitY = _nChromaFormatIndication === 1 ? 2 : 1;
		}
		if (nFrameMacroblocksOnlyFlag === 0) {
			nCropUnitY += nCropUnitY;
			nPictureHeightInMapUnits += nPictureHeightInMapUnits;
		}
		_nWidthPicture = nPictureWidthInMacroblocks * 16 - nCropUnitX * nFrameCropRightOffset - nCropUnitX * nFrameCropLeftOffset;
		_nHeightPicture = nPictureHeightInMapUnits * 16 - nCropUnitY * nFrameCropBottomOffset - nCropUnitY * nFrameCropTopOffset;
		_bInterlaced = nFrameMacroblocksOnlyFlag === 0;
	}
	function RemoveEmulationPreventionBytesFromNalUnit(abStream, pBegin, pEnd) {
		Check(pBegin < pEnd);
		var nNalUnitType = abStream[pBegin++] & 31;
		if (nNalUnitType === 14 || nNalUnitType === 20 || nNalUnitType === 21) {
			Check(pBegin < pEnd);
			pBegin += nNalUnitType === 21 && (abStream[pBegin] & 128) != 0 ? 2 : 3;
			Check(pBegin <= pEnd);
		}
		var pStartRBSP = pBegin;
		var pEnd2 = pEnd - 2;
		while (pBegin < pEnd2) {
			if (abStream[pBegin++] === 0 && abStream[pBegin++] === 0) {
				var nThirdBytes = abStream[pBegin++];
				Check(nThirdBytes >= 3);
				if (nThirdBytes === 3) {
					var pDecodedStream = pBegin - 1;
					Check(pBegin === pEnd || abStream[pBegin] <= 3);
					while (pBegin < pEnd2) {
						if ((abStream[pDecodedStream++] = abStream[pBegin++]) === 0 && (abStream[pDecodedStream++] = abStream[pBegin++]) === 0) {
							nThirdBytes = abStream[pDecodedStream++] = abStream[pBegin++];
							Check(nThirdBytes >= 3);
							if (nThirdBytes === 3) {
								--pDecodedStream;
								Check(pBegin === pEnd || abStream[pBegin] <= 3);
							}
						}
					}
					while (pBegin !== pEnd) {
						var nLastBytes = abStream[pDecodedStream++] = abStream[pBegin++];
					}
					Check(nLastBytes !== 0);
					return {
						pStartRBSP,
						pEndRBSP: pDecodedStream
					};
				}
			}
		}
		Check(pBegin === pEnd || abStream[pEnd - 1] !== 0);
		return {
			pStartRBSP,
			pEndRBSP: pEnd
		};
	}
	function ParseAudioStream() {
		if (_trkAudio.Empty()) {
			return true;
		}
		var ADTS_HEADER_SIZE = 7;
		Check(_trkAudio.pEndStream > _trkAudio.pStartStream && _trkAudio.pEndSamples === _trkAudio.pStartSamples);
		if (_bDiscontinuity) {
			Check(_trkAudio.GetSizeStream() > ADTS_HEADER_SIZE);
			ParseAdtsFixedHeader(_dvHeap.getUint32(_trkAudio.pStartStream));
		}
		var pAdtsFrame = _trkAudio.pStartStream;
		var pParsedStream = _trkAudio.pStartStream;
		var pSample = _trkAudio.pStartSamples;
		var pEndStream = _trkAudio.pEndStream - ADTS_HEADER_SIZE;
		var pEndMemorySamples = _trkAudio.pEndMemorySamples - SIZE_STRUCT_AUDIO_SAMPLE;
		while (pAdtsFrame < pEndStream) {
			Check(pSample <= pEndMemorySamples);
			Check(_abWorkerHeap[pAdtsFrame] === 255 && _abWorkerHeap[pAdtsFrame + 1] === 241);
			Check((_abWorkerHeap[pAdtsFrame + 6] & 3) == 0);
			var cbAdtsFrame = _dvHeap.getUint32(pAdtsFrame + 3) >> 13 & 8191;
			var pNextAdtsFrame = pAdtsFrame + cbAdtsFrame;
			Check(cbAdtsFrame > ADTS_HEADER_SIZE && pNextAdtsFrame <= _trkAudio.pEndStream);
			_abWorkerHeap.copyWithin(pParsedStream, pAdtsFrame + ADTS_HEADER_SIZE, pNextAdtsFrame);
			cbAdtsFrame -= ADTS_HEADER_SIZE;
			pParsedStream += cbAdtsFrame;
			_dvHeap.setUint32(pSample, cbAdtsFrame);
			pSample += SIZE_STRUCT_AUDIO_SAMPLE;
			pAdtsFrame = pNextAdtsFrame;
		}
		Check(pAdtsFrame === _trkAudio.pEndStream);
		_trkAudio.pEndStream = pParsedStream;
		_trkAudio.pEndSamples = pSample;
		var nDurationAudioSample = LENGTH_AUDIO_SAMPLE / _nSampleRate;
		var nDurationAudioSegment = _trkAudio.GetCountSamples() * nDurationAudioSample;
		_nDtsEndAudioSegment = _trkAudio.nDtsStart + Math.round(nDurationAudioSegment * TS_TIMESCALE);
		_nBitrateSound = _trkAudio.GetSizeStream() * 8 / 1e3 / nDurationAudioSegment;
		m_Log.Info(`DtsEndAudSegment=${(_nDtsEndAudioSegment / TS_TIMESCALE).toFixed(5)}` + ` ДлитАудСегмента=${(nDurationAudioSegment * 1e3).toFixed(2)}мс` + ` ДлитАудСемпла=${(nDurationAudioSample * 1e3).toFixed(2)}мс`);
		return true;
	}
	function ParseAdtsFixedHeader(nAdtsFixedHeader) {
		Check((nAdtsFixedHeader & 4294901760) == (4293984256 | 0));
		_nAudioObjectType = (nAdtsFixedHeader >> 14 & 3) + 1;
		Check(_nAudioObjectType === 2);
		_anDecoderSpecificInfo[0] = _nAudioObjectType << 3;
		var nIndexSampleRate = nAdtsFixedHeader >> 10 & 15;
		_nSampleRate = RATE_SAMPLING[nIndexSampleRate];
		Check(_nSampleRate !== void 0);
		_anDecoderSpecificInfo[0] |= nIndexSampleRate >> 1;
		_anDecoderSpecificInfo[1] = nIndexSampleRate << 7 & 128;
		_nCountChannels = nAdtsFixedHeader >> 6 & 7;
		Check(_nCountChannels !== 0);
		_anDecoderSpecificInfo[1] |= _nCountChannels << 3;
		m_Log[_nAudioObjectType !== 2 || _nSampleRate < 44100 || _nCountChannels > 2 ? 'Warn' : 'Info'](`AudioObjectType=${_nAudioObjectType} ЧастотаДискретизации=${_nSampleRate} КоличествоКаналов=${_nCountChannels}`);
	}
	function GetTitleCodecs() {
		var str = 'video/mp4;codecs="';
		if (!_trkVideo.Empty()) {
			str += `avc1.${`0${_nProfileIndication.toString(16)}`.slice(-2).toUpperCase()}${`0${_nConstraintSetFlag.toString(16)}`.slice(-2).toUpperCase()}${`0${_nLevelIndication.toString(16)}`.slice(-2).toUpperCase()}`;
		}
		if (!_trkVideo.Empty() && !_trkAudio.Empty()) {
			str += ',';
		}
		if (!_trkAudio.Empty()) {
			str += `mp4a.40.${_nAudioObjectType}`;
		}
		return str + '"';
	}
	function CreateSegmentInit() {
		var cbSize = 1100 + (_abSequenceParameterSet === null ? 0 : _abSequenceParameterSet.length) + (_abPictureParameterSet === null ? 0 : _abPictureParameterSet.length) + (_abSequenceParameterSetExt === null ? 0 : _abSequenceParameterSetExt.length) + (_trkAudio.Empty() ? 0 : _anDecoderSpecificInfo.length);
		var abSegment = new Uint8Array(cbSize);
		var dvSegment = CreateDataView(abSegment);
		var oSegment = new IsoBaseMedia(abSegment, dvSegment, 0);
		oSegment.AddBox('ftyp', [ 105, 115, 111, 54, 0, 0, 0, 0, 97, 118, 99, 49 ]);
		oSegment.AddBox('moov', () => {
			oSegment.AddFullBox('mvhd', 1, 0, [ 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 255, 255, 255, 255, 255, 255, 255, 255, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 64, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255 ]);
			oSegment.AddBox('mvex', () => {
				if (!_trkVideo.Empty()) {
					oSegment.AddFullBox('trex', 0, 0, 20);
					oSegment.dvBuffer.setUint32(oSegment.pEnd - 20, NUMBER_VIDEO_TRACK);
					oSegment.dvBuffer.setUint32(oSegment.pEnd - 16, 1);
				}
				if (!_trkAudio.Empty()) {
					oSegment.AddFullBox('trex', 0, 0, 20);
					oSegment.dvBuffer.setUint32(oSegment.pEnd - 20, NUMBER_AUDIO_TRACK);
					oSegment.dvBuffer.setUint32(oSegment.pEnd - 16, 1);
					oSegment.dvBuffer.setUint32(oSegment.pEnd - 12, LENGTH_AUDIO_SAMPLE);
				}
			});
			if (!_trkVideo.Empty()) {
				AddTrackInSegmentInit(true, oSegment);
			}
			if (!_trkAudio.Empty()) {
				AddTrackInSegmentInit(false, oSegment);
			}
		});
		return oSegment.Finish();
	}
	function AddTrackInSegmentInit(bVideo, oSegment) {
		oSegment.AddBox('trak', () => {
			oSegment.AddFullBox('tkhd', 0, 3, 80);
			oSegment.abBuffer[oSegment.pEnd - 64] = 255;
			oSegment.abBuffer[oSegment.pEnd - 63] = 255;
			oSegment.abBuffer[oSegment.pEnd - 62] = 255;
			oSegment.abBuffer[oSegment.pEnd - 61] = 255;
			oSegment.abBuffer[oSegment.pEnd - 43] = 1;
			oSegment.abBuffer[oSegment.pEnd - 27] = 1;
			oSegment.abBuffer[oSegment.pEnd - 12] = 64;
			if (bVideo) {
				oSegment.dvBuffer.setUint32(oSegment.pEnd - 72, NUMBER_VIDEO_TRACK);
				oSegment.dvBuffer.setUint16(oSegment.pEnd - 8, _nWidthPicture);
				oSegment.dvBuffer.setUint16(oSegment.pEnd - 4, _nHeightPicture);
			} else {
				oSegment.dvBuffer.setUint32(oSegment.pEnd - 72, NUMBER_AUDIO_TRACK);
				oSegment.dvBuffer.setUint16(oSegment.pEnd - 48, 256);
			}
			oSegment.AddBox('mdia', () => {
				oSegment.AddFullBox('mdhd', 0, 0, 20);
				oSegment.dvBuffer.setUint32(oSegment.pEnd - 12, bVideo ? TS_TIMESCALE : _nSampleRate);
				oSegment.abBuffer[oSegment.pEnd - 8] = 255;
				oSegment.abBuffer[oSegment.pEnd - 7] = 255;
				oSegment.abBuffer[oSegment.pEnd - 6] = 255;
				oSegment.abBuffer[oSegment.pEnd - 5] = 255;
				oSegment.abBuffer[oSegment.pEnd - 4] = 85;
				oSegment.abBuffer[oSegment.pEnd - 3] = 196;
				oSegment.AddFullBox('hdlr', 0, 0, 21);
				if (bVideo) {
					oSegment.abBuffer[oSegment.pEnd - 17] = 118;
					oSegment.abBuffer[oSegment.pEnd - 16] = 105;
					oSegment.abBuffer[oSegment.pEnd - 15] = 100;
					oSegment.abBuffer[oSegment.pEnd - 14] = 101;
				} else {
					oSegment.abBuffer[oSegment.pEnd - 17] = 115;
					oSegment.abBuffer[oSegment.pEnd - 16] = 111;
					oSegment.abBuffer[oSegment.pEnd - 15] = 117;
					oSegment.abBuffer[oSegment.pEnd - 14] = 110;
				}
				oSegment.AddBox('minf', () => {
					if (bVideo) {
						oSegment.AddFullBox('vmhd', 0, 1, 8);
					} else {
						oSegment.AddFullBox('smhd', 0, 0, 4);
					}
					oSegment.AddBox('dinf', () => {
						oSegment.AddFullBox('dref', 0, 0, () => {
							oSegment.dvBuffer.setUint32(oSegment.pEnd, 1);
							oSegment.pEnd += 4;
							oSegment.AddFullBox('url ', 0, 1, 0);
						});
					});
					oSegment.AddBox('stbl', () => {
						oSegment.AddFullBox('stsd', 0, 0, () => {
							oSegment.dvBuffer.setUint32(oSegment.pEnd, 1);
							oSegment.pEnd += 4;
							if (bVideo) {
								oSegment.AddBox('avc1', () => {
									oSegment.dvBuffer.setUint16(oSegment.pEnd + 6, 1);
									oSegment.dvBuffer.setUint16(oSegment.pEnd + 24, _nWidthPicture);
									oSegment.dvBuffer.setUint16(oSegment.pEnd + 26, _nHeightPicture);
									oSegment.dvBuffer.setUint32(oSegment.pEnd + 28, 4718592);
									oSegment.dvBuffer.setUint32(oSegment.pEnd + 32, 4718592);
									oSegment.dvBuffer.setUint16(oSegment.pEnd + 40, 1);
									oSegment.dvBuffer.setUint16(oSegment.pEnd + 74, 24);
									oSegment.dvBuffer.setUint16(oSegment.pEnd + 76, 65535);
									oSegment.pEnd += 78;
									oSegment.AddBox('avcC', () => {
										oSegment.abBuffer[oSegment.pEnd] = 1;
										oSegment.abBuffer[oSegment.pEnd + 1] = _nProfileIndication;
										oSegment.abBuffer[oSegment.pEnd + 2] = _nConstraintSetFlag;
										oSegment.abBuffer[oSegment.pEnd + 3] = _nLevelIndication;
										oSegment.abBuffer[oSegment.pEnd + 4] = 255;
										oSegment.abBuffer[oSegment.pEnd + 5] = 225;
										oSegment.dvBuffer.setUint16(oSegment.pEnd + 6, _abSequenceParameterSet.length);
										oSegment.CopyFromBuffer(oSegment.pEnd + 8, _abSequenceParameterSet);
										oSegment.abBuffer[oSegment.pEnd] = 1;
										oSegment.dvBuffer.setUint16(oSegment.pEnd + 1, _abPictureParameterSet.length);
										oSegment.CopyFromBuffer(oSegment.pEnd + 3, _abPictureParameterSet);
										switch (_nProfileIndication) {
										  case 100:
										  case 110:
										  case 122:
										  case 144:
											oSegment.abBuffer[oSegment.pEnd] = 252 | _nChromaFormatIndication;
											oSegment.abBuffer[oSegment.pEnd + 1] = 248 | _nBitDepthLumaMinus8;
											oSegment.abBuffer[oSegment.pEnd + 2] = 248 | _nBitDepthChromaMinus8;
											if (_abSequenceParameterSetExt === null) {
												oSegment.pEnd += 4;
											} else {
												oSegment.abBuffer[oSegment.pEnd + 3] = 1;
												oSegment.dvBuffer.setUint16(oSegment.pEnd + 4, _abSequenceParameterSetExt.length);
												oSegment.CopyFromBuffer(oSegment.pEnd + 6, _abSequenceParameterSetExt);
											}
										}
									});
								});
							} else {
								oSegment.AddBox('mp4a', () => {
									oSegment.dvBuffer.setUint16(oSegment.pEnd + 6, 1);
									oSegment.dvBuffer.setUint16(oSegment.pEnd + 16, _nCountChannels === 1 ? 1 : 2);
									oSegment.dvBuffer.setUint16(oSegment.pEnd + 18, 16);
									oSegment.dvBuffer.setUint32(oSegment.pEnd + 24, _nSampleRate << 16);
									oSegment.pEnd += 28;
									oSegment.AddFullBox('esds', 0, 0, () => {
										oSegment.abBuffer[oSegment.pEnd] = 3;
										oSegment.abBuffer[oSegment.pEnd + 1] = 23 + _anDecoderSpecificInfo.length;
										oSegment.dvBuffer.setUint16(oSegment.pEnd + 2, 1);
										oSegment.abBuffer[oSegment.pEnd + 5] = 4;
										oSegment.abBuffer[oSegment.pEnd + 6] = 15 + _anDecoderSpecificInfo.length;
										oSegment.abBuffer[oSegment.pEnd + 7] = 64;
										oSegment.abBuffer[oSegment.pEnd + 8] = 21;
										oSegment.abBuffer[oSegment.pEnd + 20] = 5;
										oSegment.abBuffer[oSegment.pEnd + 21] = _anDecoderSpecificInfo.length;
										oSegment.CopyFromArray(oSegment.pEnd + 22, _anDecoderSpecificInfo);
										oSegment.abBuffer[oSegment.pEnd] = 6;
										oSegment.abBuffer[oSegment.pEnd + 1] = 1;
										oSegment.abBuffer[oSegment.pEnd + 2] = 2;
										oSegment.pEnd += 3;
									});
								});
							}
						});
						oSegment.AddFullBox('stts', 0, 0, 4);
						oSegment.AddFullBox('stsc', 0, 0, 4);
						oSegment.AddFullBox('stco', 0, 0, 4);
						oSegment.AddFullBox('stsz', 0, 0, 8);
					});
				});
			});
		});
	}
	function CreateMediaSegment(abMediaSegment) {
		var dvMediaSegment = CreateDataView(abMediaSegment);
		var oSegment = new IsoBaseMedia(abMediaSegment, dvMediaSegment, 0);
		var pOffsetVideoData, pOffsetAudioData;
		oSegment.AddBox('moof', () => {
			oSegment.AddFullBox('mfhd', 0, 0, 4);
			dvMediaSegment.setUint32(oSegment.pEnd - 4, 0);
			if (!_trkVideo.Empty()) {
				oSegment.AddBox('traf', () => {
					oSegment.AddFullBox('tfhd', 0, 131072, 4);
					dvMediaSegment.setUint32(oSegment.pEnd - 4, NUMBER_VIDEO_TRACK);
					oSegment.AddFullBox('tfdt', 1, 0, 8);
					abMediaSegment.setUint64(oSegment.pEnd - 8, _trkVideo.nDtsStart);
					oSegment.AddFullBox('trun', 1, 3841, () => {
						dvMediaSegment.setUint32(oSegment.pEnd, _trkVideo.GetCountSamples());
						pOffsetVideoData = oSegment.pEnd + 4;
						oSegment.CopyFromBuffer(oSegment.pEnd + 8, _abWorkerHeap, _trkVideo.pStartSamples, _trkVideo.pEndSamples);
					});
				});
			}
			if (!_trkAudio.Empty()) {
				oSegment.AddBox('traf', () => {
					oSegment.AddFullBox('tfhd', 0, 131072, 4);
					dvMediaSegment.setUint32(oSegment.pEnd - 4, NUMBER_AUDIO_TRACK);
					oSegment.AddFullBox('tfdt', 1, 0, 8);
					abMediaSegment.setUint64(oSegment.pEnd - 8, Math.round(_trkAudio.nDtsStart / TS_TIMESCALE * _nSampleRate));
					oSegment.AddFullBox('trun', 1, 513, () => {
						dvMediaSegment.setUint32(oSegment.pEnd, _trkAudio.GetCountSamples());
						pOffsetAudioData = oSegment.pEnd + 4;
						oSegment.CopyFromBuffer(oSegment.pEnd + 8, _abWorkerHeap, _trkAudio.pStartSamples, _trkAudio.pEndSamples);
					});
				});
			}
		});
		oSegment.AddBox('mdat', () => {
			if (!_trkVideo.Empty()) {
				dvMediaSegment.setInt32(pOffsetVideoData, oSegment.pEnd - oSegment.pBegin);
				oSegment.CopyFromBuffer(oSegment.pEnd, _abWorkerHeap, _trkVideo.pStartStream, _trkVideo.pEndStream);
			}
			if (!_trkAudio.Empty()) {
				dvMediaSegment.setInt32(pOffsetAudioData, oSegment.pEnd - oSegment.pBegin);
				oSegment.CopyFromBuffer(oSegment.pEnd, _abWorkerHeap, _trkAudio.pStartStream, _trkAudio.pEndStream);
			}
		});
		return oSegment.Finish();
	}
	function SendConvertedSegment(abMediaSegment) {
		var abufTransfer = void 0;
		var oData = {
			nConvertedIn: _nConvertedIn,
			bRejected: _bRejected,
			bLossVideo: _bLossVideo,
			bLossSound: _bLossSound,
			nMinDurationVideoSample: _nMinDurationVideoSample / TS_TIMESCALE * 1e3,
			nMaxDurationVideoSample: _nMaxDurationVideoSample / TS_TIMESCALE * 1e3,
			nAvgDurationVideoSample: _nAvgDurationVideoSample / TS_TIMESCALE * 1e3,
			nBitrateSound: _nBitrateSound,
			nPositionEncoding: _nPositionEncoding,
			nPositionBroadcast: _nPositionBroadcast,
			nTimeEncoding: _nTimeEncoding
		};
		if (abMediaSegment) {
			oData.abMediaSegment = CreateMediaSegment(abMediaSegment);
			oData.bHasVideo = !_trkVideo.Empty();
			oData.bHasSound = !_trkAudio.Empty();
			abufTransfer = [ oData.abMediaSegment.buffer ];
			if (_bDiscontinuity) {
				oData.abSegmentInit = CreateSegmentInit();
				oData.sCodecs = GetTitleCodecs();
				oData.nProfileIndication = _nProfileIndication;
				oData.nConstraintSetFlag = _nConstraintSetFlag;
				oData.nLevelIndication = _nLevelIndication;
				oData.nMaxNumberReferenceFrames = _nMaxNumberReferenceFrames;
				oData.nWidthPicture = _nWidthPicture;
				oData.nHeightPicture = _nHeightPicture;
				oData.nFrameRate = _nFrameRate;
				oData.nRange = _nRange;
				oData.bInterlaced = _bInterlaced;
				oData.nAudioObjectType = _nAudioObjectType;
				oData.nSampleRate = _nSampleRate;
				oData.nCountChannels = _nCountChannels;
				abufTransfer.push(oData.abSegmentInit.buffer);
			}
			_oRawSegment.bDiscontinuity = _bDiscontinuity;
			m_Log.Info(`Отправляю сегмент Разрыв=${_bDiscontinuity} Размер=${(oData.abMediaSegment.length / 1024 / 1024).toFixed(2)}bytes`);
		}
		_oRawSegment.vData = oData;
		m_Log.Send();
		SendResult(abufTransfer);
	}
	function StitchSegments() {
		if (_bDiscontinuity) {
			return;
		}
		var nDeviationDtsVideo = 0, nOverlapDtsVideo = 1, nDeviationDtsAudio = 0;
		if (!_trkVideo.Empty()) {
			nDeviationDtsVideo = _trkVideo.nDtsStart - _nDtsEndPreviousVideoSegment;
			nOverlapDtsVideo = _trkVideo.nDtsStart - _nDtsLastVideoSamplePreviousVideoSegment;
		}
		if (!_trkAudio.Empty()) {
			nDeviationDtsAudio = _trkAudio.nDtsStart - _nDtsEndPreviousAudioSegment;
		}
		if (nOverlapDtsVideo <= 0 || nDeviationDtsAudio < -TS_TIMESCALE * .1) {
			m_Log.Warn(`Добавлен разрыв: ОтклонениеВДВидео=${Ms(nDeviationDtsVideo)} ПерекрытиеВДВидео=${Ms(nOverlapDtsVideo)} ОтклонениеВДАудио=${nDeviationDtsAudio}`);
			_bDiscontinuity = true;
			return;
		}
		if (Math.abs(nDeviationDtsVideo) > TS_TIMESCALE * .002 || Math.abs(nDeviationDtsAudio) > 2) {
			m_Log.Warn(`DeviationDtsVideo=${Ms(nDeviationDtsVideo)} ПерекрытиеВДВидео=${Ms(nOverlapDtsVideo)} ОтклонениеВДАудио=${nDeviationDtsAudio}`);
		}
		if (nDeviationDtsVideo > TS_TIMESCALE * .01) {
			_bLossVideo = true;
		}
		if (nDeviationDtsAudio > TS_TIMESCALE * .1) {
			_bLossSound = true;
		}
	}
	function CalculateDurationLastVideoSample() {
		var cVideoSamples = _trkVideo.GetCountSamples();
		if (cVideoSamples === 0) {
			return;
		}
		var nDuration;
		if (cVideoSamples === 1) {
			nDuration = _trkAudio.Empty() ? Math.round(TS_TIMESCALE / 30) : _nDtsEndAudioSegment - _trkAudio.nDtsStart;
		} else {
			nDuration = _dvHeap.getUint32(_trkVideo.pEndSamples - SIZE_STRUCT_VIDEO_SAMPLE * 2 + DURATION_VIDEO_SAMPLE);
			var pSample = _trkVideo.pEndSamples - SIZE_STRUCT_VIDEO_SAMPLE;
			var nDecodeTs = 0;
			var nPtsLastVideoSample = _dvHeap.getInt32(pSample + PTS_VIDEO_SAMPLE);
			for (var ix = Math.min(16, cVideoSamples); --ix != 0; ) {
				pSample -= SIZE_STRUCT_VIDEO_SAMPLE;
				nDecodeTs -= _dvHeap.getUint32(pSample + DURATION_VIDEO_SAMPLE);
				var nPresentTs = nDecodeTs + _dvHeap.getInt32(pSample + PTS_VIDEO_SAMPLE);
				if (nPresentTs > nPtsLastVideoSample) {
					nDuration = Math.min(nDuration, nPresentTs - nPtsLastVideoSample);
				}
			}
		}
		m_Log[cVideoSamples === 1 ? 'Warn' : 'Info'](`Длительность последнего видеосемпла ${Ms(nDuration)}`);
		_dvHeap.setUint32(_trkVideo.pEndSamples - SIZE_STRUCT_VIDEO_SAMPLE + DURATION_VIDEO_SAMPLE, nDuration);
		_nDtsEndVideoSegment = _nDtsLastVideoSample + nDuration;
	}
	// ===================================================================
	// fMP4 (CMAF) segments, signalled in the playlist by #EXT-X-MAP.
	// Twitch serves these unencrypted; the browser can play them as is,
	// so there is nothing to convert. We only read what the player needs
	// (codecs, timestamps, statistics) and strip boxes MSE doesn't need.
	// ===================================================================
	var _abInitFMP4 = null;
	var _oInitFMP4 = null;
	var _nEndVideoFMP4 = NaN;
	var _nEndAudioFMP4 = NaN;
	function TypeBox(bytes, pos) {
		return String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
	}
	function IsFMP4(bytes) {
		if (bytes.length < 8) {
			return false;
		}
		var sType = TypeBox(bytes, 4);
		return sType === 'ftyp' || sType === 'styp' || sType === 'moof' || sType === 'emsg' || sType === 'sidx' || sType === 'prft';
	}
	function IterateBoxes(bytes, dv, pBegin, pEnd, fnHandle) {
		for (var pos = pBegin; pos + 8 <= pEnd; ) {
			var byteCount = dv.getUint32(pos), cbHeader = 8;
			if (byteCount === 1) {
				Discard(pos + 16 <= pEnd);
				byteCount = dv.getUint32(pos + 8) * 4294967296 + dv.getUint32(pos + 12);
				cbHeader = 16;
			} else if (byteCount === 0) {
				byteCount = pEnd - pos;
			}
			Discard(byteCount >= cbHeader && pos + byteCount <= pEnd);
			fnHandle(TypeBox(bytes, pos + 4), pos, pos + cbHeader, pos + byteCount);
			pos += byteCount;
		}
	}
	function FindBox(bytes, dv, pBegin, pEnd, sWanted) {
		var oFound = null;
		IterateBoxes(bytes, dv, pBegin, pEnd, (sType, pos, pData, pEndBox) => {
			if (oFound === null && sType === sWanted) {
				oFound = { pData, pEnd: pEndBox };
			}
		});
		return oFound;
	}
	function ParseSizeDescriptor(bytes, pos, pEnd) {
		var byteCount = 0;
		for (var ix = 0; ix < 4; ix++) {
			Discard(pos < pEnd);
			var byteVal = bytes[pos++];
			byteCount = byteCount << 7 | byteVal & 127;
			if (!(byteVal & 128)) {
				break;
			}
		}
		return { byteCount, pos };
	}
	function FindAudioObjectType(bytes, pos, pEnd) {
		// MPEG-4 descriptors inside esds: ES_Descriptor(3) > DecoderConfigDescriptor(4) > DecoderSpecificInfo(5).
		while (pos + 2 <= pEnd) {
			var nTag = bytes[pos];
			var oSize = ParseSizeDescriptor(bytes, pos + 1, pEnd);
			var pData = oSize.pos, pEndDescriptor = Math.min(pData + oSize.byteCount, pEnd);
			if (nTag === 3) {
				var pChildren = pData + 3, nFlags = bytes[pData + 2];
				if (nFlags & 128) {
					pChildren += 2;
				}
				if (nFlags & 64) {
					pChildren += 1 + bytes[pChildren];
				}
				if (nFlags & 32) {
					pChildren += 2;
				}
				return FindAudioObjectType(bytes, pChildren, pEndDescriptor);
			}
			if (nTag === 4) {
				return FindAudioObjectType(bytes, pData + 13, pEndDescriptor);
			}
			if (nTag === 5 && pData < pEndDescriptor) {
				return bytes[pData] >> 3;
			}
			pos = pEndDescriptor;
		}
		return 2;
	}
	function CreateCodecHEVC(bytes, dv, pos, sRecord) {
		// RFC 6381 / ISO 14496-15 Annex E: hvc1.<space><profile>.<compat reversed>.<tier><level>[.<constraint bytes>]
		var nSpace = bytes[pos + 1] >> 6, bHighLevel = (bytes[pos + 1] & 32) !== 0, nProfile = bytes[pos + 1] & 31;
		var nCompat = dv.getUint32(pos + 2), nReverse = 0;
		for (var ix = 0; ix < 32; ix++) {
			nReverse = (nReverse << 1 | nCompat >>> ix & 1) >>> 0;
		}
		var nLevel = bytes[pos + 12];
		var asLimits = [];
		for (var ix = 0; ix < 6; ix++) {
			asLimits.push(bytes[pos + 6 + ix].toString(16).toUpperCase());
		}
		while (asLimits.length !== 0 && asLimits[asLimits.length - 1] === '0') {
			asLimits.pop();
		}
		var sCodec = `${sRecord}.${[ '', 'A', 'B', 'C' ][nSpace]}${nProfile}.${nReverse.toString(16).toUpperCase()}.${bHighLevel ? 'H' : 'L'}${nLevel}`;
		if (asLimits.length !== 0) {
			sCodec += `.${asLimits.join('.')}`;
		}
		var sProfile = { 1: 'Main', 2: 'Main 10', 3: 'Main Still Picture', 4: 'Range Extensions' }[nProfile] || `Profile ${nProfile}`;
		return { sCodec, sCompression: `HEVC ${sProfile} L${(nLevel / 30).toFixed(1)}${bHighLevel ? ' High tier' : ''}` };
	}
	function CreateCodecAV1(bytes, pos) {
		// AV1 codec string: av01.<profile>.<level><tier>.<bitdepth>
		var nProfile = bytes[pos + 1] >> 5, nLevel = bytes[pos + 1] & 31;
		var bHighLevel = (bytes[pos + 2] & 128) !== 0;
		var nDepth = bytes[pos + 2] & 64 ? bytes[pos + 2] & 32 ? 12 : 10 : 8;
		var sCodec = `av01.${nProfile}.${`0${nLevel}`.slice(-2)}${bHighLevel ? 'H' : 'M'}.${`0${nDepth}`.slice(-2)}`;
		var sProfile = [ 'Main', 'High', 'Professional' ][nProfile] || `Profile ${nProfile}`;
		// seq_level_idx: level = 2 + (idx >> 2) . (idx & 3)
		return { sCodec, sCompression: `AV1 ${sProfile} L${2 + (nLevel >> 2)}.${nLevel & 3} ${nDepth}-bit` };
	}
	function ParseInitFMP4(bytes) {
		var dv = CreateDataView(bytes);
		var oInit = { mapTrack: new Map(), oVideo: null, oAudio: null };
		var mapTrex = new Map();
		var moov = FindBox(bytes, dv, 0, bytes.length, 'moov');
		Discard(moov !== null);
		IterateBoxes(bytes, dv, moov.pData, moov.pEnd, (sType, pos, pData, pEnd) => {
			if (sType === 'mvex') {
				IterateBoxes(bytes, dv, pData, pEnd, (sType2, pos2, pData2) => {
					if (sType2 === 'trex') {
						mapTrex.set(dv.getUint32(pData2 + 4), { nDuration: dv.getUint32(pData2 + 12), cbSize: dv.getUint32(pData2 + 16) });
					}
				});
				return;
			}
			if (sType !== 'trak') {
				return;
			}
			var oTrack = { nNumber: 0, nScale: 0, sHandler: '', sRecord: '' };
			var tkhd = FindBox(bytes, dv, pData, pEnd, 'tkhd');
			var mdia = FindBox(bytes, dv, pData, pEnd, 'mdia');
			Discard(tkhd !== null && mdia !== null);
			oTrack.nNumber = dv.getUint32(tkhd.pData + (bytes[tkhd.pData] === 1 ? 20 : 12));
			var mdhd = FindBox(bytes, dv, mdia.pData, mdia.pEnd, 'mdhd');
			var hdlr = FindBox(bytes, dv, mdia.pData, mdia.pEnd, 'hdlr');
			var minf = FindBox(bytes, dv, mdia.pData, mdia.pEnd, 'minf');
			Discard(mdhd !== null && hdlr !== null && minf !== null);
			oTrack.nScale = dv.getUint32(mdhd.pData + (bytes[mdhd.pData] === 1 ? 20 : 12));
			Discard(oTrack.nScale > 0);
			oTrack.sHandler = TypeBox(bytes, hdlr.pData + 8);
			var stbl = FindBox(bytes, dv, minf.pData, minf.pEnd, 'stbl');
			Discard(stbl !== null);
			var stsd = FindBox(bytes, dv, stbl.pData, stbl.pEnd, 'stsd');
			Discard(stsd !== null && dv.getUint32(stsd.pData + 4) >= 1);
			var pRecord = stsd.pData + 8;
			var pDataRecords = pRecord + 8, pEndRecords = pRecord + dv.getUint32(pRecord);
			Discard(pEndRecords <= stsd.pEnd);
			oTrack.sRecord = TypeBox(bytes, pRecord + 4);
			if (oTrack.sRecord === 'encv' || oTrack.sRecord === 'enca' || FindBox(bytes, dv, pData, pEnd, 'sinf') !== null) {
				FinishWorkAndShowMessage('J0219');
			}
			if (oTrack.sHandler === 'vide') {
				oTrack.nWidth = dv.getUint16(pDataRecords + 24);
				oTrack.nHeight = dv.getUint16(pDataRecords + 26);
				var pChildren = pDataRecords + 78;
				if (oTrack.sRecord === 'avc1' || oTrack.sRecord === 'avc3') {
					var avcC = FindBox(bytes, dv, pChildren, pEndRecords, 'avcC');
					Discard(avcC !== null && avcC.pEnd - avcC.pData >= 4);
					oTrack.nProfileIndication = bytes[avcC.pData + 1];
					oTrack.nConstraintSetFlag = bytes[avcC.pData + 2];
					oTrack.nLevelIndication = bytes[avcC.pData + 3];
					oTrack.sCodec = `${oTrack.sRecord}.${[ oTrack.nProfileIndication, oTrack.nConstraintSetFlag, oTrack.nLevelIndication ].map(num => `0${num.toString(16)}`.slice(-2).toUpperCase()).join('')}`;
				} else if (oTrack.sRecord === 'hvc1' || oTrack.sRecord === 'hev1') {
					var hvcC = FindBox(bytes, dv, pChildren, pEndRecords, 'hvcC');
					Discard(hvcC !== null && hvcC.pEnd - hvcC.pData >= 13);
					var obj = CreateCodecHEVC(bytes, dv, hvcC.pData, oTrack.sRecord);
					oTrack.sCodec = obj.sCodec;
					oTrack.sCompressionVideo = obj.sCompression;
				} else if (oTrack.sRecord === 'av01') {
					var av1C = FindBox(bytes, dv, pChildren, pEndRecords, 'av1C');
					Discard(av1C !== null && av1C.pEnd - av1C.pData >= 4);
					var obj = CreateCodecAV1(bytes, av1C.pData);
					oTrack.sCodec = obj.sCodec;
					oTrack.sCompressionVideo = obj.sCompression;
				} else {
					m_Log.Warn(`fMP4: неподдерживаемое сжатие видео ${oTrack.sRecord}`);
					FinishWorkAndShowMessage('J0201');
				}
				oInit.oVideo = oTrack;
			} else if (oTrack.sHandler === 'soun') {
				if (oTrack.sRecord !== 'mp4a') {
					m_Log.Warn(`fMP4: неподдерживаемое сжатие звука ${oTrack.sRecord}`);
					FinishWorkAndShowMessage('J0201');
				}
				oTrack.nCountChannels = dv.getUint16(pDataRecords + 16);
				oTrack.nSampleRate = dv.getUint32(pDataRecords + 24) >>> 16;
				var esds = FindBox(bytes, dv, pDataRecords + 28, pEndRecords, 'esds');
				oTrack.nAudioObjectType = esds === null ? 2 : FindAudioObjectType(bytes, esds.pData + 4, esds.pEnd);
				oInit.oAudio = oTrack;
			} else {
				m_Log.Warn(`fMP4: пропускаю дорожку ${oTrack.sHandler}`);
			}
			oInit.mapTrack.set(oTrack.nNumber, oTrack);
		});
		Discard(oInit.oVideo !== null || oInit.oAudio !== null);
		for (var oTrack of oInit.mapTrack.values()) {
			var oTrex = mapTrex.get(oTrack.nNumber);
			oTrack.nDurationDefault = oTrex ? oTrex.nDuration : 0;
			oTrack.cbSizeDefault = oTrex ? oTrex.cbSize : 0;
		}
		var asCodecs = [];
		if (oInit.oVideo) {
			asCodecs.push(oInit.oVideo.sCodec);
		}
		if (oInit.oAudio) {
			asCodecs.push(`mp4a.40.${oInit.oAudio.nAudioObjectType}`);
		}
		oInit.sCodecs = `video/mp4;codecs="${asCodecs.join(',')}"`;
		m_Log.Info(`fMP4: сегмент инициализации ${oInit.sCodecs}` + (oInit.oVideo ? ` ${oInit.oVideo.nWidth}x${oInit.oVideo.nHeight}` : '') + (oInit.oAudio ? ` ${oInit.oAudio.nSampleRate}Гц ${oInit.oAudio.nCountChannels}к` : ''));
		return oInit;
	}
	function ParseEmsgFMP4(bytes, pData, pEnd) {
		// Twitch puts the same ID3 "segmentmetadata" JSON here that MPEG-TS segments carry.
		try {
			var sText = new TextDecoder('utf-8').decode(bytes.subarray(pData, pEnd));
			var pLabel = sText.indexOf('segmentmetadata');
			if (pLabel === -1) {
				return;
			}
			var pStartJSON = sText.indexOf('{', pLabel), pEndJSON = sText.lastIndexOf('}');
			if (pStartJSON === -1 || pEndJSON < pStartJSON) {
				return;
			}
			var oMetadata = JSON.parse(sText.slice(pStartJSON, pEndJSON + 1));
			if (Number.isFinite(oMetadata.transc_r) && oMetadata.transc_r > 14200704e5 && oMetadata.transc_r < 18468864e5) {
				_nTimeEncoding = oMetadata.transc_r;
			}
			if (Number.isFinite(oMetadata.stream_offset) && oMetadata.stream_offset >= 0) {
				_nPositionBroadcast = oMetadata.stream_offset;
			}
		} catch (vException) {
			m_Log.Warn(`fMP4: не удалось разобрать emsg ${vException}`);
		}
	}
	function ParseMoofFMP4(bytes, dv, pData, pEnd, oInit, mapSummaries) {
		IterateBoxes(bytes, dv, pData, pEnd, (sType, pos, pTraf, pEndTraf) => {
			if (sType !== 'traf') {
				return;
			}
			var tfhd = FindBox(bytes, dv, pTraf, pEndTraf, 'tfhd');
			Discard(tfhd !== null);
			var nFlagsTfhd = dv.getUint32(tfhd.pData) & 16777215;
			var oTrack = oInit.mapTrack.get(dv.getUint32(tfhd.pData + 4));
			if (!oTrack) {
				return;
			}
			var pField = tfhd.pData + 8;
			if (nFlagsTfhd & 1) {
				pField += 8;
			}
			if (nFlagsTfhd & 2) {
				pField += 4;
			}
			var nDurationDefault = oTrack.nDurationDefault;
			var cbSizeDefault = oTrack.cbSizeDefault;
			if (nFlagsTfhd & 8) {
				nDurationDefault = dv.getUint32(pField);
				pField += 4;
			}
			if (nFlagsTfhd & 16) {
				cbSizeDefault = dv.getUint32(pField);
			}
			var oSummary = mapSummaries.get(oTrack);
			if (!oSummary) {
				oSummary = { nStart: NaN, nDuration: 0, cbSize: 0, cSamples: 0, nMinDuration: Infinity, nMaxDuration: -Infinity };
				mapSummaries.set(oTrack, oSummary);
			}
			var tfdt = FindBox(bytes, dv, pTraf, pEndTraf, 'tfdt');
			if (tfdt !== null && Number.isNaN(oSummary.nStart)) {
				oSummary.nStart = bytes[tfdt.pData] === 1 ? dv.getUint32(tfdt.pData + 4) * 4294967296 + dv.getUint32(tfdt.pData + 8) : dv.getUint32(tfdt.pData + 4);
			}
			IterateBoxes(bytes, dv, pTraf, pEndTraf, (sType2, pos2, pTrun) => {
				if (sType2 !== 'trun') {
					return;
				}
				var nFlags = dv.getUint32(pTrun) & 16777215;
				var cSamples = dv.getUint32(pTrun + 4);
				var pSample = pTrun + 8 + (nFlags & 1 ? 4 : 0) + (nFlags & 4 ? 4 : 0);
				var cbSample = (nFlags & 256 ? 4 : 0) + (nFlags & 512 ? 4 : 0) + (nFlags & 1024 ? 4 : 0) + (nFlags & 2048 ? 4 : 0);
				Discard(pSample + cSamples * cbSample <= pEndTraf);
				for (var ix = 0; ix < cSamples; ix++, pSample += cbSample) {
					var nDuration = nFlags & 256 ? dv.getUint32(pSample) : nDurationDefault;
					var cbSize = nFlags & 512 ? dv.getUint32(pSample + (nFlags & 256 ? 4 : 0)) : cbSizeDefault;
					oSummary.nDuration += nDuration;
					oSummary.cbSize += cbSize;
					oSummary.nMinDuration = Math.min(oSummary.nMinDuration, nDuration);
					oSummary.nMaxDuration = Math.max(oSummary.nMaxDuration, nDuration);
				}
				oSummary.cSamples += cSamples;
			});
		});
	}
	function ParseMediaSegmentFMP4(bytes, oInit) {
		var dv = CreateDataView(bytes);
		var aParts = [], cbTotal = 0, sPrevious = '';
		var mapSummaries = new Map();
		IterateBoxes(bytes, dv, 0, bytes.length, (sType, pos, pData, pEnd) => {
			if (sType === 'emsg') {
				ParseEmsgFMP4(bytes, pData, pEnd);
			}
			if (sType === 'moof') {
				ParseMoofFMP4(bytes, dv, pData, pEnd, oInit, mapSummaries);
			}
			// Keep moof/mdat. Keep anything else only between a moof and its mdat, so trun data offsets stay valid.
			if (sType === 'moof' || sType === 'mdat' || sPrevious === 'moof') {
				aParts.push(bytes.subarray(pos, pEnd));
				cbTotal += pEnd - pos;
				sPrevious = sType;
			}
		});
		Discard(cbTotal !== 0 && mapSummaries.size !== 0);
		var abMediaSegment = new Uint8Array(cbTotal);
		for (var pos = 0, ix = 0; ix < aParts.length; pos += aParts[ix].length, ix++) {
			abMediaSegment.set(aParts[ix], pos);
		}
		var oResult = { abMediaSegment, bHasVideo: false, bHasSound: false, nAvgDurationVideoSample: NaN };
		var oSummaryVideo = oInit.oVideo && mapSummaries.get(oInit.oVideo);
		var oSummaryAudio = oInit.oAudio && mapSummaries.get(oInit.oAudio);
		if (oSummaryVideo && oSummaryVideo.cSamples !== 0) {
			var nScale = oInit.oVideo.nScale;
			oResult.bHasVideo = true;
			_nMinDurationVideoSample = oSummaryVideo.nMinDuration / nScale * TS_TIMESCALE;
			_nMaxDurationVideoSample = oSummaryVideo.nMaxDuration / nScale * TS_TIMESCALE;
			_nAvgDurationVideoSample = oSummaryVideo.nDuration / oSummaryVideo.cSamples / nScale * TS_TIMESCALE;
			oResult.nAvgDurationVideoSample = oSummaryVideo.nDuration / oSummaryVideo.cSamples / nScale;
			var nStartVideo = oSummaryVideo.nStart / nScale;
			if (!_bDiscontinuity && Number.isFinite(_nEndVideoFMP4)) {
				var nDeviation = nStartVideo - _nEndVideoFMP4;
				if (nDeviation < -.5 || nDeviation > 5) {
					m_Log.Warn(`fMP4: добавлен разрыв ОтклонениеВидео=${(nDeviation * 1e3).toFixed(2)}мс`);
					_bDiscontinuity = true;
				} else if (nDeviation > .01) {
					_bLossVideo = true;
				}
			}
			_nEndVideoFMP4 = nStartVideo + oSummaryVideo.nDuration / nScale;
			_nPositionEncoding = nStartVideo;
		}
		if (oSummaryAudio && oSummaryAudio.cSamples !== 0) {
			var nScaleA = oInit.oAudio.nScale;
			oResult.bHasSound = true;
			var nSecs = oSummaryAudio.nDuration / nScaleA;
			if (nSecs > 0) {
				_nBitrateSound = oSummaryAudio.cbSize * 8 / 1e3 / nSecs;
			}
			var nStartAudio = oSummaryAudio.nStart / nScaleA;
			if (!_bDiscontinuity && Number.isFinite(_nEndAudioFMP4)) {
				var nDeviationA = nStartAudio - _nEndAudioFMP4;
				if (nDeviationA < -.5 || nDeviationA > 5) {
					m_Log.Warn(`fMP4: добавлен разрыв ОтклонениеЗвука=${(nDeviationA * 1e3).toFixed(2)}мс`);
					_bDiscontinuity = true;
				} else if (nDeviationA > .1) {
					_bLossSound = true;
				}
			}
			_nEndAudioFMP4 = nStartAudio + nSecs;
			_nPositionEncoding = nStartAudio;
		}
		Discard(oResult.bHasVideo || oResult.bHasSound);
		return oResult;
	}
	function EqualBytes(bytes1, bytes2) {
		if (bytes1.length !== bytes2.length) {
			return false;
		}
		for (var ix = 0; ix < bytes1.length; ix++) {
			if (bytes1[ix] !== bytes2[ix]) {
				return false;
			}
		}
		return true;
	}
	function ConvertSegmentFMP4(abInput) {
		var oResult = null;
		try {
			if (_oRawSegment.bufInit) {
				var abInit = new Uint8Array(_oRawSegment.bufInit);
				if (_abInitFMP4 === null || !EqualBytes(abInit, _abInitFMP4)) {
					_oInitFMP4 = ParseInitFMP4(abInit);
					_abInitFMP4 = abInit;
					_bDiscontinuity = true;
				}
			} else {
				m_Log.Warn('fMP4: сегмент без #EXT-X-MAP');
			}
			Discard(_oInitFMP4 !== null);
			oResult = ParseMediaSegmentFMP4(abInput, _oInitFMP4);
		} catch (vException) {
			if (vException instanceof Error && vException.message === 'DISCARD') {
				m_Log.Warn(`fMP4: сегмент забракован: ${vException.stack}`);
				ClearStats();
				_bRejected = true;
				oResult = null;
			} else {
				throw vException;
			}
		}
		_oRawSegment.vData = null;
		_oRawSegment.bufInit = null;
		var oData = {
			nConvertedIn: _nConvertedIn,
			bRejected: _bRejected,
			bLossVideo: _bLossVideo,
			bLossSound: _bLossSound,
			nMinDurationVideoSample: _nMinDurationVideoSample / TS_TIMESCALE * 1e3,
			nMaxDurationVideoSample: _nMaxDurationVideoSample / TS_TIMESCALE * 1e3,
			nAvgDurationVideoSample: _nAvgDurationVideoSample / TS_TIMESCALE * 1e3,
			nBitrateSound: _nBitrateSound,
			nPositionEncoding: _nPositionEncoding,
			nPositionBroadcast: _nPositionBroadcast,
			nTimeEncoding: _nTimeEncoding
		};
		var abufTransfer = void 0;
		if (oResult) {
			var oInit = _oInitFMP4;
			oData.abMediaSegment = oResult.abMediaSegment;
			oData.bHasVideo = oResult.bHasVideo;
			oData.bHasSound = oResult.bHasSound;
			abufTransfer = [ oData.abMediaSegment.buffer ];
			if (_bDiscontinuity) {
				oData.abSegmentInit = _abInitFMP4.slice();
				oData.sCodecs = oInit.sCodecs;
				var oIn = oInit.oVideo || {}, oA = oInit.oAudio || {};
				oData.nProfileIndication = oIn.nProfileIndication;
				oData.nConstraintSetFlag = oIn.nConstraintSetFlag;
				oData.nLevelIndication = oIn.nLevelIndication;
				oData.nMaxNumberReferenceFrames = '?';
				oData.sCompressionVideo = oIn.sCompressionVideo;
				oData.nWidthPicture = oIn.nWidth;
				oData.nHeightPicture = oIn.nHeight;
				// Negative means "approximate" in the statistics window.
				oData.nFrameRate = oResult.nAvgDurationVideoSample > 0 ? -1 / oResult.nAvgDurationVideoSample : 0;
				oData.nRange = -1;
				oData.bInterlaced = false;
				oData.nAudioObjectType = oA.nAudioObjectType;
				oData.nSampleRate = oA.nSampleRate;
				oData.nCountChannels = oA.nCountChannels;
				abufTransfer.push(oData.abSegmentInit.buffer);
			}
			_oRawSegment.bDiscontinuity = _bDiscontinuity;
			m_Log.Info(`fMP4: отправляю сегмент Разрыв=${_bDiscontinuity} Размер=${(oData.abMediaSegment.length / 1024 / 1024).toFixed(2)}bytes`);
		}
		_oRawSegment.vData = oData;
		m_Log.Send();
		SendResult(abufTransfer);
		_bDiscontinuity = !oResult;
	}
	function ConvertSegment() {
		var nStart = performance.now();
		_bDiscontinuity = _bDiscontinuity || _oRawSegment.bDiscontinuity;
		m_Log.Info(`ПРЕОБРАЗУЮ СЕГМЕНТ ${_oRawSegment.nNumber} Разрыв=${_bDiscontinuity} Длительность=${_oRawSegment.nDuration} Размер=${(_oRawSegment.vData.byteLength / 1024 / 1024).toFixed(2)}bytes`);
		ClearStats();
		var bSegmentConverted = false;
		var abTransportStream = new Uint8Array(_oRawSegment.vData);
		if (_oRawSegment.bufInit || IsFMP4(abTransportStream)) {
			ConvertSegmentFMP4(abTransportStream);
			_nConvertedIn = performance.now() - nStart;
			return;
		}
		try {
			m_Memory.Highlight(abTransportStream);
			if (ParseTransportStream(abTransportStream)) {
				StitchSegments();
				ParseMetadata();
				bSegmentConverted = ParseVideoStream() && ParseAudioStream();
				if (bSegmentConverted) {
					CalculateDurationLastVideoSample();
				}
			}
		} catch (vException) {
			if (vException instanceof Error && vException.message === 'DISCARD') {
				m_Log.Warn(`Сегмент забракован: ${vException.stack}`);
				ClearStats();
				_bRejected = true;
			} else {
				throw vException;
			}
		}
		_oRawSegment.vData = null;
		if (bSegmentConverted) {
			SendConvertedSegment(abTransportStream);
		} else {
			DumpInTrash(abTransportStream);
			SendConvertedSegment(null);
		}
		_bDiscontinuity = !bSegmentConverted;
		_nDtsLastVideoSamplePreviousVideoSegment = _nDtsLastVideoSample;
		_nDtsEndPreviousVideoSegment = _nDtsEndVideoSegment;
		_nDtsEndPreviousAudioSegment = _nDtsEndAudioSegment;
		_nConvertedIn = performance.now() - nStart;
	}
	function HandleSwapState() {
		m_Log.Info(`ПРОПУСКАЮ СЕГМЕНТ ${_oRawSegment.nNumber} Состояние=${_oRawSegment.vData}`);
		if (_oRawSegment.vData !== STATE_SWAP_VARIANT) {
			m_Memory.Free();
		}
		m_Log.Send();
		SendResult();
		_bDiscontinuity = true;
	}
	function HandleMessage(vData) {
		_oRawSegment = vData;
		if (typeof _oRawSegment.vData == 'number') {
			HandleSwapState();
		} else {
			ConvertSegment();
		}
		_oRawSegment = null;
	}
	function HandleException(vException) {
		self.onmessage = null;
		_aUnprocessedMessage = null;
		m_Memory.Free();
		m_Log.Send();
		FinishWorkAndSendReport(vException);
	}
	self.onmessage = (oEvent => {
		try {
			if (_aUnprocessedMessage !== null) {
				_aUnprocessedMessage.push(oEvent.data);
				m_Log.Warn('Обработка сообщения отложена: компиляция не завершена');
				m_Log.Send();
			} else {
				HandleMessage(oEvent.data);
			}
		} catch (vException) {
			HandleException(vException);
		}
	});
	self.onmessageerror = (oEvent => {
		throw new Error(`Произошло событие ${oEvent.type}`);
	});
	_oAssembler.Compile().then(() => {
		m_Log.Info(`Компиляция завершена: ${performance.now().toFixed()}мс Необработанных сообщений: ${_aUnprocessedMessage.length}`);
		while (_aUnprocessedMessage.length !== 0) {
			HandleMessage(_aUnprocessedMessage.shift());
		}
		_aUnprocessedMessage = null;
	}).catch(HandleException);
}