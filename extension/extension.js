// soz in GNOME Shell: the TR switch in the top bar, the dictation keys while
// Turkish dictation is on, and typing what soz heard into the focused window.
//
// GNOME gives applications no way to bind a global key that reports its
// release, or to type into other windows, so this extension does both from
// inside the shell. The soz service does everything else: it records,
// transcribes, and calls Insert here with the text.
//
// The extension follows two files soz writes in $XDG_RUNTIME_DIR/soz:
// `enabled` (1 or 0) and `phase` (loading, idle, recording, transcribing or
// error). It holds the keys only while `enabled` is 1.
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

// Press to start, press again to stop.
const TOGGLE_KEY = '<Alt>space';
// Hold to talk. A bare modifier: Mutter reports its press but not its
// release, so the release is the moment Alt is no longer held.
const HOLD_KEY = 'Alt_R';
const HOLD_POLL_MS = 20;
const HOLD_LIMIT_US = 120 * GLib.USEC_PER_SEC;

// GNOME opens the window menu with Alt + Space, and Mutter refuses a grab of
// a key it already binds. soz takes it from the window menu only while it is
// on, and gives it back when it turns off.
const WM_SCHEMA = 'org.gnome.desktop.wm.keybindings';
const WINDOW_MENU = 'activate-window-menu';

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

/** Alt + Space and Right Alt, held only while Turkish dictation is on. */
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
        this._taken = false;
        this._retry = 0;
        this._poll = 0;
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
        if (!this._grab(HOLD_KEY, () => this._holdStart()))
            this.problem = 'Right Alt is taken by another shortcut.';
        this._freeWindowMenuKey();
        this._grabToggle(0);
    }

    /** Lets go of the keys; `cancel` drops a hold in progress instead of transcribing it. */
    release(cancel = false) {
        if (this._retry)
            GLib.source_remove(this._retry);
        this._retry = 0;
        if (this._poll) {
            GLib.source_remove(this._poll);
            this._poll = 0;
            this._commands.run(cancel ? 'cancel' : 'stop');
        }
        for (const action of this._actions.keys()) {
            const name = Meta.external_binding_name_for_action(action);
            global.display.ungrab_accelerator(action);
            Main.wm.allowKeybinding(name, Shell.ActionMode.NONE);
        }
        this._actions.clear();
        this._taken = false;
        this.problem = '';
        this._restoreWindowMenuKey();
    }

    destroy() {
        this.release(true);
        global.display.disconnect(this._signal);
    }

    _grab(accelerator, handler) {
        const action = global.display.grab_accelerator(accelerator, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT);
        if (action === Meta.KeyBindingAction.NONE)
            return false;
        // Not on the lock screen or in a system modal dialog.
        Main.wm.allowKeybinding(Meta.external_binding_name_for_action(action),
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW);
        this._actions.set(action, handler);
        return true;
    }

    // Mutter rebinds the window menu a moment after the setting changes, so
    // the grab is retried for up to two seconds.
    _grabToggle(attempt) {
        this._retry = 0;
        if (!this._taken)
            return;
        if (this._grab(TOGGLE_KEY, () => this._commands.run('toggle'))) {
            this._onChange();
            return;
        }
        if (attempt >= 40) {
            this.problem = 'Alt + Space is taken by another shortcut.';
            this._onChange();
            return;
        }
        this._retry = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
            this._grabToggle(attempt + 1);
            return GLib.SOURCE_REMOVE;
        });
    }

    _holdStart() {
        if (this._poll)
            return;
        const started = GLib.get_monotonic_time();
        this._commands.run('start');
        this._poll = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOLD_POLL_MS, () => {
            const held = global.get_pointer()[2] & Clutter.ModifierType.MOD1_MASK;
            if (held && GLib.get_monotonic_time() - started < HOLD_LIMIT_US)
                return GLib.SOURCE_CONTINUE;
            this._poll = 0;
            this._commands.run('stop');
            return GLib.SOURCE_REMOVE;
        });
    }

    _freeWindowMenuKey() {
        const keys = this._wm.get_strv(WINDOW_MENU);
        const kept = keys.filter(key => !sameKey(key, TOGGLE_KEY));
        if (kept.length === keys.length)
            return;
        // The marker goes first: if anything after it fails, the key still comes back.
        GLib.mkdir_with_parents(this._stateDir, 0o700);
        GLib.file_set_contents(this._marker, `${TOGGLE_KEY}\n`);
        this._wm.set_strv(WINDOW_MENU, kept);
        Gio.Settings.sync();
    }

    _restoreWindowMenuKey() {
        if (!GLib.file_test(this._marker, GLib.FileTest.EXISTS))
            return;
        const keys = this._wm.get_strv(WINDOW_MENU);
        if (!keys.some(key => sameKey(key, TOGGLE_KEY))) {
            this._wm.set_strv(WINDOW_MENU, [...keys, TOGGLE_KEY]);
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
 * Only /usr/bin/soz may call it, only while Turkish dictation is on, and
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
            throw failure('Denied', 'Turkish dictation is off.');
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

/** "TR" in the top bar: dimmed while off, lit while on, red while recording. */
const Indicator = GObject.registerClass(
class SozIndicator extends PanelMenu.Button {
    _init(onSwitch) {
        super._init(0.5, 'Turkish dictation');
        this._onSwitch = onSwitch;

        this._label = new St.Label({text: 'TR', style_class: 'soz-label', y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._label);
        this.label_actor = this._label;

        this._status = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._status);
        this._toggle = new PopupMenu.PopupSwitchMenuItem('Turkish dictation', false);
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

    update(on, phase, problem) {
        const recording = on && phase === 'recording';
        const error = on && (phase === 'error' || !!problem);
        this._label.opacity = on ? 255 : 110;
        this._label.remove_style_class_name('soz-recording');
        this._label.remove_style_class_name('soz-error');
        if (recording)
            this._label.add_style_class_name('soz-recording');
        else if (error)
            this._label.add_style_class_name('soz-error');

        let status;
        if (!on)
            status = 'Turkish dictation is off';
        else if (problem)
            status = problem;
        else if (phase === 'recording')
            status = 'Recording…';
        else if (phase === 'transcribing')
            status = 'Transcribing…';
        else if (phase === 'loading')
            status = 'Loading the speech model…';
        else if (phase === 'error')
            status = 'Something went wrong: run soz status';
        else
            status = 'On: Alt + Space, or hold Right Alt';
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
        this._pending = null;
        this._pendingTimer = 0;
        this._syncId = 0;

        this._commands = new Commands();
        this._keys = new Keys(this._commands, GLib.build_filenamev([GLib.get_user_state_dir(), 'soz']),
            () => this._show());
        this._inserter = new Inserter(() => this._enabled);
        this._indicator = new Indicator(() => this._switch());
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'right');

        // soz replaces both files by renaming a new one over them.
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
        this._phase = PHASES.includes(phase) ? phase : '';
        if (enabled !== this._enabled)
            this._clearPending();
        this._enabled = enabled;
        if (enabled)
            this._keys.take();
        else
            this._keys.release();
        this._show();
    }

    _show() {
        const on = this._pending ?? this._enabled;
        this._indicator.update(on, on ? this._phase : '', this._enabled ? this._keys.problem : '');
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
