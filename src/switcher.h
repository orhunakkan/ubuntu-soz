#pragma once

// Turns dictation on and off. "On" means the service runs with the model
// loaded and $XDG_RUNTIME_DIR/soz/enabled says 1, which tells soz's GNOME
// Shell extension to take Right Alt (English) and Alt + Space (Turkish);
// "off" stops the service and gives the keys back.
namespace Switcher {

bool enabled();
int on();
int off(bool quiet);
int toggle();

// What soz-login.service runs at every login: on, without a word, if the
// model is there; otherwise off, with one line in the journal saying why.
// Always succeeds, so a login never shows a failed unit.
int login();

// One line for scripts: on|off plus the live phase.
int printState();

}
