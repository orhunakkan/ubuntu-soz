// soz in GNOME Shell: the EN·TR switch in the top bar, the dictation keys
// while dictation is on (Right Alt for English, Alt + Space for Turkish), and
// typing what soz heard into the focused window.
//
// GNOME gives applications no way to bind a global key that reports its
// release, or to type into other windows, so this extension does both from
// inside the shell. The soz service does everything else: it records,
// transcribes, and calls Insert here with the text.
//
// The extension follows three files soz writes in $XDG_RUNTIME_DIR/soz:
// `enabled` (1 or 0), `phase` (loading, idle, recording, transcribing or
// error) and `language` (en or tr, of the current or last recording). It
// holds the keys only while `enabled` is 1.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

// The program the keys run, and the only one allowed to type through Insert.
const SOZ = '/usr/bin/soz';

// The languages soz dictates, as soz's language.h has them.
const LANGUAGES = {en: 'English', tr: 'Turkish'};
const isLanguage = code => Object.hasOwn(LANGUAGES, code);

// The only place keys and languages meet: the key decides the language.
//  - toggle: press to start, press again to stop.
//  - hold-or-tap: hold to talk, or tap for hands-free until the next press.
//    A bare modifier: Mutter reports its press but not its release, so the
//    release is the moment Alt is no longer held. On layouts where Right
//    Alt is AltGr (Turkish Q, for one), Alt_R never fires.
const KEYS = {
    english: {accelerator: 'Alt_R', label: 'Right Alt', language: 'en', mode: 'hold-or-tap'},
    turkish: {accelerator: '<Alt>space', label: 'Alt + Space', language: 'tr', mode: 'toggle'},
};
// A press shorter than this is a tap.
const TAP_MS = 300;
const HOLD_POLL_MS = 20;
// The longest a hold or a hands-free recording runs.
const HOLD_LIMIT_US = 120 * GLib.USEC_PER_SEC;
// Held only while recording.
const CANCEL_KEY = 'Escape';

// GNOME opens the window menu with Alt + Space, and Mutter refuses a grab of
// a key it already binds. soz takes it from the window menu only while it is
// on, and gives it back when it turns off.
const WM_SCHEMA = 'org.gnome.desktop.wm.keybindings';
const WINDOW_MENU = 'activate-window-menu';
const WINDOW_MENU_KEY = KEYS.turkish.accelerator;

const PHASES = ['loading', 'idle', 'recording', 'transcribing', 'error'];

// Windows that paste with Ctrl + Shift + V, by WM_CLASS.
const TERMINALS = /terminal|ptyxis|kgx|console|kitty|alacritty|foot|wezterm|ghostty|konsole|xterm|tilix|terminator|blackbox|rio/i;
// How long the dictation stays on the clipboard before the old text returns.
const CLIPBOARD_RESTORE_MS = 800;

const BUS_PATH = '/io/github/orhunakkan/Soz';
const BUS_INTERFACE = 'io.github.orhunakkan.Soz';
const BUS_XML = `
<node>
  <interface name="${BUS_INTERFACE}">
    <method name="Insert">
      <arg type="s" direction="in" name="text"/>
      <arg type="s" direction="out" name="method"/>
    </method>
  </interface>
</node>`;

const decoder = new TextDecoder();

function readSmallFile(path) {
    try {
        return decoder.decode(GLib.file_get_contents(path)[1]).trim();
    } catch {
        return '';
    }
}

function sameKey(a, b) {
    return a.toLowerCase().replace(/\s+/g, '') === b.toLowerCase().replace(/\s+/g, '');
}

function wait(ms, sources) {
    return new Promise(resolve => {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            sources.delete(id);
            resolve();
            return GLib.SOURCE_REMOVE;
        });
        sources.add(id);
    });
}

function failure(name, message) {
    const error = new Error(message);
    error.name = `${BUS_INTERFACE}.${name}`;
    return error;
}

/** Runs soz commands one after another, so a quick tap's stop never overtakes its start. */
class Commands {
    constructor() {
        this._chain = Promise.resolve();
    }

    run(...args) {
        this._chain = this._chain.then(() => new Promise(resolve => {
            try {
                const process = Gio.Subprocess.new([SOZ, ...args],
                    Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_PIPE);
                process.communicate_utf8_async(null, null, (_process, result) => {
                    try {
                        const [, , stderr] = process.communicate_utf8_finish(result);
                        if (!process.get_successful() && stderr)
                            console.warn(`soz ${args.join(' ')}: ${stderr.trim()}`);
                    } catch (error) {
                        console.warn(`soz ${args.join(' ')}: ${error.message}`);
                    }
                    resolve();
                });
            } catch (error) {
                console.error(`soz ${args.join(' ')}: ${error.message}`);
                resolve();
            }
        }));
        return this._chain;
    }
}

