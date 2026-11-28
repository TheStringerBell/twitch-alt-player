(() => {
	'use strict';
	const _oProperty = {
		pointerId: 0,
		width: 1,
		height: 1,
		pressure: 0,
		tangentialPressure: 0,
		tiltX: 0,
		tiltY: 0,
		twist: 0,
		pointerType: '',
		isPrimary: false
	};
	class PointerEvent extends MouseEvent {
		constructor(sTypeEvent, oParams = {}) {
			super(sTypeEvent, oParams);
			const oDefinitionProperty = {
				enumerable: true,
				configurable: true
			};
			for (const sName of Object.keys(_oProperty)) {
				if (sName in oParams) {
					if (typeof oParams[sName] != typeof _oProperty[sName] || Number.isNaN(oParams[sName])) {
						throw new TypeError(`В конструктор PointerEvent передан параметр ${sName} недопустимого типа`);
					}
					oDefinitionProperty.value = oParams[sName];
				} else {
					oDefinitionProperty.value = _oProperty[sName];
				}
				Object.defineProperty(this, sName, oDefinitionProperty);
			}
		}
	}
	function addHandlerEventEntry(fnCall) {
		return AddHandlerExceptions(oEvent => {
			try {
				oEvent.bubbles;
			} catch (_) {
				return;
			}
			fnCall(oEvent);
		});
	}
	let _bDelayMessageMouse = false;
	function CreateAndPostEventPointerForMouse(oEventMouse, sTypeEvent, button) {
		const oParams = {};
		oParams.bubbles = oEventMouse.bubbles;
		oParams.cancelable = oEventMouse.cancelable;
		oParams.composed = true;
		oParams.view = oEventMouse.view;
		oParams.ctrlKey = oEventMouse.ctrlKey;
		oParams.shiftKey = oEventMouse.shiftKey;
		oParams.altKey = oEventMouse.altKey;
		oParams.metaKey = oEventMouse.metaKey;
		oParams.modifierAltGraph = oEventMouse.getModifierState('AltGraph');
		oParams.modifierCapsLock = oEventMouse.getModifierState('CapsLock');
		oParams.modifierNumLock = oEventMouse.getModifierState('NumLock');
		oParams.modifierScrollLock = oEventMouse.getModifierState('ScrollLock');
		oParams.screenX = oEventMouse.screenX;
		oParams.screenY = oEventMouse.screenY;
		oParams.clientX = oEventMouse.clientX;
		oParams.clientY = oEventMouse.clientY;
		oParams.button = button;
		oParams.buttons = oEventMouse.buttons;
		oParams.relatedTarget = oEventMouse.relatedTarget;
		oParams.pressure = oParams.buttons === 0 ? 0 : .5;
		oParams.pointerType = 'mouse';
		oParams.isPrimary = true;
		const oEventPointer = new PointerEvent(sTypeEvent, oParams);
		Object.defineProperty(oEventPointer, 'timeStamp', {
			enumerable: true,
			configurable: true,
			value: oEventMouse.timeStamp
		});
		const bCancelled = !oEventMouse.target.dispatchEvent(oEventPointer);
		if (bCancelled) {
			oEventMouse.preventDefault();
		}
		return bCancelled;
	}
	const HandleMouseDown = addHandlerEventEntry(oEventMouse => {
		if ((oEventMouse.buttons & oEventMouse.buttons - 1) == 0) {
			_bDelayMessageMouse = CreateAndPostEventPointerForMouse(oEventMouse, 'pointerdown', oEventMouse.button);
		} else {
			CreateAndPostEventPointerForMouse(oEventMouse, 'pointermove', oEventMouse.button);
		}
		if (_bDelayMessageMouse) {
			oEventMouse.stopImmediatePropagation();
		}
	});
	const HandleMouseMove = addHandlerEventEntry(oEventMouse => {
		CreateAndPostEventPointerForMouse(oEventMouse, 'pointermove', -1);
		if (_bDelayMessageMouse) {
			oEventMouse.stopImmediatePropagation();
		}
	});
	const HandleMouseUp = addHandlerEventEntry(oEventMouse => {
		if (oEventMouse.buttons === 0) {
			CreateAndPostEventPointerForMouse(oEventMouse, 'pointerup', oEventMouse.button);
		} else {
			CreateAndPostEventPointerForMouse(oEventMouse, 'pointermove', oEventMouse.button);
		}
		if (_bDelayMessageMouse) {
			oEventMouse.stopImmediatePropagation();
		}
		if (oEventMouse.buttons === 0) {
			_bDelayMessageMouse = false;
		}
	});
	const HandleMouseOver = addHandlerEventEntry(oEventMouse => {
		CreateAndPostEventPointerForMouse(oEventMouse, 'pointerover', -1);
	});
	const HandleMouseOut = addHandlerEventEntry(oEventMouse => {
		CreateAndPostEventPointerForMouse(oEventMouse, 'pointerout', -1);
	});
	let _nIdPrimaryPointer = NaN;
	function CreateAndPostEventPointerForTouch(oEventTouch, oTouch, sTypeEvent, bubbles, cancelable, button, buttons, target = oTouch.target) {
		const oParams = {};
		oParams.bubbles = bubbles;
		oParams.cancelable = cancelable;
		oParams.composed = true;
		oParams.view = oEventTouch.view;
		oParams.ctrlKey = oEventTouch.ctrlKey;
		oParams.shiftKey = oEventTouch.shiftKey;
		oParams.altKey = oEventTouch.altKey;
		oParams.metaKey = oEventTouch.metaKey;
		oParams.screenX = oTouch.screenX;
		oParams.screenY = oTouch.screenY;
		oParams.clientX = oTouch.clientX;
		oParams.clientY = oTouch.clientY;
		oParams.button = button;
		oParams.buttons = buttons;
		oParams.pointerId = oTouch.identifier;
		oParams.width = oTouch.radiusX * 2;
		oParams.height = oTouch.radiusY * 2;
		oParams.pressure = oTouch.force;
		oParams.pointerType = 'touch';
		oParams.isPrimary = oTouch.identifier === _nIdPrimaryPointer;
		const oEventPointer = new PointerEvent(sTypeEvent, oParams);
		Object.defineProperty(oEventPointer, 'timeStamp', {
			enumerable: true,
			configurable: true,
			value: oEventTouch.timeStamp
		});
		target.dispatchEvent(oEventPointer);
	}
	function forEachChangedTouch(oEventTouch, fnCall) {
		for (let ix = 0; ix < oEventTouch.changedTouches.length; ++ix) {
			const oTouch = oEventTouch.changedTouches.item(ix);
			if (oTouch.target === oEventTouch.target) {
				fnCall(oTouch);
			}
		}
	}
	const HandleTouchStart = addHandlerEventEntry(oEventTouch => {
		if (oEventTouch.target.closest('[data-dragger]')) {
			oEventTouch.preventDefault();
		}
		if (oEventTouch.changedTouches.length === oEventTouch.touches.length) {
			_nIdPrimaryPointer = oEventTouch.changedTouches.item(0).identifier;
		}
		forEachChangedTouch(oEventTouch, oTouch => {
			CreateAndPostEventPointerForTouch(oEventTouch, oTouch, 'pointerover', true, true, 0, 1);
			const aoReceivers = [ oTouch.target ];
			for (let oReceiver = oTouch.target; oReceiver = oReceiver.parentElement; ) {
				aoReceivers.push(oReceiver);
			}
			for (let ix = aoReceivers.length; --ix >= 0; ) {
				CreateAndPostEventPointerForTouch(oEventTouch, oTouch, 'pointerenter', false, false, 0, 1, aoReceivers[ix]);
			}
			CreateAndPostEventPointerForTouch(oEventTouch, oTouch, 'pointerdown', true, true, 0, 1);
		});
	});
	const HandleTouchMove = addHandlerEventEntry(oEventTouch => {
		forEachChangedTouch(oEventTouch, oTouch => {
			CreateAndPostEventPointerForTouch(oEventTouch, oTouch, 'pointermove', true, true, -1, 1);
		});
	});
	const HandleTouchEnd = addHandlerEventEntry(oEventTouch => {
		if (oEventTouch.target.closest('[data-dragger]')) {
			oEventTouch.preventDefault();
		}
		HandleTouchEndOrCancel(oEventTouch, false);
	});
	const HandleTouchCancel = addHandlerEventEntry(oEventTouch => {
		HandleTouchEndOrCancel(oEventTouch, true);
	});
	function HandleTouchEndOrCancel(oEventTouch, bCancel) {
		forEachChangedTouch(oEventTouch, oTouch => {
			if (bCancel) {
				CreateAndPostEventPointerForTouch(oEventTouch, oTouch, 'pointercancel', true, false, 0, 0);
			} else {
				CreateAndPostEventPointerForTouch(oEventTouch, oTouch, 'pointerup', true, true, 0, 0);
			}
			CreateAndPostEventPointerForTouch(oEventTouch, oTouch, 'pointerout', true, true, 0, 0);
			for (let oReceiver = oTouch.target; oReceiver; oReceiver = oReceiver.parentElement) {
				CreateAndPostEventPointerForTouch(oEventTouch, oTouch, 'pointerleave', false, false, 0, 0, oReceiver);
			}
			if (oTouch.identifier === _nIdPrimaryPointer) {
				_nIdPrimaryPointer = NaN;
			}
		});
	}
	Object.defineProperty(window, 'PointerEvent', {
		writable: true,
		configurable: true,
		value: PointerEvent
	});
	if (window.TouchEvent) {
		m_Log.Warn('[PointerEvent] Использую события касания');
		const oActive = {
			capture: true,
			passive: false
		};
		const oPassive = {
			capture: true,
			passive: true
		};
		window.addEventListener('touchstart', HandleTouchStart, oActive);
		window.addEventListener('touchend', HandleTouchEnd, oActive);
		window.addEventListener('touchmove', HandleTouchMove, oPassive);
		window.addEventListener('touchcancel', HandleTouchCancel, oPassive);
	} else {
		m_Log.Warn('[PointerEvent] Использую события мыши');
		window.addEventListener('mousedown', HandleMouseDown, true);
		window.addEventListener('mousemove', HandleMouseMove, true);
		window.addEventListener('mouseup', HandleMouseUp, true);
		window.addEventListener('mouseover', HandleMouseOver, true);
		window.addEventListener('mouseout', HandleMouseOut, true);
	}
})();