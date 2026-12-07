#pragma once

// Turns Turkish dictation on and off. "On" means the service runs with the
// model loaded and $XDG_RUNTIME_DIR/soz/enabled says 1, which tells soz's
// GNOME Shell extension to take Alt + Space and Right Alt; "off" stops the
// service and gives the keys back.
namespace Switcher {

bool enabled();
int on();
int off(bool quiet);
int toggle();

// One line for scripts: on|off plus the live phase.
int printState();

}