/**
 * The dictation keys from KEYS, held only while dictation is on, plus
 * Escape, held only while a recording runs.
 */
class Keys {
    constructor(commands, stateDir, onChange) {
        this._commands = commands;
        this._onChange = onChange;
        this._stateDir = stateDir;
        // Present while soz has taken Alt + Space from the window menu, so a
        // session that ends while soz is on still gets it back at next login.
        this._marker = GLib.build_filenamev([stateDir, 'window-menu-key']);
        this._wm = new Gio.Settings({schema_id: WM_SCHEMA});
        this._actions = new Map();
        this._retries = new Set();
        this._taken = false;
        this._phase = '';
        // A hold in progress: the timer that watches for the key's release.
        this._poll = 0;
        // A tap latched a hands-free recording; the next press stops it.
        this._latched = false;
        this._limit = 0;
        this._escape = Meta.KeyBindingAction.NONE;
        this.problem = '';
        this._signal = global.display.connect('accelerator-activated', (_display, action) => {
            this._actions.get(action)?.();
        });
    }

    take() {
        if (this._taken)
            return;
        this._taken = true;
        this.problem = '';
        const toggles = [];
        for (const key of Object.values(KEYS)) {
            if (key.mode === 'toggle') {
                toggles.push(key);
            } else if (!this._grab(key.accelerator, () => this._holdOrTap(key))) {
                this.problem = `${key.label} is taken by another shortcut.`;
            }
        }
        this._freeWindowMenuKey();
        toggles.forEach(key => this._grabToggle(key, 0));
        this._updateEscape();
    }

    /** Lets go of the keys; `cancel` drops a recording in progress instead of transcribing it. */
    release(cancel = false) {
        this._retries.forEach(id => GLib.source_remove(id));
        this._retries.clear();
        const recording = this._poll || this._latched;
        this._stopPoll();
        this._endLatch();
        if (recording)
            this._commands.run(cancel ? 'cancel' : 'stop');
        for (const action of this._actions.keys())
            this._ungrab(action, false);
        this._actions.clear();
        this._escape = Meta.KeyBindingAction.NONE;
        this._taken = false;
        this.problem = '';
        this._restoreWindowMenuKey();
    }

    destroy() {
        this.release(true);
        global.display.disconnect(this._signal);
    }

    /** Follows soz's phase: Escape is held only while recording, and a finished recording ends a latch. */
    setPhase(phase) {
        const was = this._phase;
        this._phase = phase;
        // Stopped some other way (Alt + Space, Escape, soz stop): the next
        // Right Alt press starts a new recording rather than stopping nothing.
        if (was === 'recording' && phase !== 'recording')
            this._endLatch();
        this._updateEscape();
    }

    _grab(accelerator, handler) {
        const action = global.display.grab_accelerator(accelerator, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT);
        if (action === Meta.KeyBindingAction.NONE)
            return Meta.KeyBindingAction.NONE;
        // Not on the lock screen or in a system modal dialog.
        Main.wm.allowKeybinding(Meta.external_binding_name_for_action(action),
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW);
        this._actions.set(action, handler);
        return action;
    }

    _ungrab(action, forget = true) {
        global.display.ungrab_accelerator(action);
        Main.wm.allowKeybinding(Meta.external_binding_name_for_action(action), Shell.ActionMode.NONE);
        if (forget)
            this._actions.delete(action);
    }

