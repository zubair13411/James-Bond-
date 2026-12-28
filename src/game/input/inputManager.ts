import type { InputDeviceStatus, KeyBindings } from '../../shared/types/atlas';

export interface UnifiedInputFrame {
  moveForward: number; // -1..1
  moveRight: number;   // -1..1
  lookDeltaX: number;
  lookDeltaY: number;
  sprint: boolean;
  jumpPressed: boolean;
  handbrakeHeld: boolean;
  interactPressed: boolean;
  cameraTogglePressed: boolean;
  mapTogglePressed: boolean;
  pausePressed: boolean;
  source: 'keyboard' | 'gamepad' | 'touch' | 'none';
}

export interface InputActionCallbacks {
  onInteract: () => void;
  onCameraToggle: () => void;
  onMapToggle: () => void;
  onPauseToggle: () => void;
  onJump: () => void;
  onVehicleLights?: () => void;
  onVehicleHorn?: () => void;
  onVehicleIndicatorLeft?: () => void;
  onVehicleIndicatorRight?: () => void;
  onDeviceChange?: (status: InputDeviceStatus) => void;
  onFirstUserGesture?: () => void;
}

export interface InputConfig {
  keyBindings: KeyBindings;
  mouseSensitivity: number;
  gamepadSensitivity: number;
  gamepadDeadzone: number;
  invertY: boolean;
}

const RESERVED_PREVENT_DEFAULT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Tab',
]);

function applyDeadzone(raw: number, deadzone: number): number {
  const abs = Math.abs(raw);
  if (abs <= deadzone) return 0;
  const normalized = (abs - deadzone) / Math.max(0.001, 1 - deadzone);
  return Math.sign(raw) * Math.min(1, normalized);
}

/**
 * Unified keyboard, mouse pointer, touch, and Gamepad API input manager.
 * Guarantees single listener registration and full teardown on dispose().
 */
export class UnifiedInputManager {
  private keys = new Set<string>();
  private pointerDown = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pendingLookX = 0;
  private pendingLookY = 0;
  private virtualMove = { x: 0, z: 0 };
  private active = false;
  private disposed = false;
  private boundTarget: HTMLElement;
  private config: InputConfig;
  private callbacks: InputActionCallbacks;
  private prevPadButtons = new Map<number, boolean>();
  private deviceStatus: InputDeviceStatus = {
    gamepadConnected: false,
    gamepadName: null,
  };

  constructor(
    pointerTarget: HTMLElement,
    config: InputConfig,
    callbacks: InputActionCallbacks
  ) {
    this.boundTarget = pointerTarget;
    this.config = config;
    this.callbacks = callbacks;
    this.bind();
    this.refreshGamepadStatus();
  }

