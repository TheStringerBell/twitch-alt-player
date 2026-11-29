'use strict';

function AsmjsModule(stdlib, foreign, heap)
{
	'use asm';

	var _abHeap = new stdlib.Uint8Array(heap);
	var _aiHeap = new stdlib.Int32Array(heap);

	function SearchStartCodePrefix(pStream, pStreamEnd)
	// ITU-T H.264:2014 Annex B
	// Searches for start code prefix: at least two zero bytes followed by a one.
	// Prefix composition depending on its length:
	// =3 - start_code_prefix_one_3bytes
	// =4 - zero_byte + start_code_prefix_one_3bytes
	// >4 - leading_zero_8bits or trailing_zero_8bits + zero_byte + start_code_prefix_one_3bytes
	// Returns a pointer to the start of the prefix. In Int32Array(heap)[0] returns the prefix size.
	// If the prefix is not found, returns pStreamEnd. The size is undefined.
	// If the data is corrupted, returns -2.
	// Function arguments are not checked against the buffer bounds.
	{
		pStream = pStream|0;
		pStreamEnd = pStreamEnd|0;

		var pStreamEnd3 = 0, uByte = 0, pStart = 0;

		pStreamEnd3 = (pStreamEnd - 3)|0;
		if ((pStream|0) > (pStreamEnd3|0))
		{
			return pStreamEnd|0;
		}

		for (;;)
		{
			// Most of the time the following code runs
			// ↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓
			uByte = _abHeap[(pStream + 2) >> 0]|0;
			if ((uByte|0) > 1)
			{
				pStream = (pStream + 3)|0;
				if ((pStream|0) <= (pStreamEnd3|0))
				{
					continue;
				}
				return pStreamEnd|0;
			}
			// ↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑↑
			if ((_abHeap[(pStream + 1) >> 0]|0) != 0)
			{
				pStream = (pStream + 2)|0;
				if ((pStream|0) <= (pStreamEnd3|0))
				{
					continue;
				}
				return pStreamEnd|0;
			}
			if ((_abHeap[pStream >> 0]|0) != 0)
			{
				pStream = (pStream + 1)|0;
				if ((pStream|0) <= (pStreamEnd3|0))
				{
					continue;
				}
				return pStreamEnd|0;
			}
			break;
		}

		pStart = pStream;
		// Chrome 67 gets slower if 3 is added.
		pStream = (pStream + 2)|0;

		while ((uByte|0) == 0)
		{
			pStream = (pStream + 1)|0;
			if ((pStream|0) == (pStreamEnd|0))
			{
				return pStreamEnd|0; // trailing_zero_8bits
			}
			uByte = _abHeap[pStream >> 0]|0;
		}
		if ((uByte|0) != 1)
		{
			// Twitch: Sometimes the filler data contains runs of zero bytes of arbitrary length.
			// They do not affect playback but break several rules of the H.264 standard.
			return -2|0;
		}

		_aiHeap[0 >> 2] = (pStream - pStart + 1)|0;
		return pStart|0;
	}

	return {SearchStartCodePrefix: SearchStartCodePrefix};
}