    // Mutter rebinds the window menu a moment after the setting changes, so
    // the grab is retried for up to two seconds.
    _grabToggle(key, attempt) {
        if (!this._taken)
            return;
        if (this._grab(key.accelerator, () => this._commands.run('toggle', '--lang', key.language))) {
            this._onChange();
            return;
        }
        if (attempt >= 40) {
            this.problem = `${key.label} is taken by another shortcut.`;
            this._onChange();
            return;
        }
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
            this._retries.delete(id);
            this._grabToggle(key, attempt + 1);
            return GLib.SOURCE_REMOVE;
        });
        this._retries.add(id);
    }

    // Held for TAP_MS or longer: push-to-talk, stopped on release. Shorter:
    // a tap, which keeps recording hands-free until the next press. Either
    // way HOLD_LIMIT_US caps the recording. A press while any recording runs
    // stops it, whatever its language.
    _holdOrTap(key) {
        if (this._poll)
            return;
        if (this._phase === 'recording') {
            this._endLatch();
            this._commands.run('stop');
            return;
        }
        this._endLatch();
        const started = GLib.get_monotonic_time();
        this._commands.run('start', '--lang', key.language);
        this._poll = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOLD_POLL_MS, () => {
            const held = global.get_pointer()[2] & Clutter.ModifierType.MOD1_MASK;
            const elapsed = GLib.get_monotonic_time() - started;
            if (held && elapsed < HOLD_LIMIT_US)
                return GLib.SOURCE_CONTINUE;
            this._poll = 0;
            if (!held && elapsed < TAP_MS * 1000)
                this._latch(HOLD_LIMIT_US - elapsed);
            else
                this._commands.run('stop');
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopPoll() {
        if (this._poll)
            GLib.source_remove(this._poll);
        this._poll = 0;
    }

    _latch(remainingUs) {
        this._latched = true;
        this._limit = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(1, Math.round(remainingUs / 1000)), () => {
            this._limit = 0;
            this._latched = false;
            this._commands.run('stop');
            return GLib.SOURCE_REMOVE;
        });
    }

    _endLatch() {
        if (this._limit)
            GLib.source_remove(this._limit);
        this._limit = 0;
        this._latched = false;
    }

    _updateEscape() {
        const wanted = this._taken && this._phase === 'recording';
        if (wanted && this._escape === Meta.KeyBindingAction.NONE) {
            this._escape = this._grab(CANCEL_KEY, () => this._cancel());
            if (this._escape === Meta.KeyBindingAction.NONE)
                console.warn('soz: Escape is taken by another shortcut, so it cannot cancel a recording.');
        } else if (!wanted && this._escape !== Meta.KeyBindingAction.NONE) {
            this._ungrab(this._escape);
            this._escape = Meta.KeyBindingAction.NONE;
        }
    }

    _cancel() {
        this._stopPoll();
        this._endLatch();
        this._commands.run('cancel');
    }

    _freeWindowMenuKey() {
        const keys = this._wm.get_strv(WINDOW_MENU);
        const kept = keys.filter(key => !sameKey(key, WINDOW_MENU_KEY));
        if (kept.length === keys.length)
            return;
        // The marker goes first: if anything after it fails, the key still comes back.
        GLib.mkdir_with_parents(this._stateDir, 0o700);
        GLib.file_set_contents(this._marker, `${WINDOW_MENU_KEY}\n`);
        this._wm.set_strv(WINDOW_MENU, kept);
        Gio.Settings.sync();
    }

    _restoreWindowMenuKey() {
        if (!GLib.file_test(this._marker, GLib.FileTest.EXISTS))
            return;
        const keys = this._wm.get_strv(WINDOW_MENU);
        if (!keys.some(key => sameKey(key, WINDOW_MENU_KEY))) {
            this._wm.set_strv(WINDOW_MENU, [...keys, WINDOW_MENU_KEY]);
            Gio.Settings.sync();
        }
        try {
            Gio.File.new_for_path(this._marker).delete(null);
        } catch (error) {
            console.warn(`soz: ${error.message}`);
        }
    }
}

/**
 * Insert(text) on the session bus, called by the soz service with each
 * dictation. Apps with input-method support (GTK and other Wayland apps)
 * get the text committed directly, any letters, whatever the keyboard
 * layout. Others, such as X11 apps, get it pasted: the text goes on the
 * clipboard, Ctrl + V (Ctrl + Shift + V in a terminal) is pressed, and the
 * clipboard gets its old text back.
 *
 * Only /usr/bin/soz may call it, only while dictation is on, and
 * never while the screen is locked.
 */
class Inserter {
    constructor(isOn) {
        this._isOn = isOn;
        this._sources = new Set();
        this._keyboard = null;
        this._object = Gio.DBusExportedObject.wrapJSObject(BUS_XML, this);
        this._object.export(Gio.DBus.session, BUS_PATH);
    }

    InsertAsync([text], invocation) {
        this._insert(invocation.get_sender(), text)
            .then(method => invocation.return_value(new GLib.Variant('(s)', [method])))
            .catch(error => invocation.return_dbus_error(
                error.name?.startsWith(BUS_INTERFACE) ? error.name : `${BUS_INTERFACE}.Failed`, error.message));
    }

    async _insert(sender, text) {
        if (!this._object)
            throw failure('Denied', 'The soz extension is turned off.');
        if (Main.sessionMode.isLocked)
            throw failure('Denied', 'The screen is locked.');
        if (!this._isOn())
            throw failure('Denied', 'Dictation is off.');
        if (!await this._callerIsSoz(sender))
            throw failure('Denied', `Only ${SOZ} may type through the soz extension.`);
        if (!text)
            return 'none';
        if (Main.inputMethod.currentFocus) {
            Main.inputMethod.commit(text);
            return 'commit';
        }
        return this._paste(text);
    }