  private bind(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    this.boundTarget.addEventListener('pointerdown', this.handlePointerDown);
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.keys.clear();
      this.pointerDown = false;
      this.virtualMove.x = 0;
      this.virtualMove.z = 0;
      this.pendingLookX = 0;
      this.pendingLookY = 0;
      this.prevPadButtons.clear();
    }
  }

  public updateConfig(next: InputConfig): void {
    this.config = next;
  }

  public getDeviceStatus(): InputDeviceStatus {
    return { ...this.deviceStatus };
  }

  public setVirtualMove(dx: number, dz: number): void {
    this.virtualMove.x = Math.max(-1, Math.min(1, dx));
    this.virtualMove.z = Math.max(-1, Math.min(1, dz));
  }

  public addLookDelta(dx: number, dy: number): void {
    const inv = this.config.invertY ? -1 : 1;
    const sens = 0.004 * this.config.mouseSensitivity;
    this.pendingLookX += dx * sens;
    this.pendingLookY += dy * sens * inv;
  }

  public consumeLookDelta(): { yawDelta: number; pitchDelta: number } {
    const out = { yawDelta: this.pendingLookX, pitchDelta: this.pendingLookY };
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    return out;
  }

  private refreshGamepadStatus(): void {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return;
    }
    try {
      const pads = navigator.getGamepads();
      const first = Array.from(pads).find((p): p is Gamepad => p !== null && p.connected);
      const next: InputDeviceStatus = {
        gamepadConnected: Boolean(first),
        gamepadName: first ? first.id : null,
      };
      if (
        next.gamepadConnected !== this.deviceStatus.gamepadConnected ||
        next.gamepadName !== this.deviceStatus.gamepadName
      ) {
        this.deviceStatus = next;
        this.callbacks.onDeviceChange?.(this.getDeviceStatus());
      }
    } catch {
      // Ignore restricted gamepad access
    }
  }

  public pollFrame(dt: number): UnifiedInputFrame {
    let moveForward = 0;
    let moveRight = 0;
    let sprint = false;
    let handbrakeHeld = false;
    let jumpPressed = false;
    let interactPressed = false;
    let cameraTogglePressed = false;
    let mapTogglePressed = false;
    let pausePressed = false;
    let source: UnifiedInputFrame['source'] = 'none';

    const kb = this.config.keyBindings;
    if (this.keys.has(kb.forward) || this.keys.has('ArrowUp')) {
      moveForward += 1;
      source = 'keyboard';
    }
    if (this.keys.has(kb.backward) || this.keys.has('ArrowDown')) {
      moveForward -= 1;
      source = 'keyboard';
    }
    if (this.keys.has(kb.right) || this.keys.has('ArrowRight')) {
      moveRight += 1;
      source = 'keyboard';
    }
    if (this.keys.has(kb.left) || this.keys.has('ArrowLeft')) {
      moveRight -= 1;
      source = 'keyboard';
    }
    if (this.keys.has(kb.sprint) || this.keys.has('ShiftRight')) {
      sprint = true;
    }
    if (this.keys.has(kb.handbrake ?? 'Space')) {
      handbrakeHeld = true;
    }

    if (Math.abs(this.virtualMove.x) > 0.01 || Math.abs(this.virtualMove.z) > 0.01) {
      moveForward += this.virtualMove.z;
      moveRight += this.virtualMove.x;
      source = 'touch';
    }

    // Poll standard Gamepad API mapping
    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      try {
        const pad = Array.from(navigator.getGamepads()).find((p): p is Gamepad => p !== null && p.connected);
        if (pad) {
          const lx = applyDeadzone(pad.axes[0] ?? 0, this.config.gamepadDeadzone);
          const ly = applyDeadzone(pad.axes[1] ?? 0, this.config.gamepadDeadzone);
          const rx = applyDeadzone(pad.axes[2] ?? 0, this.config.gamepadDeadzone);
          const ry = applyDeadzone(pad.axes[3] ?? 0, this.config.gamepadDeadzone);

          if (Math.abs(lx) > 0 || Math.abs(ly) > 0) {
            moveRight += lx;
            moveForward -= ly;
            source = 'gamepad';
          }

          if (Math.abs(rx) > 0 || Math.abs(ry) > 0) {
            const lookSpeed = 2.4 * this.config.gamepadSensitivity * dt;
            const inv = this.config.invertY ? -1 : 1;
            this.pendingLookX += rx * lookSpeed;
            this.pendingLookY += ry * lookSpeed * inv;
          }

          // Standard buttons: 0=A/Cross (Jump), 2=X/Square (Interact), 3=Y/Triangle (Camera),
          // 6/7/10=Sprint, 8=View (Map), 9=Menu (Pause)
          const btn = (idx: number) => Boolean(pad.buttons[idx]?.pressed);
          const justPressed = (idx: number) => {
            const cur = btn(idx);
            const prev = this.prevPadButtons.get(idx) ?? false;
            this.prevPadButtons.set(idx, cur);
            return cur && !prev;
          };

          if (btn(7) || btn(10)) sprint = true;
          if (btn(1)) handbrakeHeld = true;
          if (this.active) {
            if (justPressed(0)) {
              jumpPressed = true;
              this.callbacks.onJump();
            }
            if (justPressed(2)) {
              interactPressed = true;
              this.callbacks.onInteract();
            }
            if (justPressed(3)) {
              cameraTogglePressed = true;
              this.callbacks.onCameraToggle();
            }
            if (justPressed(8)) {
              mapTogglePressed = true;
              this.callbacks.onMapToggle();
            }
            if (justPressed(9)) {
              pausePressed = true;
              this.callbacks.onPauseToggle();
            }
          } else {
            // Update edge states so buttons held while paused don't fire on resume
            [0, 1, 2, 3, 8, 9].forEach((idx) => justPressed(idx));
          }
        }
      } catch {
        // Ignore restricted gamepad polling
      }
    }

    const look = this.consumeLookDelta();
    return {
      moveForward: Math.max(-1, Math.min(1, moveForward)),
      moveRight: Math.max(-1, Math.min(1, moveRight)),
      lookDeltaX: look.yawDelta,
      lookDeltaY: look.pitchDelta,
      sprint,
      jumpPressed,
      handbrakeHeld,
      interactPressed,
      cameraTogglePressed,
      mapTogglePressed,
      pausePressed,
      source,
    };
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.disposed) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const code = e.code;
    const kb = this.config.keyBindings;

    if (this.active) {
      this.callbacks.onFirstUserGesture?.();
      if (!e.repeat) {
        if (code === kb.interact) {
          this.callbacks.onInteract();
        } else if (code === kb.cameraToggle) {
          this.callbacks.onCameraToggle();
        } else if (code === kb.jump) {
          this.callbacks.onJump();
        } else if (code === (kb.lightsToggle ?? 'KeyL')) {
          this.callbacks.onVehicleLights?.();
        } else if (code === (kb.horn ?? 'KeyH')) {
          this.callbacks.onVehicleHorn?.();
        } else if (code === 'BracketLeft') {
          this.callbacks.onVehicleIndicatorLeft?.();
        } else if (code === 'BracketRight') {
          this.callbacks.onVehicleIndicatorRight?.();
        } else if (code === kb.mapToggle) {
          e.preventDefault();
          this.callbacks.onMapToggle();
        } else if (code === kb.pause || code === 'KeyP') {
          this.callbacks.onPauseToggle();
        }
      }
      if (RESERVED_PREVENT_DEFAULT_CODES.has(code) || code === kb.mapToggle || code === kb.jump) {
        e.preventDefault();
      }
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.pointerDown = false;
    this.prevPadButtons.clear();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (!this.active || this.disposed) return;
    this.callbacks.onFirstUserGesture?.();
    this.pointerDown = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.active || !this.pointerDown || this.disposed) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.addLookDelta(dx, dy);
  };

  private handlePointerUp = (): void => {
    this.pointerDown = false;
  };

  private handleGamepadConnected = (): void => {
    this.refreshGamepadStatus();
  };

  private handleGamepadDisconnected = (): void => {
    this.prevPadButtons.clear();
    this.refreshGamepadStatus();
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.keys.clear();
    this.prevPadButtons.clear();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    this.boundTarget.removeEventListener('pointerdown', this.handlePointerDown);
  }
}