    _callerIsSoz(sender) {
        return new Promise(resolve => {
            Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
                'GetConnectionUnixProcessID', new GLib.Variant('(s)', [sender]), new GLib.VariantType('(u)'),
                Gio.DBusCallFlags.NONE, 2000, null, (connection, result) => {
                    try {
                        const [pid] = connection.call_finish(result).deepUnpack();
                        const exe = GLib.file_read_link(`/proc/${pid}/exe`);
                        // A reinstall replaces the file under a running service.
                        resolve(exe === SOZ || exe === `${SOZ} (deleted)`);
                    } catch {
                        resolve(false);
                    }
                });
        });
    }

    async _paste(text) {
        const clipboard = St.Clipboard.get_default();
        const previous = await new Promise(resolve =>
            clipboard.get_text(St.ClipboardType.CLIPBOARD, (_clipboard, value) => resolve(value)));
        // Alt may still be down from Alt + Space; Ctrl + V must not become Ctrl + Alt + V.
        await this._modifiersUp();
        clipboard.set_text(St.ClipboardType.CLIPBOARD, text);
        const terminal = TERMINALS.test(global.display.focus_window?.get_wm_class() ?? '');
        this._press(terminal
            ? [Clutter.KEY_Control_L, Clutter.KEY_Shift_L, Clutter.KEY_v]
            : [Clutter.KEY_Control_L, Clutter.KEY_v]);
        if (previous !== null) {
            wait(CLIPBOARD_RESTORE_MS, this._sources).then(() => {
                clipboard.get_text(St.ClipboardType.CLIPBOARD, (_clipboard, now) => {
                    // Something copied since then stays.
                    if (now === text)
                        clipboard.set_text(St.ClipboardType.CLIPBOARD, previous);
                });
            });
        }
        return 'paste';
    }

    async _modifiersUp() {
        const mask = Clutter.ModifierType.SHIFT_MASK | Clutter.ModifierType.CONTROL_MASK |
            Clutter.ModifierType.MOD1_MASK | Clutter.ModifierType.MOD4_MASK | Clutter.ModifierType.SUPER_MASK;
        for (let i = 0; i < 50 && (global.get_pointer()[2] & mask); i++)
            await wait(20, this._sources);
    }

    _press(keys) {
        // The stage's context on current GNOME; the default backend before it.
        const context = global.stage.get_context?.() ?? global.stage.context;
        const backend = context?.get_backend?.() ?? Clutter.get_default_backend();
        this._keyboard ??= backend.get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        const send = (keyval, state) => this._keyboard.notify_keyval(GLib.get_monotonic_time(), keyval, state);
        keys.forEach(key => send(key, Clutter.KeyState.PRESSED));
        [...keys].reverse().forEach(key => send(key, Clutter.KeyState.RELEASED));
    }

    destroy() {
        this._sources.forEach(id => GLib.source_remove(id));
        this._sources.clear();
        this._object.unexport();
        this._object = null;
        this._keyboard = null;
    }
}

/**
 * "EN·TR" in the top bar: dimmed while off, lit while on. While a dictation
 * records (red) or transcribes, only its language: "EN" or "TR".
 */
const IDLE_LABEL = Object.keys(LANGUAGES).map(code => code.toUpperCase()).join('·');

const Indicator = GObject.registerClass(
class SozIndicator extends PanelMenu.Button {
    _init(onSwitch) {
        super._init(0.5, 'Dictation');
        this._onSwitch = onSwitch;

        this._label = new St.Label({text: IDLE_LABEL, style_class: 'soz-label', y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._label);
        this.label_actor = this._label;

        this._status = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._status);
        this._toggle = new PopupMenu.PopupSwitchMenuItem('Dictation', false);
        // GNOME 50 also emits `toggled` when update() sets the state; only a
        // user's toggle switches.
        this._updating = false;
        this._toggle.connect('toggled', () => {
            if (!this._updating)
                this._onSwitch();
        });
        this.menu.addMenuItem(this._toggle);

        // A left click (or a tap) switches; any other click opens the menu.
        // GNOME 50 opens the menu from a click gesture, and earlier versions
        // from the button's event handler, which a handler here comes before.
        this._clickGesture?.set_enabled(false);
        this.connect('event', (_actor, event) => {
            const type = event.type();
            if (type === Clutter.EventType.TOUCH_BEGIN ||
                (type === Clutter.EventType.BUTTON_PRESS && event.get_button() === Clutter.BUTTON_PRIMARY)) {
                this.menu.close();
                this._onSwitch();
                return Clutter.EVENT_STOP;
            }
            if (type === Clutter.EventType.BUTTON_PRESS) {
                this.menu.toggle();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
    }

    update(on, phase, problem, language) {
        const recording = on && phase === 'recording';
        const error = on && (phase === 'error' || !!problem);
        const busy = on && !error && (phase === 'recording' || phase === 'transcribing') && isLanguage(language);
        this._label.text = busy ? language.toUpperCase() : IDLE_LABEL;
        this._label.opacity = on ? 255 : 110;
        this._label.remove_style_class_name('soz-recording');
        this._label.remove_style_class_name('soz-error');
        if (recording)
            this._label.add_style_class_name('soz-recording');
        else if (error)
            this._label.add_style_class_name('soz-error');

        let status;
        if (!on)
            status = 'Dictation is off';
        else if (problem)
            status = problem;
        else if (phase === 'recording')
            status = isLanguage(language) ? `Recording ${LANGUAGES[language]}…` : 'Recording…';
        else if (phase === 'transcribing')
            status = 'Transcribing…';
        else if (phase === 'loading')
            status = 'Loading the speech model…';
        else if (phase === 'error')
            status = 'Something went wrong: run soz status';
        else
            status = 'On: hold or tap Right Alt for English, Alt + Space for Turkish';
        this._status.label.text = status;
        this._updating = true;
        try {
            this._toggle.setToggleState(on);
        } finally {
            this._updating = false;
        }
    }
});

export default class SozExtension extends Extension {
    enable() {
        this._runtimeDir = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'soz']);
        GLib.mkdir_with_parents(this._runtimeDir, 0o700);

        this._enabled = false;
        this._phase = '';
        this._language = '';
        this._pending = null;
        this._pendingTimer = 0;
        this._syncId = 0;

        this._commands = new Commands();
        this._keys = new Keys(this._commands, GLib.build_filenamev([GLib.get_user_state_dir(), 'soz']),
            () => this._show());
        this._inserter = new Inserter(() => this._enabled);
        this._indicator = new Indicator(() => this._switch());
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'right');

        // soz replaces its files by renaming a new one over them.
        this._monitor = Gio.File.new_for_path(this._runtimeDir)
            .monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this._monitor.connect('changed', () => this._queueSync());
        this._sync();
    }

    disable() {
        // Runs on the lock screen too: no keys and no typing while locked.
        this._monitor.cancel();
        this._monitor = null;
        for (const id of [this._syncId, this._pendingTimer]) {
            if (id)
                GLib.source_remove(id);
        }
        this._syncId = 0;
        this._pendingTimer = 0;
        this._keys.destroy();
        this._keys = null;
        this._inserter.destroy();
        this._inserter = null;
        this._indicator.destroy();
        this._indicator = null;
        this._commands = null;
    }

    _queueSync() {
        this._syncId ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._syncId = 0;
            this._sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    _sync() {
        const enabled = readSmallFile(GLib.build_filenamev([this._runtimeDir, 'enabled'])) === '1';
        const phase = readSmallFile(GLib.build_filenamev([this._runtimeDir, 'phase']));
        const language = readSmallFile(GLib.build_filenamev([this._runtimeDir, 'language']));
        this._phase = PHASES.includes(phase) ? phase : '';
        this._language = isLanguage(language) ? language : '';
        if (enabled !== this._enabled)
            this._clearPending();
        this._enabled = enabled;
        if (enabled)
            this._keys.take();
        else
            this._keys.release();
        this._keys.setPhase(enabled ? this._phase : '');
        this._show();
    }

    _show() {
        const on = this._pending ?? this._enabled;
        this._indicator.update(on, on ? this._phase : '', this._enabled ? this._keys.problem : '', this._language);
    }

    // The label answers the click at once; the files catch up when the
    // switch has finished.
    _switch() {
        this._pending = !(this._pending ?? this._enabled);
        if (this._pendingTimer)
            GLib.source_remove(this._pendingTimer);
        this._pendingTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4000, () => {
            this._pendingTimer = 0;
            this._pending = null;
            this._show();
            return GLib.SOURCE_REMOVE;
        });
        this._show();
        this._commands.run('switch');
    }

    _clearPending() {
        if (this._pendingTimer)
            GLib.source_remove(this._pendingTimer);
        this._pendingTimer = 0;
        this._pending = null;
    }
}
